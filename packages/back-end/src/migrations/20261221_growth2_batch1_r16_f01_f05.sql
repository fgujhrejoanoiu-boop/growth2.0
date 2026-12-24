-- Growth 2.0 Batch 1 (R16-F01..R16-F05) Idempotent PostgreSQL-Compatible DDL Migration
-- Part of #2 (R16-F01, R16-F02, R16-F03, R16-F04, R16-F05)

CREATE TABLE IF NOT EXISTS growth2_batch1_records (
  id                VARCHAR(128) NOT NULL,
  tenant_id         VARCHAR(128) NOT NULL,
  feature_id        VARCHAR(16)  NOT NULL,
  name              VARCHAR(200) NOT NULL,
  status            VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
  version           INTEGER      NOT NULL DEFAULT 1,
  idempotency_key   VARCHAR(256) NOT NULL,
  payload_json      JSONB        NOT NULL,
  result_json       JSONB        NOT NULL,
  audit_checksum    CHAR(64)     NOT NULL,
  decision_hmac     CHAR(64)     NOT NULL,
  server_latency_ms DOUBLE PRECISION NOT NULL,
  created_by        VARCHAR(128) NOT NULL,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  deleted_at        TIMESTAMPTZ  NULL,
  PRIMARY KEY (tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_g2_b1_tenant_feature_idem
  ON growth2_batch1_records (tenant_id, feature_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_g2_b1_tenant_feature_active
  ON growth2_batch1_records (tenant_id, feature_id, deleted_at, updated_at DESC);

CREATE TABLE IF NOT EXISTS growth2_batch1_usage_ledger (
  entry_id          VARCHAR(128) NOT NULL,
  tenant_id         VARCHAR(128) NOT NULL,
  feature_id        VARCHAR(16)  NOT NULL,
  record_id         VARCHAR(128) NOT NULL,
  actor_id          VARCHAR(128) NOT NULL,
  tokens_consumed   BIGINT       NOT NULL CHECK (tokens_consumed >= 0),
  entry_checksum    CHAR(64)     NOT NULL,
  recorded_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, entry_id)
);

CREATE INDEX IF NOT EXISTS idx_g2_b1_ledger_tenant_feature
  ON growth2_batch1_usage_ledger (tenant_id, feature_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS growth2_batch1_cloudevents (
  event_id          VARCHAR(128) NOT NULL,
  tenant_id         VARCHAR(128) NOT NULL,
  record_id         VARCHAR(128) NOT NULL,
  event_type        VARCHAR(256) NOT NULL,
  source            VARCHAR(256) NOT NULL,
  specversion       VARCHAR(16)  NOT NULL DEFAULT '1.0',
  data_json         JSONB        NOT NULL,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, event_id),
  CONSTRAINT fk_g2_b1_events_record
    FOREIGN KEY (tenant_id, record_id)
    REFERENCES growth2_batch1_records (tenant_id, id)
    ON DELETE CASCADE
);
