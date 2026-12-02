-- MotorBoy Studio knowledge foundation.
-- Apply manually to a dedicated PostgreSQL database after reviewing the migration.

BEGIN;

CREATE TABLE IF NOT EXISTS vehicle_brands (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  country_code CHAR(2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vehicle_models (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  brand_id BIGINT NOT NULL REFERENCES vehicle_brands(id),
  name TEXT NOT NULL,
  model_year_from SMALLINT,
  model_year_to SMALLINT,
  engine_code TEXT,
  displacement_cc NUMERIC(7,2),
  fuel_system TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brand_id, name, model_year_from, engine_code)
);

CREATE TABLE IF NOT EXISTS ecu_profiles (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_model_id BIGINT REFERENCES vehicle_models(id),
  manufacturer TEXT,
  ecu_model TEXT NOT NULL,
  protocol TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sensor_specs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_model_id BIGINT REFERENCES vehicle_models(id),
  sensor_code TEXT NOT NULL,
  display_name TEXT NOT NULL,
  unit TEXT,
  min_value NUMERIC,
  max_value NUMERIC,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(180) NOT NULL,
  category VARCHAR(32) NOT NULL CHECK (category IN (
    'vehicle', 'engine', 'ecu', 'sensor', 'diagnostics', 'repair',
    'maintenance', 'wiring', 'parts', 'shop_policy'
  )),
  source_uri TEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'in_review', 'published', 'rejected', 'archived')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  search_vector TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS knowledge_chunks_search_idx
  ON knowledge_chunks USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS knowledge_documents_status_idx
  ON knowledge_documents (status, category, updated_at DESC);
CREATE INDEX IF NOT EXISTS vehicle_models_brand_idx
  ON vehicle_models (brand_id, name);
CREATE INDEX IF NOT EXISTS ecu_profiles_model_idx
  ON ecu_profiles (vehicle_model_id);
CREATE INDEX IF NOT EXISTS sensor_specs_model_idx
  ON sensor_specs (vehicle_model_id, sensor_code);

CREATE TABLE IF NOT EXISTS diagnostic_trouble_codes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_model_id BIGINT REFERENCES vehicle_models(id),
  code VARCHAR(24) NOT NULL,
  system_name TEXT,
  description TEXT NOT NULL,
  likely_causes JSONB NOT NULL DEFAULT '[]'::jsonb,
  verification_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (vehicle_model_id, code)
);

CREATE TABLE IF NOT EXISTS repair_procedures (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_model_id BIGINT REFERENCES vehicle_models(id),
  title TEXT NOT NULL,
  symptom TEXT,
  procedure JSONB NOT NULL DEFAULT '[]'::jsonb,
  safety_notes TEXT,
  source_document_id UUID REFERENCES knowledge_documents(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tool_registry (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tool_name VARCHAR(100) NOT NULL UNIQUE,
  description TEXT NOT NULL,
  permission VARCHAR(80) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  approval_required BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor VARCHAR(120) NOT NULL,
  action VARCHAR(120) NOT NULL,
  resource_type VARCHAR(80) NOT NULL,
  resource_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
