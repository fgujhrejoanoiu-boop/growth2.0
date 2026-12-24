import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { performance } from "node:perf_hooks";

export type EdgeFlagValue = string | number | boolean | null;

export type EdgeRuleOperator = "eq" | "in" | "contains" | "gt" | "lt";

export type EdgeEvalReason =
  | "rule_match"
  | "rollout_match"
  | "rollout_excluded"
  | "default"
  | "degraded_deterministic_fallback";

export interface EdgeFlagRule {
  id: string;
  attribute: string;
  operator: EdgeRuleOperator;
  value: EdgeFlagValue | ReadonlyArray<EdgeFlagValue>;
  rolloutPercentage?: number;
  returnValue?: EdgeFlagValue;
}

export interface EdgeFlagEvalInput {
  tenantId: string;
  flagKey: string;
  subjectId: string;
  attributes?: Record<string, EdgeFlagValue>;
  rules?: ReadonlyArray<EdgeFlagRule>;
  defaultValue: EdgeFlagValue;
  variationValue?: EdgeFlagValue;
  rolloutPercentage?: number;
  salt?: string;
}

export interface EdgeFlagEvalOutput {
  tenantId: string;
  flagKey: string;
  subjectId: string;
  value: EdgeFlagValue;
  bucket: number;
  matchedRuleId: string | null;
  reason: EdgeEvalReason;
  fallbackApplied: boolean;
  latencyMs: number;
  decisionSignature: string;
  auditChecksum: string;
}

export interface EdgeWorkerBackpressureConfig {
  maxBatchSize?: number;
  maxLatencyBudgetMs?: number;
}

export interface EdgeBatchEvalInput {
  items: ReadonlyArray<EdgeFlagEvalInput>;
  backpressure?: EdgeWorkerBackpressureConfig;
}

export interface EdgeBatchEvalOutput {
  totalEvaluated: number;
  p95LatencyMs: number;
  degradedFallback: boolean;
  batchChecksum: string;
  results: EdgeFlagEvalOutput[];
}

export class EdgeBackpressureError extends Error {
  public readonly code = "BACKPRESSURE_LIMIT_EXCEEDED" as const;
  public readonly requestedSize: number;
  public readonly maxBatchSize: number;

  constructor(requestedSize: number, maxBatchSize: number) {
    super(
      `BACKPRESSURE_LIMIT_EXCEEDED: batch size ${requestedSize} exceeds limit ${maxBatchSize}`,
    );
    this.name = "EdgeBackpressureError";
    this.requestedSize = requestedSize;
    this.maxBatchSize = maxBatchSize;
  }
}

const DEFAULT_MAX_BATCH_SIZE = 500;
const UINT32_MODULUS = 0x100000000;

function canonicalizeValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "null";
  }
  if (typeof value === "boolean" || typeof value === "number") {
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeValue(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const entries = sortedKeys.map(
      (key) => `${JSON.stringify(key)}:${canonicalizeValue(record[key])}`,
    );
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(String(value));
}

function buildCanonicalDecisionPayload(output: {
  tenantId: string;
  flagKey: string;
  subjectId: string;
  value: EdgeFlagValue;
  bucket: number;
  matchedRuleId: string | null;
  reason: EdgeEvalReason;
  fallbackApplied: boolean;
}): string {
  return canonicalizeValue({
    bucket: output.bucket,
    fallbackApplied: output.fallbackApplied,
    flagKey: output.flagKey,
    matchedRuleId: output.matchedRuleId,
    reason: output.reason,
    subjectId: output.subjectId,
    tenantId: output.tenantId,
    value: output.value,
  });
}

function signPayload(payload: string, signingSecret: string): string {
  return createHmac("sha256", signingSecret)
    .update(payload, "utf8")
    .digest("hex");
}

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function normalizeRolloutRatio(percentage: number): number {
  if (!Number.isFinite(percentage) || percentage <= 0) {
    return 0;
  }
  if (percentage >= 100) {
    return 1;
  }
  return percentage / 100;
}

function matchesRule(
  rule: EdgeFlagRule,
  attributes: Record<string, EdgeFlagValue>,
): boolean {
  if (!(rule.attribute in attributes)) {
    return false;
  }
  const actual = attributes[rule.attribute];

  switch (rule.operator) {
    case "eq":
      return actual === rule.value;
    case "in":
      return Array.isArray(rule.value) && rule.value.includes(actual);
    case "contains":
      return (
        typeof actual === "string" &&
        typeof rule.value === "string" &&
        actual.includes(rule.value)
      );
    case "gt":
      return (
        typeof actual === "number" &&
        typeof rule.value === "number" &&
        Number.isFinite(actual) &&
        Number.isFinite(rule.value) &&
        actual > rule.value
      );
    case "lt":
      return (
        typeof actual === "number" &&
        typeof rule.value === "number" &&
        Number.isFinite(actual) &&
        Number.isFinite(rule.value) &&
        actual < rule.value
      );
  }
}

function resolveRolloutValue(input: EdgeFlagEvalInput): EdgeFlagValue {
  if (input.variationValue !== undefined) {
    return input.variationValue;
  }
  if (typeof input.defaultValue === "boolean") {
    return !input.defaultValue;
  }
  return input.defaultValue;
}

function computeP95(values: ReadonlyArray<number>): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.ceil(sorted.length * 0.95) - 1,
  );
  return sorted[Math.max(0, index)];
}

