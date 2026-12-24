-- Growth2.0 Batch 16 (R16-F76..R16-F80) Idempotent PostgreSQL-Compatible DDL Migration
-- Sovereign Postgres-ready schema with tenant-scoped composite unique/query indexes & ON DELETE CASCADE

CREATE TABLE IF NOT EXISTS growth2_batch16_records (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  feature_id TEXT NOT NULL CHECK (feature_id IN ('R16-F76', 'R16-F77', 'R16-F78', 'R16-F79', 'R16-F80')),
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'DEGRADED_FALLBACK', 'ARCHIVED', 'DELETED')),
  idempotency_key TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  payload JSONB NOT NULL,
  result JSONB NOT NULL,
  audit_checksum TEXT NOT NULL,
  decision_hmac TEXT NOT NULL,
  server_latency_ms DOUBLE PRECISION NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_growth2_b16_tenant_feature_idem UNIQUE (tenant_id, feature_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_growth2_b16_records_tenant_feature_active
  ON growth2_batch16_records (tenant_id, feature_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS growth2_batch16_usage_ledger (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  feature_id TEXT NOT NULL CHECK (feature_id IN ('R16-F76', 'R16-F77', 'R16-F78', 'R16-F79', 'R16-F80')),
  record_id TEXT NOT NULL,
  units_consumed INTEGER NOT NULL CHECK (units_consumed >= 0),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_growth2_b16_ledger_tenant_feature_time
  ON growth2_batch16_usage_ledger (tenant_id, feature_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS growth2_batch16_cloudevents (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  feature_id TEXT NOT NULL CHECK (feature_id IN ('R16-F76', 'R16-F77', 'R16-F78', 'R16-F79', 'R16-F80')),
  record_id TEXT NOT NULL,
  specversion TEXT NOT NULL,
  type TEXT NOT NULL,
  source TEXT NOT NULL,
  subject TEXT NOT NULL,
  time TEXT NOT NULL,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT fk_growth2_b16_events_record
    FOREIGN KEY (tenant_id, record_id)
    REFERENCES growth2_batch16_records (tenant_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_growth2_b16_events_tenant_record
  ON growth2_batch16_cloudevents (tenant_id, record_id, created_at DESC);
