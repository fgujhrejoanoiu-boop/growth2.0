import { createHash, createHmac } from "node:crypto";

export type GuardrailDirection = "lower_is_worse" | "higher_is_worse";

export type GuardrailRollbackAction = "rollback" | "hold" | "continue";

export interface GuardrailMetricInput {
  metricKey: string;
  baselineMean: number;
  treatmentMean: number;
  stdError: number;
  maxRegressionPct: number;
  direction: GuardrailDirection;
}

export interface GuardrailRollbackInput {
  tenantId: string;
  experimentKey: string;
  targetService: string;
  guardrails: ReadonlyArray<GuardrailMetricInput>;
  retryAttempt?: number;
  baseBackoffMs?: number;
  recentTargetFailures?: number;
}

export interface GuardrailMetricEvaluation {
  metricKey: string;
  baselineMean: number;
  treatmentMean: number;
  stdError: number;
  maxRegressionPct: number;
  direction: GuardrailDirection;
  delta: number;
  regressionPct: number;
  zScore: number;
  negativeMovement: boolean;
  breached: boolean;
}

export interface GuardrailRollbackOutput {
  tenantId: string;
  experimentKey: string;
  targetService: string;
  action: GuardrailRollbackAction;
  breachedMetrics: string[];
  evaluations: GuardrailMetricEvaluation[];
  nextRetryDelayMs: number;
  circuitOpen: boolean;
  degradedFallback: boolean;
  auditChecksum: string;
  decisionSignature: string;
}

const Z_SCORE_THRESHOLD = 1.96;
const DEFAULT_BASE_BACKOFF_MS = 250;
const MAX_BACKOFF_BASE_MS = 30000;
const MAX_JITTER_MS = 100;
const MIN_RETRY_ATTEMPT = 0;
const MAX_RETRY_ATTEMPT = 10;
const DEGRADED_FAILURE_THRESHOLD = 3;
const CIRCUIT_BREAKER_FAILURE_THRESHOLD = 5;

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

function assertFiniteNumber(value: unknown, fieldName: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${fieldName} must be a finite number`);
  }
  return value;
}

function computeDeterministicJitterMs(seed: string): number {
  const digest = createHash("sha256").update(seed, "utf8").digest();
  const sample = digest.readUInt32BE(0);
  return sample % (MAX_JITTER_MS + 1);
}

function evaluateMetric(
  metric: GuardrailMetricInput,
  index: number,
): GuardrailMetricEvaluation {
  const metricKey = assertNonEmptyString(
    metric.metricKey,
    `guardrails[${index}].metricKey`,
  );
  const baselineMean = assertFiniteNumber(
    metric.baselineMean,
    `guardrails[${index}].baselineMean`,
  );
  const treatmentMean = assertFiniteNumber(
    metric.treatmentMean,
    `guardrails[${index}].treatmentMean`,
  );
  const stdError = assertFiniteNumber(
    metric.stdError,
    `guardrails[${index}].stdError`,
  );
  if (stdError <= 0) {
    throw new Error(`guardrails[${index}].stdError must be greater than 0`);
  }
  const maxRegressionPct = assertFiniteNumber(
    metric.maxRegressionPct,
    `guardrails[${index}].maxRegressionPct`,
  );
  if (maxRegressionPct < 0) {
    throw new Error(
      `guardrails[${index}].maxRegressionPct must be greater than or equal to 0`,
    );
  }
  if (
    metric.direction !== "lower_is_worse" &&
    metric.direction !== "higher_is_worse"
  ) {
    throw new Error(
      `guardrails[${index}].direction must be "lower_is_worse" or "higher_is_worse"`,
    );
  }

  const delta = treatmentMean - baselineMean;
  const zScore = delta / stdError;
  const adverseDelta = metric.direction === "lower_is_worse" ? -delta : delta;
  const negativeMovement = adverseDelta > 0;

  let regressionPct = 0;
  if (Math.abs(baselineMean) > 0) {
    regressionPct = (adverseDelta / Math.abs(baselineMean)) * 100;
  } else if (adverseDelta !== 0) {
    regressionPct = adverseDelta > 0 ? 100 : -100;
  }

  const breached =
    regressionPct > maxRegressionPct && Math.abs(zScore) >= Z_SCORE_THRESHOLD;

  return {
    metricKey,
    baselineMean,
    treatmentMean,
    stdError,
    maxRegressionPct,
    direction: metric.direction,
    delta,
    regressionPct,
    zScore,
    negativeMovement,
    breached,
  };
}

export function evaluateGuardrailAutoRollback(
  input: GuardrailRollbackInput,
  signingSecret: string,
  degraded = false,
): GuardrailRollbackOutput {
  const secret = assertNonEmptyString(signingSecret, "signingSecret");
  const tenantId = assertNonEmptyString(input.tenantId, "tenantId");
  const experimentKey = assertNonEmptyString(
    input.experimentKey,
    "experimentKey",
  );
  const targetService = assertNonEmptyString(
    input.targetService,
    "targetService",
  );

  if (!Array.isArray(input.guardrails) || input.guardrails.length === 0) {
    throw new Error("guardrails must be a non-empty array");
  }

  const retryAttempt = input.retryAttempt ?? 0;
  assertFiniteNumber(retryAttempt, "retryAttempt");
  if (retryAttempt < MIN_RETRY_ATTEMPT || retryAttempt > MAX_RETRY_ATTEMPT) {
    throw new Error(
      `retryAttempt must be between ${MIN_RETRY_ATTEMPT} and ${MAX_RETRY_ATTEMPT}`,
    );
  }

  const baseBackoffMs = input.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  assertFiniteNumber(baseBackoffMs, "baseBackoffMs");
  if (baseBackoffMs <= 0) {
    throw new Error("baseBackoffMs must be greater than 0");
  }

  const recentTargetFailures = input.recentTargetFailures ?? 0;
  assertFiniteNumber(recentTargetFailures, "recentTargetFailures");
  if (recentTargetFailures < 0) {
    throw new Error("recentTargetFailures must be greater than or equal to 0");
  }

  const evaluations = input.guardrails.map((metric, idx) =>
    evaluateMetric(metric, idx),
  );
  const breachedMetrics = evaluations
    .filter((ev) => ev.breached)
    .map((ev) => ev.metricKey);

  const hasNegativeMovement = evaluations.some((ev) => ev.negativeMovement);
  const degradedFallback =
    degraded &&
    (hasNegativeMovement || recentTargetFailures >= DEGRADED_FAILURE_THRESHOLD);
  const circuitOpen = recentTargetFailures >= CIRCUIT_BREAKER_FAILURE_THRESHOLD;

  let action: GuardrailRollbackAction = "continue";
  if (breachedMetrics.length > 0 || degradedFallback) {
    action = "rollback";
  } else if (circuitOpen) {
    action = "hold";
  }

  const exponentialDelay = Math.min(
    baseBackoffMs * Math.pow(2, retryAttempt),
    MAX_BACKOFF_BASE_MS,
  );
  const jitterMs = computeDeterministicJitterMs(
    `${tenantId}:${experimentKey}:${targetService}:${retryAttempt}`,
  );
  const nextRetryDelayMs = exponentialDelay + jitterMs;

  const payload = {
    tenantId,
    experimentKey,
    targetService,
    action,
    breachedMetrics,
    evaluations,
    nextRetryDelayMs,
    circuitOpen,
    degradedFallback,
  };

  const auditChecksum = createHash("sha256")
    .update(JSON.stringify(payload), "utf8")
    .digest("hex");

  const decisionSignature = createHmac("sha256", secret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    ...payload,
    auditChecksum,
    decisionSignature,
  };
}
