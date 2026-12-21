import { createHash, createHmac } from "node:crypto";

export type SqlDialect = "duckdb" | "snowflake" | "bigquery" | "clickhouse";

export type ValidatorExecutionMode =
  | "duckdb_wasm_local_preview"
  | "syntax_lint_only";

export type DiagnosticSeverity = "error" | "warning";

export interface SqlDiagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
}

export interface DuckDbSqlValidatorInput {
  tenantId: string;
  dialect: SqlDialect;
  sql: string;
  sampleRowLimit: number;
}

export interface DuckDbSqlValidatorOutput {
  tenantId: string;
  dialect: SqlDialect;
  sampleRowLimit: number;
  valid: boolean;
  diagnostics: SqlDiagnostic[];
  executionMode: ValidatorExecutionMode;
  degradedFallback: boolean;
  sqlHash: string;
  auditChecksum: string;
  validatorSignature: string;
}

const MIN_SAMPLE_ROW_LIMIT = 1;
const MAX_SAMPLE_ROW_LIMIT = 100000;
const FORBIDDEN_MUTATING_KEYWORD_REGEX =
  /\b(DROP|DELETE|TRUNCATE|ALTER|INSERT|UPDATE|GRANT|REVOKE)\b/i;
const SELECT_KEYWORD_REGEX = /\bSELECT\b/i;
const FROM_KEYWORD_REGEX = /\bFROM\b/i;
const SAFE_DIVIDE_REGEX = /\bSAFE_DIVIDE\s*\(/i;
const ILIKE_KEYWORD_REGEX = /\bILIKE\b/i;

const EXECUTION_MODES = {
  preview: "duckdb_wasm_local_preview",
  lintOnly: "syntax_lint_only",
} as const;

function hasBalancedParentheses(sql: string): boolean {
  let depth = 0;
  let inSingleQuote = false;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }

    if (inSingleQuote) {
      continue;
    }

    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth < 0) {
        return false;
      }
    }
  }

  return depth === 0;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmacSha256Hex(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value, "utf8").digest("hex");
}

export function validateDryRunMetricSql(
  input: DuckDbSqlValidatorInput,
  signingSecret: string,
  degraded = false,
): DuckDbSqlValidatorOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string");
  }

  if (
    !Number.isInteger(input.sampleRowLimit) ||
    input.sampleRowLimit < MIN_SAMPLE_ROW_LIMIT ||
    input.sampleRowLimit > MAX_SAMPLE_ROW_LIMIT
  ) {
    throw new Error(
      `Invalid sampleRowLimit: must be an integer between ${MIN_SAMPLE_ROW_LIMIT} and ${MAX_SAMPLE_ROW_LIMIT}`,
    );
  }

  const trimmedSql = input.sql.trim();
  if (trimmedSql.length === 0) {
    throw new Error("Invalid read-only SQL: SQL must not be empty");
  }

  if (FORBIDDEN_MUTATING_KEYWORD_REGEX.test(trimmedSql)) {
    throw new Error(
      "Invalid read-only SQL: mutating keywords are not permitted",
    );
  }

  const diagnostics: SqlDiagnostic[] = [];

  if (!hasBalancedParentheses(trimmedSql)) {
    diagnostics.push({
      code: "UNBALANCED_PARENTHESES",
      severity: "error",
      message: "SQL contains unbalanced parentheses.",
    });
  }

  if (!SELECT_KEYWORD_REGEX.test(trimmedSql)) {
    diagnostics.push({
      code: "MISSING_SELECT",
      severity: "error",
      message: "SQL must include a SELECT clause.",
    });
  }

  if (!FROM_KEYWORD_REGEX.test(trimmedSql)) {
    diagnostics.push({
      code: "MISSING_FROM",
      severity: "error",
      message: "SQL must include a FROM clause.",
    });
  }

  if (input.dialect !== "bigquery" && SAFE_DIVIDE_REGEX.test(trimmedSql)) {
    diagnostics.push({
      code: "DIALECT_PORTABILITY_SAFE_DIVIDE",
      severity: "warning",
      message: `SAFE_DIVIDE is specific to bigquery and may not be portable to ${input.dialect}.`,
    });
  }

  if (input.dialect === "bigquery" && ILIKE_KEYWORD_REGEX.test(trimmedSql)) {
    diagnostics.push({
      code: "DIALECT_PORTABILITY_ILIKE",
      severity: "warning",
      message: "ILIKE is not supported in standard BigQuery SQL.",
    });
  }

  const valid = diagnostics.length === 0;
  const degradedFallback = degraded === true;
  const executionMode: ValidatorExecutionMode = degradedFallback
    ? EXECUTION_MODES.lintOnly
    : EXECUTION_MODES.preview;

  const sqlHash = sha256Hex(trimmedSql);
  const auditPayload = JSON.stringify({
    tenantId: input.tenantId,
    dialect: input.dialect,
    sampleRowLimit: input.sampleRowLimit,
    valid,
    executionMode,
    degradedFallback,
    sqlHash,
    diagnosticCodes: diagnostics.map((diagnostic) => diagnostic.code),
  });
  const auditChecksum = sha256Hex(auditPayload);
  const validatorSignature = hmacSha256Hex(auditChecksum, signingSecret);

  return {
    tenantId: input.tenantId,
    dialect: input.dialect,
    sampleRowLimit: input.sampleRowLimit,
    valid,
    diagnostics,
    executionMode,
    degradedFallback,
    sqlHash,
    auditChecksum,
    validatorSignature,
  };
}
