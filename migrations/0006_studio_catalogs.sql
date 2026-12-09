-- Studio knowledge imports: cybersecurity skill catalogue and ECU file metadata.
-- Imported skills are reference material only. No upstream script is executed.
-- ECU binaries belong in the private ecu-files Storage bucket, not in Postgres.

CREATE TABLE IF NOT EXISTS public.studio_import_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('skills', 'ecu-files')),
  source_repo TEXT NOT NULL CHECK (char_length(source_repo) BETWEEN 3 AND 500),
  source_ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'failed')),
  stats JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(stats) = 'object'),
  error TEXT CHECK (error IS NULL OR char_length(error) <= 1000),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.studio_skills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_run_id UUID REFERENCES public.studio_import_runs(id) ON DELETE SET NULL,
  source_repo TEXT NOT NULL CHECK (char_length(source_repo) BETWEEN 3 AND 500),
  source_path TEXT NOT NULL CHECK (char_length(source_path) BETWEEN 1 AND 1000),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 12000),
  domain TEXT NOT NULL DEFAULT 'cybersecurity' CHECK (char_length(domain) <= 100),
  subdomain TEXT NOT NULL DEFAULT '' CHECK (char_length(subdomain) <= 120),
  category TEXT NOT NULL CHECK (category IN ('defensive', 'dual-use', 'restricted-reference')),
  risk_class TEXT NOT NULL CHECK (risk_class IN ('defensive', 'dual_use', 'restricted_reference')),
  tags TEXT[] NOT NULL DEFAULT '{}',
  version TEXT NOT NULL DEFAULT '' CHECK (char_length(version) <= 50),
  author TEXT NOT NULL DEFAULT '' CHECK (char_length(author) <= 200),
  license TEXT NOT NULL DEFAULT '' CHECK (char_length(license) <= 100),
  frameworks JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(frameworks) = 'object'),
  content_markdown TEXT NOT NULL DEFAULT '' CHECK (char_length(content_markdown) <= 200000),
  content_sha256 TEXT NOT NULL CHECK (char_length(content_sha256) = 64),
  source_url TEXT NOT NULL CHECK (char_length(source_url) BETWEEN 12 AND 1500),
  has_scripts BOOLEAN NOT NULL DEFAULT false,
  script_count INTEGER NOT NULL DEFAULT 0 CHECK (script_count >= 0),
  reference_count INTEGER NOT NULL DEFAULT 0 CHECK (reference_count >= 0),
  execution_policy TEXT NOT NULL DEFAULT 'disabled' CHECK (execution_policy = 'disabled'),
  search_vector TSVECTOR GENERATED ALWAYS AS (
    to_tsvector(
      'simple',
      coalesce(name, '') || ' ' ||
      coalesce(description, '') || ' ' ||
      coalesce(subdomain, '') || ' ' ||
      coalesce(category, '')
    )
  ) STORED,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_repo, source_path)
);

CREATE INDEX IF NOT EXISTS idx_studio_skills_subdomain
  ON public.studio_skills (subdomain, category);
CREATE INDEX IF NOT EXISTS idx_studio_skills_category
  ON public.studio_skills (category, risk_class);
CREATE INDEX IF NOT EXISTS idx_studio_skills_search
  ON public.studio_skills USING GIN (search_vector);

