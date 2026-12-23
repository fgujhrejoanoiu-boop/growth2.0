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
      .filter((f) => /^2026122[12]_growth2_.*\.sql$/.test(f))
      .sort();
    assert.equal(files.length, 17);
    for (let pass = 0; pass < 2; pass++)
      for (const file of files)
        await query(await readFile(new URL(file, directory), "utf8"));
    await query("GRANT USAGE ON SCHEMA " + role + " TO " + role);
    await query(
      "GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA " + role + " TO " + role,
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
      await query("SET LOCAL app.current_tenant_id='beta'");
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