/**
 * Computes a deterministic floating-point bucket in [0, 1) using SHA-256.
 */
export function computeDeterministicBucket(
  tenantId: string,
  flagKey: string,
  subjectId: string,
  salt = "",
): number {
  const input = `${tenantId}\0${flagKey}\0${subjectId}\0${salt}`;
  const digest = createHash("sha256").update(input, "utf8").digest();
  const uint32 = digest.readUInt32BE(0);
  return uint32 / UINT32_MODULUS;
}

/**
 * Evaluates a single edge feature flag with cryptographic HMAC-SHA256 decision
 * signing, SHA-256 audit checksum, and optional [SES-2] degraded-mode fallback.
 */
export function evaluateEdgeFlag(
  input: EdgeFlagEvalInput,
  signingSecret: string,
  degradedMode = false,
): EdgeFlagEvalOutput {
  if (!signingSecret) {
    throw new Error("Signing secret is required for edge flag evaluation");
  }

  const start = performance.now();
  const bucket = computeDeterministicBucket(
    input.tenantId,
    input.flagKey,
    input.subjectId,
    input.salt ?? "",
  );

  let value: EdgeFlagValue = input.defaultValue;
  let matchedRuleId: string | null = null;
  let reason: EdgeEvalReason = "default";
  let fallbackApplied = false;

  if (degradedMode) {
    value = input.defaultValue;
    matchedRuleId = null;
    reason = "degraded_deterministic_fallback";
    fallbackApplied = true;
  } else {
    const attributes = input.attributes ?? {};
    let ruleMatched = false;

    if (input.rules && input.rules.length > 0) {
      for (const rule of input.rules) {
        if (!matchesRule(rule, attributes)) {
          continue;
        }
        ruleMatched = true;
        matchedRuleId = rule.id;

        if (rule.rolloutPercentage !== undefined) {
          const ratio = normalizeRolloutRatio(rule.rolloutPercentage);
          if (bucket < ratio) {
            value =
              rule.returnValue !== undefined
                ? rule.returnValue
                : resolveRolloutValue(input);
            reason = "rule_match";
          } else {
            value = input.defaultValue;
            reason = "rollout_excluded";
          }
        } else {
          value =
            rule.returnValue !== undefined
              ? rule.returnValue
              : resolveRolloutValue(input);
          reason = "rule_match";
        }
        break;
      }
    }

    if (!ruleMatched && input.rolloutPercentage !== undefined) {
      const ratio = normalizeRolloutRatio(input.rolloutPercentage);
      if (bucket < ratio) {
        value = resolveRolloutValue(input);
        reason = "rollout_match";
      } else {
        value = input.defaultValue;
        reason = "rollout_excluded";
      }
    }
  }

  const canonicalPayload = buildCanonicalDecisionPayload({
    tenantId: input.tenantId,
    flagKey: input.flagKey,
    subjectId: input.subjectId,
    value,
    bucket,
    matchedRuleId,
    reason,
    fallbackApplied,
  });

  const decisionSignature = signPayload(canonicalPayload, signingSecret);
  const auditChecksum = sha256Hex(canonicalPayload);
  const latencyMs = Math.max(0, performance.now() - start);

  return {
    tenantId: input.tenantId,
    flagKey: input.flagKey,
    subjectId: input.subjectId,
    value,
    bucket,
    matchedRuleId,
    reason,
    fallbackApplied,
    latencyMs,
    decisionSignature,
    auditChecksum,
  };
}

/**
 * Verifies the HMAC-SHA256 decision signature in constant time.
 */
export function verifyEdgeDecisionSignature(
  output: EdgeFlagEvalOutput,
  signingSecret: string,
): boolean {
  if (!signingSecret || !output.decisionSignature) {
    return false;
  }
  const canonicalPayload = buildCanonicalDecisionPayload(output);
  const expectedHex = signPayload(canonicalPayload, signingSecret);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = Buffer.from(output.decisionSignature, "hex");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Evaluates a batch of edge feature flags with adaptive worker backpressure
 * enforcement and summary latency/checksum metrics.
 */
export function evaluateEdgeFlagBatch(
  input: EdgeBatchEvalInput,
  signingSecret: string,
  degradedMode = false,
): EdgeBatchEvalOutput {
  const maxBatchSize =
    input.backpressure?.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE;
  if (input.items.length > maxBatchSize) {
    throw new EdgeBackpressureError(input.items.length, maxBatchSize);
  }

  const results = input.items.map((item) =>
    evaluateEdgeFlag(item, signingSecret, degradedMode),
  );
  const latencies = results.map((result) => result.latencyMs);
  const p95LatencyMs = computeP95(latencies);
  const batchChecksum = sha256Hex(
    results.map((result) => result.auditChecksum).join(":"),
  );

  return {
    totalEvaluated: results.length,
    p95LatencyMs,
    degradedFallback: degradedMode,
    batchChecksum,
    results,
  };
}
