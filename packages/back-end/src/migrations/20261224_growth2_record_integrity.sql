-- Run in the same schema as the 16 batches, in an owner transaction.
-- Validate existing rows too. An orphan or a wrong-feature reference aborts
-- the migration so the operator can reconcile it with the original journal.
CREATE OR REPLACE FUNCTION growth2_reject_usage_mutation()
RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN
  RAISE EXCEPTION 'Growth2 metering entries are append-only' USING ERRCODE = '55000';
END
$function$;

DO $integrity$
DECLARE
  batch_no integer;
  records_table text;
  child_table text;
  kind text;
  constraint_name text;
BEGIN
  FOR batch_no IN 1..16 LOOP
    records_table := format('growth2_batch%s_records', batch_no);
    EXECUTE format(
      'CREATE UNIQUE INDEX IF NOT EXISTS %I ON %I (tenant_id, feature_id, id)',
      records_table || '_scope', records_table);

    FOREACH kind IN ARRAY ARRAY['usage_ledger', 'cloudevents'] LOOP
      child_table := format('growth2_batch%s_%s', batch_no, kind);
      -- The first outbox has no feature column. Its original tenant/record FK
      -- remains authoritative, with the feature checked at the API boundary.
      CONTINUE WHEN batch_no = 1 AND kind = 'cloudevents';
      constraint_name := child_table || '_scope_fk';
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
          WHERE conrelid = child_table::regclass AND conname = constraint_name
      ) THEN
        EXECUTE format(
          'ALTER TABLE %I ADD CONSTRAINT %I
           FOREIGN KEY (tenant_id, feature_id, record_id)
           REFERENCES %I (tenant_id, feature_id, id) ON DELETE %s',
          child_table, constraint_name, records_table,
          CASE WHEN kind = 'usage_ledger' THEN 'RESTRICT' ELSE 'CASCADE' END);
      END IF;

      IF kind = 'usage_ledger' THEN
        EXECUTE format(
          'CREATE INDEX IF NOT EXISTS %I ON %I (tenant_id, feature_id, record_id)',
          child_table || '_record', child_table);
        EXECUTE format('DROP TRIGGER IF EXISTS growth2_usage_immutable ON %I', child_table);
        EXECUTE format(
          'CREATE TRIGGER growth2_usage_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
           ON %I FOR EACH STATEMENT EXECUTE FUNCTION growth2_reject_usage_mutation()',
          child_table);
      END IF;
    END LOOP;
  END LOOP;
END
$integrity$;
