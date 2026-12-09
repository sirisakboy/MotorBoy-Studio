-- Repository-backed catalog sync and retrieval enhancements.
-- Keeps the Git repository canonical for ECU binaries while Studio stores
-- metadata, hashes, duplicate relationships, and archived presence state.

ALTER TABLE public.studio_skills
  ADD COLUMN IF NOT EXISTS source_commit TEXT NOT NULL DEFAULT '' CHECK (char_length(source_commit) <= 64),
  ADD COLUMN IF NOT EXISTS collection TEXT NOT NULL DEFAULT '' CHECK (char_length(collection) <= 100),
  ADD COLUMN IF NOT EXISTS classification_reason TEXT NOT NULL DEFAULT '' CHECK (char_length(classification_reason) <= 500),
  ADD COLUMN IF NOT EXISTS is_present BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.studio_ecu_files
  ADD COLUMN IF NOT EXISTS source_ref TEXT NOT NULL DEFAULT '' CHECK (char_length(source_ref) <= 200),
  ADD COLUMN IF NOT EXISTS source_commit TEXT NOT NULL DEFAULT '' CHECK (char_length(source_commit) <= 64),
  ADD COLUMN IF NOT EXISTS download_url TEXT NOT NULL DEFAULT '' CHECK (char_length(download_url) <= 1800),
  ADD COLUMN IF NOT EXISTS git_blob_sha TEXT NOT NULL DEFAULT '' CHECK (char_length(git_blob_sha) <= 64),
  ADD COLUMN IF NOT EXISTS is_canonical BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS duplicate_of_path TEXT NOT NULL DEFAULT '' CHECK (char_length(duplicate_of_path) <= 1500),
  ADD COLUMN IF NOT EXISTS is_present BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_studio_skills_collection
  ON public.studio_skills (collection, category) WHERE is_present;
CREATE INDEX IF NOT EXISTS idx_studio_skills_present
  ON public.studio_skills (is_present, source_repo);
CREATE INDEX IF NOT EXISTS idx_studio_ecu_present
  ON public.studio_ecu_files (is_present, source_repo);
CREATE INDEX IF NOT EXISTS idx_studio_ecu_canonical
  ON public.studio_ecu_files (sha256, is_canonical) WHERE is_present;

