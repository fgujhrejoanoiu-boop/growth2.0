import { createHash, createHmac } from "node:crypto";
import {
  validateDryRunMetricSql,
  type DuckDbSqlValidatorInput,
} from "../../src/services/growth2/r16F42DuckDbSqlValidatorEngine";

const TEST_SIGNING_SECRET = "test-signing-secret-r16-f42";

function buildInput(
  overrides: Partial<DuckDbSqlValidatorInput> = {},
): DuckDbSqlValidatorInput {
  return {
    tenantId: "org_test_123",
    dialect: "duckdb",
    sql: "SELECT user_id, COUNT(*) AS events FROM analytics.events GROUP BY user_id",
    sampleRowLimit: 100,
    ...overrides,
  };
}

describe("validateDryRunMetricSql (R16-F42)", () => {
  it("passes a valid read-only SELECT query with valid: true and preview mode", () => {
    const input = buildInput();
    const result = validateDryRunMetricSql(input, TEST_SIGNING_SECRET);

    expect(result.valid).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.executionMode).toBe("duckdb_wasm_local_preview");
    expect(result.degradedFallback).toBe(false);
    expect(result.sqlHash).toBe(
      createHash("sha256").update(input.sql.trim(), "utf8").digest("hex"),
    );
  });

  it("throws 'Invalid read-only SQL' for DROP and DELETE statements", () => {
    expect(() =>
      validateDryRunMetricSql(
        buildInput({ sql: "DROP TABLE analytics.events" }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid read-only SQL");

    expect(() =>
      validateDryRunMetricSql(
        buildInput({ sql: "DELETE FROM analytics.events WHERE id = 1" }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid read-only SQL");
  });

  it("throws 'Invalid read-only SQL' for empty SQL", () => {
    expect(() =>
      validateDryRunMetricSql(buildInput({ sql: "   " }), TEST_SIGNING_SECRET),
    ).toThrow("Invalid read-only SQL");
  });

  it("throws 'Invalid sampleRowLimit' when sampleRowLimit is out of bounds", () => {
    expect(() =>
      validateDryRunMetricSql(
        buildInput({ sampleRowLimit: 0 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid sampleRowLimit");

    expect(() =>
      validateDryRunMetricSql(
        buildInput({ sampleRowLimit: 100001 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid sampleRowLimit");
  });

  it("reports diagnostics with valid: false for unbalanced parentheses or missing FROM", () => {
    const unbalanced = validateDryRunMetricSql(
      buildInput({ sql: "SELECT COUNT(* FROM analytics.events" }),
      TEST_SIGNING_SECRET,
    );
    expect(unbalanced.valid).toBe(false);
    expect(
      unbalanced.diagnostics.some((d) => d.code === "UNBALANCED_PARENTHESES"),
    ).toBe(true);

    const missingFrom = validateDryRunMetricSql(
      buildInput({ sql: "SELECT 1 AS one" }),
      TEST_SIGNING_SECRET,
    );
    expect(missingFrom.valid).toBe(false);
    expect(missingFrom.diagnostics.some((d) => d.code === "MISSING_FROM")).toBe(
      true,
    );
  });

  it("reports dialect portability warnings", () => {
    const safeDivideOnDuckDb = validateDryRunMetricSql(
      buildInput({
        dialect: "duckdb",
        sql: "SELECT SAFE_DIVIDE(a, b) FROM analytics.metrics",
      }),
      TEST_SIGNING_SECRET,
    );
    expect(safeDivideOnDuckDb.valid).toBe(false);
    expect(
      safeDivideOnDuckDb.diagnostics.some(
        (d) => d.code === "DIALECT_PORTABILITY_SAFE_DIVIDE",
      ),
    ).toBe(true);

    const ilikeOnBigQuery = validateDryRunMetricSql(
      buildInput({
        dialect: "bigquery",
        sql: "SELECT user_id FROM analytics.users WHERE email ILIKE '%@example.com'",
      }),
      TEST_SIGNING_SECRET,
    );
    expect(ilikeOnBigQuery.valid).toBe(false);
    expect(
      ilikeOnBigQuery.diagnostics.some(
        (d) => d.code === "DIALECT_PORTABILITY_ILIKE",
      ),
    ).toBe(true);
  });

  it("switches to syntax_lint_only when degraded mode is enabled", () => {
    const result = validateDryRunMetricSql(
      buildInput(),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.valid).toBe(true);
    expect(result.executionMode).toBe("syntax_lint_only");
    expect(result.degradedFallback).toBe(true);
  });

  it("produces a verifiable HMAC-SHA256 validatorSignature over auditChecksum", () => {
    const result = validateDryRunMetricSql(buildInput(), TEST_SIGNING_SECRET);
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.validatorSignature).toBe(expectedSignature);
    expect(result.validatorSignature).toMatch(/^[0-9a-f]{64}$/);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
  });
});
