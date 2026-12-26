import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import pg from "pg";

test("all Growth2 migrations replay and isolate a restricted PostgreSQL role", async () => {
  const connectionString = process.env.GROWTH2_TEST_PG_URL;
  assert.ok(
    connectionString,
    "Set GROWTH2_TEST_PG_URL to a disposable database with CREATEROLE",
  );
  const client = new pg.Client({ connectionString });
  const role = "growth2_test_" + randomBytes(8).toString("hex");
  await client.connect();
  const query = (sql) => client.query(sql);
  try {
    await query("BEGIN");
    await query("CREATE SCHEMA " + role);
    await query("SET LOCAL search_path = " + role);
    await query("CREATE ROLE " + role + " NOLOGIN NOSUPERUSER NOBYPASSRLS");
    const directory = new URL("../src/migrations/", import.meta.url);
    const files = (await readdir(directory))
      .filter((f) => /^2026122[124]_growth2_.*\.sql$/.test(f))
      .sort();
    assert.equal(files.length, 18);
    for (let pass = 0; pass < 2; pass++)
      for (const file of files)
        await query(await readFile(new URL(file, directory), "utf8"));
    await query("GRANT USAGE ON SCHEMA " + role + " TO " + role);
    await query(
      "GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA " +
        role +
        " TO " +
        role,
    );
    const tables = await query(
      "SELECT tablename,rowsecurity FROM pg_tables WHERE schemaname = current_schema()",
    );
    assert.equal(tables.rowCount, 48);
    assert.ok(tables.rows.every((t) => t.rowsecurity));
    await query("SET LOCAL ROLE " + role);
    const expectFailure = async (sql, code) => {
      await query("SAVEPOINT expected_error");
      await assert.rejects(query(sql), { code });
      await query("ROLLBACK TO expected_error");
    };
    for (let batch = 1; batch <= 16; batch++) {
      const table = "growth2_batch" + batch + "_records";
      const feature = "R16-F" + String(5 * batch - 4).padStart(2, "0");
      const fields = (
        await client.query(
          "SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1",
          [table],
        )
      ).rows.map((r) => r.column_name);
      const payload = fields.includes("payload_json")
        ? "payload_json,result_json"
        : "payload,result";
      const insert = (tenant, id) =>
        "INSERT INTO " +
        table +
        " (tenant_id,id,feature_id,name,status,idempotency_key," +
        payload +
        ",audit_checksum,decision_hmac,server_latency_ms,created_by) VALUES ('" +
        tenant +
        "','" +
        id +
        "','" +
        feature +
        "','test','ACTIVE','key','{}','{}',repeat('a',64),repeat('b',64),1,'operator')";
      await query("SET LOCAL app.current_tenant_id='alpha'");
      await query(insert("alpha", "one"));
      await expectFailure(insert("alpha", "two"), "23505");
      await expectFailure(insert("beta", "one"), "42501");
      const ledger = "growth2_batch" + batch + "_usage_ledger";
      const events = "growth2_batch" + batch + "_cloudevents";
      const otherFeature = "R16-F" + String(5 * batch - 3).padStart(2, "0");
      const charge = (scope, parent) =>
        batch === 1
          ? `INSERT INTO ${ledger}
               (entry_id, tenant_id, feature_id, record_id, actor_id, tokens_consumed, entry_checksum)
             VALUES ('usage', 'alpha', '${scope}', '${parent}', 'operator', 5, repeat('a',64))`
          : `INSERT INTO ${ledger}
               (id, tenant_id, feature_id, record_id, units_consumed)
             VALUES ('usage', 'alpha', '${scope}', '${parent}', 5)`;
      const event = (scope) =>
        batch === 1
          ? `INSERT INTO ${events}
               (event_id, tenant_id, record_id, event_type, source, data_json)
             VALUES ('event', 'alpha', 'one', 'test', 'growth2', '{}')`
          : `INSERT INTO ${events}
               (id, tenant_id, feature_id, record_id, specversion, type, source, subject,
                ${batch === 16 ? "time, data" : "event_time, data_json"})
             VALUES ('event', 'alpha', '${scope}', 'one', '1.0', 'test', 'growth2', 'one', now(), '{}')`;
      await expectFailure(charge(feature, "missing"), "23503");
      await expectFailure(charge(otherFeature, "one"), "23503");
      if (batch !== 1) await expectFailure(event(otherFeature), "23503");
      await query(event(feature));
      await query("SAVEPOINT unmetered");
      await query("DELETE FROM " + table);
      assert.equal((await query("SELECT * FROM " + events)).rowCount, 0);
      await query("ROLLBACK TO unmetered");
      await query(charge(feature, "one"));
      // RESTRICT reports restrict_violation on newer servers and foreign_key_violation on PostgreSQL 16.
      await expectFailure("DELETE FROM " + table, /^(23001|23503)$/);
      await expectFailure(
        "UPDATE " + ledger + " SET recorded_at = now()",
        "55000",
      );
      await expectFailure("DELETE FROM " + ledger, "55000");
      await expectFailure("TRUNCATE " + ledger, "55000");
      for (const child of [ledger, events])
        assert.equal((await query("SELECT * FROM " + child)).rowCount, 1);
      await query("SET LOCAL app.current_tenant_id='beta'");
      for (const child of [ledger, events])
        assert.equal((await query("SELECT * FROM " + child)).rowCount, 0);
      assert.equal((await query("SELECT * FROM " + table)).rowCount, 0);
      await query(insert("beta", "one"));
      assert.deepEqual((await query("SELECT tenant_id FROM " + table)).rows, [
        { tenant_id: "beta" },
      ]);
      await query("RESET app.current_tenant_id");
      assert.equal((await query("SELECT * FROM " + table)).rowCount, 0);
    }
  } finally {
    try {
      await query("ROLLBACK");
    } finally {
      await client.end();
    }
  }
});
