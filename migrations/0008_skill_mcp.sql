-- Skill-driven MCP support: menu, paginated prompts, and resource reads.
-- Skills remain reference material only (execution_policy = disabled).

CREATE OR REPLACE FUNCTION public.studio_skill_menu()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM public.studio_skills WHERE is_present = true),
    'collections', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'collection', collection,
        'count', skill_count
      ) ORDER BY collection)
      FROM (
        SELECT collection, count(*)::int AS skill_count
        FROM public.studio_skills
        WHERE is_present = true
        GROUP BY collection
      ) AS c
    ), '[]'::jsonb),
    'subdomains', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'collection', collection,
        'subdomain', subdomain,
        'count', skill_count
      ) ORDER BY collection, skill_count DESC, subdomain)
      FROM (
        SELECT collection, subdomain, count(*)::int AS skill_count
        FROM public.studio_skills
        WHERE is_present = true AND subdomain <> ''
        GROUP BY collection, subdomain
      ) AS s
    ), '[]'::jsonb),
    'categories', coalesce((
      SELECT jsonb_object_agg(category, skill_count)
      FROM (
        SELECT category, count(*)::int AS skill_count
        FROM public.studio_skills
        WHERE is_present = true
        GROUP BY category
      ) AS c
    ), '{}'::jsonb),
    'executionPolicy', 'disabled'
  );
$function$;

CREATE OR REPLACE FUNCTION public.list_studio_skills(
  p_collection TEXT DEFAULT '',
  p_subdomain TEXT DEFAULT '',
  p_category TEXT DEFAULT '',
  p_limit INTEGER DEFAULT 50,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  name TEXT,
  description TEXT,
  collection TEXT,
  subdomain TEXT,
  category TEXT,
  risk_class TEXT,
  source_url TEXT,
  source_path TEXT,
  source_commit TEXT,
  content_sha256 TEXT,
  execution_policy TEXT,
  total_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT
    s.id,
    s.name,
    left(s.description, 1200) AS description,
    s.collection,
    s.subdomain,
    s.category,
    s.risk_class,
    s.source_url,
    s.source_path,
    s.source_commit,
    s.content_sha256,
    s.execution_policy,
    count(*) OVER () AS total_count
  FROM public.studio_skills AS s
  WHERE s.is_present = true
    AND (coalesce(p_collection, '') = '' OR s.collection = p_collection)
    AND (coalesce(p_subdomain, '') = '' OR s.subdomain = p_subdomain)
    AND (coalesce(p_category, '') = '' OR s.category = p_category)
  ORDER BY s.collection, s.name
  LIMIT least(greatest(coalesce(p_limit, 50), 1), 100)
  OFFSET least(greatest(coalesce(p_offset, 0), 0), 100000);
$function$;

CREATE OR REPLACE FUNCTION public.get_studio_skill_by_id(p_id UUID)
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
  source_repo TEXT,
  source_path TEXT,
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
    s.license, s.frameworks, s.content_markdown, s.source_repo,
    s.source_path, s.source_url, s.source_commit, s.content_sha256,
    s.has_scripts, s.script_count, s.reference_count, s.execution_policy
  FROM public.studio_skills AS s
  WHERE s.id = p_id AND s.is_present = true;
$function$;

CREATE OR REPLACE FUNCTION public.get_studio_skill_by_ref(p_collection TEXT, p_name TEXT)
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
  source_repo TEXT,
  source_path TEXT,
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
    s.license, s.frameworks, s.content_markdown, s.source_repo,
    s.source_path, s.source_url, s.source_commit, s.content_sha256,
    s.has_scripts, s.script_count, s.reference_count, s.execution_policy
  FROM public.studio_skills AS s
  WHERE s.collection = p_collection AND s.name = p_name AND s.is_present = true
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.get_studio_ecu_by_id(p_id UUID)
RETURNS TABLE (
  id UUID,
  file_name TEXT,
  source_repo TEXT,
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
  source_ref TEXT,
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
    f.id, f.file_name, f.source_repo, f.source_path, f.extension, f.size_bytes,
    f.sha256, f.category, f.make, f.model, f.ecu_id, f.file_role,
    f.storage_bucket, f.storage_object, f.source_url, f.download_url,
    f.source_ref, f.source_commit, f.git_blob_sha, f.is_canonical,
    f.duplicate_of_path, f.metadata
  FROM public.studio_ecu_files AS f
  WHERE f.id = p_id AND f.is_present = true;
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
    'lastSuccessfulSync', (SELECT max(finished_at) FROM public.studio_import_runs WHERE status = 'succeeded'),
    'lastRun', (
      SELECT jsonb_build_object(
        'sourceKind', source_kind,
        'sourceRepo', source_repo,
        'sourceRef', source_ref,
        'status', status,
        'finishedAt', finished_at
      )
      FROM public.studio_import_runs
      ORDER BY started_at DESC
      LIMIT 1
    ),
    'binaryStorage', 'github-only'
  );
$function$;

REVOKE ALL ON FUNCTION public.studio_skill_menu() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_studio_skills(TEXT, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_studio_skill_by_id(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_studio_skill_by_ref(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_studio_ecu_by_id(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.studio_catalog_stats() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.studio_skill_menu() TO service_role;
GRANT EXECUTE ON FUNCTION public.list_studio_skills(TEXT, TEXT, TEXT, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_studio_skill_by_id(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_studio_skill_by_ref(TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_studio_ecu_by_id(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.studio_catalog_stats() TO service_role;