-- Functions gain source/duplicate fields. Drop the previous return signatures
-- before recreating them; table data is untouched.
DROP FUNCTION IF EXISTS public.search_studio_skills(TEXT, TEXT, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.get_studio_skill(TEXT);
DROP FUNCTION IF EXISTS public.search_studio_ecu_files(TEXT, TEXT, INTEGER);

CREATE OR REPLACE FUNCTION public.search_studio_skills(
  p_query TEXT DEFAULT '',
  p_subdomain TEXT DEFAULT '',
  p_category TEXT DEFAULT '',
  p_limit INTEGER DEFAULT 10
)
RETURNS TABLE (
  id UUID,
  name TEXT,
  description TEXT,
  collection TEXT,
  subdomain TEXT,
  category TEXT,
  risk_class TEXT,
  tags TEXT[],
  source_url TEXT,
  source_commit TEXT,
  content_sha256 TEXT,
  execution_policy TEXT,
  rank REAL
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT
    s.id,
    s.name,
    s.description,
    s.collection,
    s.subdomain,
    s.category,
    s.risk_class,
    s.tags,
    s.source_url,
    s.source_commit,
    s.content_sha256,
    s.execution_policy,
    CASE
      WHEN coalesce(p_query, '') = '' THEN 0::real
      ELSE ts_rank(s.search_vector, plainto_tsquery('simple', p_query))
    END AS rank
  FROM public.studio_skills AS s
  WHERE s.is_present = true
    AND (coalesce(p_query, '') = '' OR s.search_vector @@ plainto_tsquery('simple', p_query))
    AND (coalesce(p_subdomain, '') = '' OR s.subdomain = p_subdomain)
    AND (coalesce(p_category, '') = '' OR s.category = p_category)
  ORDER BY rank DESC, s.name
  LIMIT least(greatest(coalesce(p_limit, 10), 1), 50);
$function$;

CREATE OR REPLACE FUNCTION public.get_studio_skill(p_name TEXT)
RETURNS TABLE (
  id UUID,
  name TEXT,
  description TEXT,
  collection TEXT,
  subdomain TEXT,
  category TEXT,
  risk_class TEXT,
  classification_reason TEXT,
  tags TEXT[],
  version TEXT,
  author TEXT,
  license TEXT,
  frameworks JSONB,
  content_markdown TEXT,
  source_url TEXT,
  source_commit TEXT,
  content_sha256 TEXT,
  has_scripts BOOLEAN,
  script_count INTEGER,
  reference_count INTEGER,
  execution_policy TEXT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT
    s.id, s.name, s.description, s.collection, s.subdomain, s.category,
    s.risk_class, s.classification_reason, s.tags, s.version, s.author,
    s.license, s.frameworks, s.content_markdown, s.source_url,
    s.source_commit, s.content_sha256, s.has_scripts, s.script_count,
    s.reference_count, s.execution_policy
  FROM public.studio_skills AS s
  WHERE s.name = p_name AND s.is_present = true
  ORDER BY s.collection, s.source_path
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.search_studio_ecu_files(
  p_query TEXT DEFAULT '',
  p_category TEXT DEFAULT '',
  p_limit INTEGER DEFAULT 20,
  p_make TEXT DEFAULT '',
  p_model TEXT DEFAULT '',
  p_file_role TEXT DEFAULT ''
)
RETURNS TABLE (
  id UUID,
  file_name TEXT,
  source_path TEXT,
  extension TEXT,
  size_bytes BIGINT,
  sha256 TEXT,
  category TEXT,
  make TEXT,
  model TEXT,
  ecu_id TEXT,
  file_role TEXT,
  storage_bucket TEXT,
  storage_object TEXT,
  source_url TEXT,
  download_url TEXT,
  source_commit TEXT,
  git_blob_sha TEXT,
  is_canonical BOOLEAN,
  duplicate_of_path TEXT,
  metadata JSONB
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT
    f.id, f.file_name, f.source_path, f.extension, f.size_bytes, f.sha256,
    f.category, f.make, f.model, f.ecu_id, f.file_role,
    f.storage_bucket, f.storage_object, f.source_url, f.download_url,
    f.source_commit, f.git_blob_sha, f.is_canonical, f.duplicate_of_path,
    f.metadata
  FROM public.studio_ecu_files AS f
  WHERE f.is_present = true
    AND (
      coalesce(p_query, '') = '' OR
      f.file_name ILIKE '%' || p_query || '%' OR
      f.source_path ILIKE '%' || p_query || '%' OR
      f.ecu_id ILIKE '%' || p_query || '%' OR
      f.model ILIKE '%' || p_query || '%'
    )
    AND (coalesce(p_category, '') = '' OR f.category = p_category)
    AND (coalesce(p_make, '') = '' OR f.make = p_make)
    AND (coalesce(p_model, '') = '' OR f.model = p_model)
    AND (coalesce(p_file_role, '') = '' OR f.file_role = p_file_role)
  ORDER BY f.is_canonical DESC, f.file_name, f.source_path
  LIMIT least(greatest(coalesce(p_limit, 20), 1), 100);
$function$;

CREATE OR REPLACE FUNCTION public.mark_missing_studio_skills(
  p_source_repo TEXT,
  p_source_paths TEXT[]
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  affected INTEGER;
BEGIN
  UPDATE public.studio_skills
  SET is_present = false, updated_at = now()
  WHERE source_repo = p_source_repo
    AND is_present = true
    AND NOT (source_path = ANY(coalesce(p_source_paths, '{}'::TEXT[])));
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_missing_studio_ecu_files(
  p_source_repo TEXT,
  p_source_paths TEXT[]
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  affected INTEGER;
BEGIN
  UPDATE public.studio_ecu_files
  SET is_present = false, updated_at = now()
  WHERE source_repo = p_source_repo
    AND is_present = true
    AND NOT (source_path = ANY(coalesce(p_source_paths, '{}'::TEXT[])));
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_catalog_stats()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'skills', (SELECT count(*) FROM public.studio_skills WHERE is_present = true),
    'skillCollections', (SELECT count(DISTINCT collection) FROM public.studio_skills WHERE is_present = true),
    'ecuFiles', (SELECT count(*) FROM public.studio_ecu_files WHERE is_present = true),
    'ecuCanonicalFiles', (SELECT count(*) FROM public.studio_ecu_files WHERE is_present = true AND is_canonical = true),
    'ecuBytes', (SELECT coalesce(sum(size_bytes), 0) FROM public.studio_ecu_files WHERE is_present = true),
    'importRuns', (SELECT count(*) FROM public.studio_import_runs),
    'binaryStorage', 'github-only'
  );
$function$;

REVOKE ALL ON FUNCTION public.search_studio_skills(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_studio_skill(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_studio_ecu_files(TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_missing_studio_skills(TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_missing_studio_ecu_files(TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.studio_catalog_stats() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.search_studio_skills(TEXT, TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_studio_skill(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_studio_ecu_files(TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_missing_studio_skills(TEXT, TEXT[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_missing_studio_ecu_files(TEXT, TEXT[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.studio_catalog_stats() TO service_role;