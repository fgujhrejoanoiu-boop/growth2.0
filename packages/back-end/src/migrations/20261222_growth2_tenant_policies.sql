-- Apply after all sixteen batch migrations as the schema owner.
-- The app role must have neither SUPERUSER nor BYPASSRLS. Its tenant
-- setting must be transaction-local, including on pooled connections.
DO $policy$
DECLARE
  batch_no integer;
  relation text;
  kind text;
BEGIN
  FOR batch_no IN 1..16 LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS request_hash char(64)', 'growth2_batch' || batch_no || '_records');
    FOREACH kind IN ARRAY ARRAY['records','usage_ledger','cloudevents'] LOOP
      relation := 'growth2_batch' || batch_no || '_' || kind;
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
      EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', relation);
      EXECUTE format('DROP POLICY IF EXISTS growth2_tenant_scope ON %I', relation);
      EXECUTE format(
        'CREATE POLICY growth2_tenant_scope ON %I
           USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), ''''))
           WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), ''''))',
        relation);
    END LOOP;
  END LOOP;
END
$policy$;
