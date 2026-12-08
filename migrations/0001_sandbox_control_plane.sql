CREATE TABLE IF NOT EXISTS sandbox_quota_snapshots (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('verified')),
  verified_at TEXT NOT NULL,
  source_url TEXT NOT NULL CHECK (source_url LIKE 'https://%'),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  limits_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sandbox_quota_snapshots_created
  ON sandbox_quota_snapshots (created_at DESC);

CREATE TABLE IF NOT EXISTS sandbox_usage_records (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  job_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  active_cpu_seconds REAL NOT NULL DEFAULT 0 CHECK (active_cpu_seconds >= 0),
  memory_gb_hours REAL NOT NULL DEFAULT 0 CHECK (memory_gb_hours >= 0),
  creations REAL NOT NULL DEFAULT 0 CHECK (creations >= 0),
  data_transfer_gb REAL NOT NULL DEFAULT 0 CHECK (data_transfer_gb >= 0),
  snapshot_storage_gb REAL NOT NULL DEFAULT 0 CHECK (snapshot_storage_gb >= 0),
  drive_storage_gb REAL NOT NULL DEFAULT 0 CHECK (drive_storage_gb >= 0),
  drive_reads_gb REAL NOT NULL DEFAULT 0 CHECK (drive_reads_gb >= 0),
  drive_writes_gb REAL NOT NULL DEFAULT 0 CHECK (drive_writes_gb >= 0),
  stop_failed INTEGER NOT NULL DEFAULT 0 CHECK (stop_failed IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sandbox_usage_started
  ON sandbox_usage_records (started_at);