CREATE TABLE IF NOT EXISTS public.studio_ecu_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_run_id UUID REFERENCES public.studio_import_runs(id) ON DELETE SET NULL,
  source_repo TEXT NOT NULL CHECK (char_length(source_repo) BETWEEN 3 AND 500),
  source_path TEXT NOT NULL CHECK (char_length(source_path) BETWEEN 1 AND 1500),
  file_name TEXT NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 500),
  extension TEXT NOT NULL DEFAULT '' CHECK (char_length(extension) <= 30),
  size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  sha256 TEXT NOT NULL CHECK (char_length(sha256) = 64),
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN (
    'rom', 'definition', 'datalog', 'firmware', 'software', 'document',
    'archive', 'image', 'source', 'other'
  )),
  make TEXT NOT NULL DEFAULT '' CHECK (char_length(make) <= 100),
  model TEXT NOT NULL DEFAULT '' CHECK (char_length(model) <= 200),
  ecu_id TEXT NOT NULL DEFAULT '' CHECK (char_length(ecu_id) <= 120),
  file_role TEXT NOT NULL DEFAULT 'reference' CHECK (file_role IN (
    'stock-rom', 'modified-rom', 'definition', 'datalog', 'firmware',
    'installer', 'document', 'reference', 'other'
  )),
  storage_bucket TEXT CHECK (storage_bucket IS NULL OR storage_bucket = 'ecu-files'),
  storage_object TEXT CHECK (storage_object IS NULL OR char_length(storage_object) <= 1500),
  source_url TEXT NOT NULL CHECK (char_length(source_url) BETWEEN 12 AND 1800),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_repo, source_path)
);

CREATE INDEX IF NOT EXISTS idx_studio_ecu_lookup
  ON public.studio_ecu_files (make, model, ecu_id, file_role);
CREATE INDEX IF NOT EXISTS idx_studio_ecu_category
  ON public.studio_ecu_files (category, extension);
CREATE INDEX IF NOT EXISTS idx_studio_ecu_sha256
  ON public.studio_ecu_files (sha256);

ALTER TABLE public.studio_import_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_ecu_files ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.studio_import_runs, public.studio_skills, public.studio_ecu_files
  FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.studio_import_runs, public.studio_skills, public.studio_ecu_files
  TO service_role;

-- Private binary store for ECU files. Metadata stays in Postgres; binaries do not.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('ecu-files', 'ecu-files', false, 104857600)
ON CONFLICT (id) DO UPDATE SET public = false;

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
  subdomain TEXT,
  category TEXT,
  risk_class TEXT,
  tags TEXT[],
  source_url TEXT,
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
    s.subdomain,
    s.category,
    s.risk_class,
    s.tags,
    s.source_url,
    s.content_sha256,
    s.execution_policy,
    CASE
      WHEN coalesce(p_query, '') = '' THEN 0::real
      ELSE ts_rank(s.search_vector, plainto_tsquery('simple', p_query))
    END AS rank
  FROM public.studio_skills AS s
  WHERE (coalesce(p_query, '') = '' OR s.search_vector @@ plainto_tsquery('simple', p_query))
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
  subdomain TEXT,
  category TEXT,
  risk_class TEXT,
  tags TEXT[],
  version TEXT,
  author TEXT,
  license TEXT,
  frameworks JSONB,
  content_markdown TEXT,
  source_url TEXT,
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
    s.id, s.name, s.description, s.subdomain, s.category, s.risk_class,
    s.tags, s.version, s.author, s.license, s.frameworks,
    s.content_markdown, s.source_url, s.content_sha256, s.has_scripts,
    s.script_count, s.reference_count, s.execution_policy
  FROM public.studio_skills AS s
  WHERE s.name = p_name
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.search_studio_ecu_files(
  p_query TEXT DEFAULT '',
  p_category TEXT DEFAULT '',
  p_limit INTEGER DEFAULT 20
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
    f.storage_bucket, f.storage_object, f.source_url, f.metadata
  FROM public.studio_ecu_files AS f
  WHERE (
    coalesce(p_query, '') = '' OR
    f.file_name ILIKE '%' || p_query || '%' OR
    f.source_path ILIKE '%' || p_query || '%' OR
    f.ecu_id ILIKE '%' || p_query || '%'
  )
    AND (coalesce(p_category, '') = '' OR f.category = p_category)
  ORDER BY f.file_name
  LIMIT least(greatest(coalesce(p_limit, 20), 1), 100);
$function$;

REVOKE ALL ON FUNCTION public.search_studio_skills(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_studio_skill(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.search_studio_ecu_files(TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_studio_skills(TEXT, TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_studio_skill(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.search_studio_ecu_files(TEXT, TEXT, INTEGER) TO service_role;