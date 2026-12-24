-- Growth 2.0 Batch 15 (R16-F71..R16-F75, Issue #3) Idempotent PostgreSQL DDL Migration
-- Mirrors MongoDB collections growth2_batch15_{records,usage_ledger,cloudevents}

CREATE TABLE IF NOT EXISTS growth2_batch15_records (
  id VARCHAR(128) NOT NULL,
  tenant_id VARCHAR(128) NOT NULL,
  feature_id VARCHAR(16) NOT NULL CHECK (feature_id IN ('R16-F71', 'R16-F72', 'R16-F73', 'R16-F74', 'R16-F75')),
  name VARCHAR(160) NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (status IN ('ACTIVE', 'DEGRADED_FALLBACK', 'ARCHIVED', 'DELETED')),
  idempotency_key VARCHAR(256) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  payload_json JSONB NOT NULL,
  result_json JSONB NOT NULL,
  audit_checksum CHAR(64) NOT NULL,
  decision_hmac CHAR(64) NOT NULL,
  server_latency_ms DOUBLE PRECISION NOT NULL,
  created_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  PRIMARY KEY (tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_growth2_b15_records_tenant_feature_idem
  ON growth2_batch15_records (tenant_id, feature_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_growth2_b15_records_tenant_feature_active
  ON growth2_batch15_records (tenant_id, feature_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS growth2_batch15_usage_ledger (
  id VARCHAR(128) NOT NULL,
  tenant_id VARCHAR(128) NOT NULL,
  feature_id VARCHAR(16) NOT NULL CHECK (feature_id IN ('R16-F71', 'R16-F72', 'R16-F73', 'R16-F74', 'R16-F75')),
  record_id VARCHAR(128) NOT NULL,
  units_consumed BIGINT NOT NULL CHECK (units_consumed >= 0),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_growth2_b15_ledger_tenant_feature_time
  ON growth2_batch15_usage_ledger (tenant_id, feature_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS growth2_batch15_cloudevents (
  id VARCHAR(128) NOT NULL,
  tenant_id VARCHAR(128) NOT NULL,
  feature_id VARCHAR(16) NOT NULL CHECK (feature_id IN ('R16-F71', 'R16-F72', 'R16-F73', 'R16-F74', 'R16-F75')),
  record_id VARCHAR(128) NOT NULL,
  specversion VARCHAR(16) NOT NULL DEFAULT '1.0',
  type VARCHAR(256) NOT NULL,
  source VARCHAR(256) NOT NULL,
  subject VARCHAR(256) NOT NULL,
  event_time TIMESTAMPTZ NOT NULL,
  data_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT fk_growth2_b15_cloudevents_record
    FOREIGN KEY (tenant_id, record_id)
    REFERENCES growth2_batch15_records (tenant_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_growth2_b15_cloudevents_tenant_record
  ON growth2_batch15_cloudevents (tenant_id, record_id);
