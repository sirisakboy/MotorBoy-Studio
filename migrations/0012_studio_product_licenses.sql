-- One-device product activation keys. Raw keys are never stored; only a
-- SHA-256 verifier and the Android Keystore public-key fingerprint are kept.
-- All table/RPC access is restricted to the server-side Supabase service role.

CREATE TABLE IF NOT EXISTS public.studio_product_licenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL CHECK (product_id ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  key_prefix TEXT NOT NULL CHECK (key_prefix ~ '^MBK1-[0-9A-HJKMNP-TV-Z]{5}$'),
  key_hash TEXT NOT NULL UNIQUE CHECK (char_length(key_hash) = 64 AND key_hash ~ '^[a-f0-9]{64}$'),
  created_by_user_id UUID NOT NULL,
  created_by_email TEXT NOT NULL CHECK (char_length(created_by_email) BETWEEN 1 AND 254),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  device_key_hash TEXT CHECK (device_key_hash IS NULL OR (char_length(device_key_hash) = 64 AND device_key_hash ~ '^[a-f0-9]{64}$')),
  device_key_type TEXT CHECK (device_key_type IS NULL OR device_key_type = 'android-keystore-ec-p256'),
  paired_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoked_by_user_id UUID,
  revoked_by_email TEXT,
  CHECK ((device_key_hash IS NULL AND device_key_type IS NULL AND paired_at IS NULL)
      OR (device_key_hash IS NOT NULL AND device_key_type IS NOT NULL AND paired_at IS NOT NULL)),
  CHECK ((revoked_at IS NULL AND revoked_by_user_id IS NULL AND revoked_by_email IS NULL)
      OR (revoked_at IS NOT NULL AND revoked_by_user_id IS NOT NULL AND revoked_by_email IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_studio_product_licenses_created
  ON public.studio_product_licenses (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_studio_product_licenses_active_product
  ON public.studio_product_licenses (product_id, created_at DESC)
  WHERE revoked_at IS NULL;

ALTER TABLE public.studio_product_licenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_product_licenses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.studio_product_licenses TO service_role;

CREATE OR REPLACE FUNCTION public.studio_bind_product_license(
  p_key_hash TEXT,
  p_device_key_hash TEXT,
  p_device_key_type TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_license public.studio_product_licenses;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_key_hash IS NULL OR p_key_hash !~ '^[a-f0-9]{64}$'
    OR p_device_key_hash IS NULL OR p_device_key_hash !~ '^[a-f0-9]{64}$'
    OR p_device_key_type IS DISTINCT FROM 'android-keystore-ec-p256' THEN
    RAISE EXCEPTION 'invalid product license binding' USING ERRCODE = '22023';
  END IF;

  -- A single conditional UPDATE serializes concurrent first activations. The
  -- first device wins; later requests can only re-activate the same key pair.
  UPDATE public.studio_product_licenses
    SET device_key_hash = coalesce(device_key_hash, p_device_key_hash),
        device_key_type = coalesce(device_key_type, p_device_key_type),
        paired_at = coalesce(paired_at, now()),
        last_seen_at = now()
    WHERE key_hash = p_key_hash
      AND revoked_at IS NULL
      AND (device_key_hash IS NULL OR (device_key_hash = p_device_key_hash AND device_key_type = p_device_key_type))
    RETURNING * INTO v_license;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'outcome', 'active',
      'license', jsonb_build_object(
        'id', v_license.id,
        'product_id', v_license.product_id,
        'label', v_license.label,
        'paired_at', v_license.paired_at,
        'device_key_hash', v_license.device_key_hash,
        'device_key_type', v_license.device_key_type,
        'revoked_at', v_license.revoked_at
      )
    );
  END IF;

  SELECT * INTO v_license
    FROM public.studio_product_licenses
    WHERE key_hash = p_key_hash
    LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'invalid');
  END IF;
  IF v_license.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'revoked');
  END IF;
  RETURN jsonb_build_object('outcome', 'device_mismatch');
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_check_product_license(
  p_license_id UUID,
  p_device_key_hash TEXT,
  p_device_key_type TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_license public.studio_product_licenses;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;
  IF p_license_id IS NULL
    OR p_device_key_hash IS NULL OR p_device_key_hash !~ '^[a-f0-9]{64}$'
    OR p_device_key_type IS DISTINCT FROM 'android-keystore-ec-p256' THEN
    RAISE EXCEPTION 'invalid product license check' USING ERRCODE = '22023';
  END IF;

  UPDATE public.studio_product_licenses
    SET last_seen_at = now()
    WHERE id = p_license_id
      AND revoked_at IS NULL
      AND device_key_hash = p_device_key_hash
      AND device_key_type = p_device_key_type
    RETURNING * INTO v_license;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'outcome', 'active',
      'license', jsonb_build_object(
        'id', v_license.id,
        'product_id', v_license.product_id,
        'label', v_license.label,
        'paired_at', v_license.paired_at,
        'device_key_hash', v_license.device_key_hash,
        'device_key_type', v_license.device_key_type,
        'revoked_at', v_license.revoked_at
      )
    );
  END IF;

  SELECT * INTO v_license
    FROM public.studio_product_licenses
    WHERE id = p_license_id
    LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'invalid');
  END IF;
  IF v_license.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'revoked');
  END IF;
  RETURN jsonb_build_object('outcome', 'device_mismatch');
END;
$function$;

REVOKE ALL ON FUNCTION public.studio_bind_product_license(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.studio_check_product_license(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.studio_bind_product_license(TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.studio_check_product_license(UUID, TEXT, TEXT) TO service_role;
