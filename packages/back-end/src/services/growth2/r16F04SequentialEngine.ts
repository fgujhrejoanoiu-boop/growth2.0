import { createHash } from "node:crypto";

export type SequentialDecision = "reject_null" | "continue";

export interface SequentialTestInput {
  controlN: number;
  treatmentN: number;
  controlMean: number;
  treatmentMean: number;
  controlVariance: number;
  treatmentVariance: number;
  alpha: number;
  tauSq: number;
}

export interface SequentialTestResult {
  decision: SequentialDecision;
  effectEstimate: number;
  combinedVariance: number;
  lambda: number;
  alwaysValidPValue: number;
  ciRadius: number;
  ciLower: number;
  ciUpper: number;
  fallbackApplied: boolean;
  auditChecksum: string;
}

const MIN_LAMBDA_FLOOR = 1e-12;

function assertFiniteNumber(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(
      `Invalid ${name}: expected a finite number, received ${value}`,
    );
  }
}

function validateInput(input: SequentialTestInput): void {
  assertFiniteNumber(input.controlN, "controlN");
  assertFiniteNumber(input.treatmentN, "treatmentN");
  assertFiniteNumber(input.controlMean, "controlMean");
  assertFiniteNumber(input.treatmentMean, "treatmentMean");
  assertFiniteNumber(input.controlVariance, "controlVariance");
  assertFiniteNumber(input.treatmentVariance, "treatmentVariance");
  assertFiniteNumber(input.alpha, "alpha");
  assertFiniteNumber(input.tauSq, "tauSq");

  if (input.controlN <= 0) {
    throw new Error(
      `Invalid controlN: must be > 0, received ${input.controlN}`,
    );
  }
  if (input.treatmentN <= 0) {
    throw new Error(
      `Invalid treatmentN: must be > 0, received ${input.treatmentN}`,
    );
  }
  if (input.controlVariance <= 0) {
    throw new Error(
      `Invalid controlVariance: must be > 0, received ${input.controlVariance}`,
    );
  }
  if (input.treatmentVariance <= 0) {
    throw new Error(
      `Invalid treatmentVariance: must be > 0, received ${input.treatmentVariance}`,
    );
  }
  if (input.alpha <= 0 || input.alpha >= 1) {
    throw new Error(
      `Invalid alpha: must satisfy 0 < alpha < 1, received ${input.alpha}`,
    );
  }
  if (input.tauSq <= 0) {
    throw new Error(`Invalid tauSq: must be > 0, received ${input.tauSq}`);
  }
}

function computeAuditChecksum(params: {
  input: SequentialTestInput;
  degradedMode: boolean;
  decision: SequentialDecision;
  effectEstimate: number;
  combinedVariance: number;
  lambda: number;
  alwaysValidPValue: number;
  ciRadius: number;
  ciLower: number;
  ciUpper: number;
  fallbackApplied: boolean;
}): string {
  const canonicalPayload = JSON.stringify({
    controlN: params.input.controlN,
    treatmentN: params.input.treatmentN,
    controlMean: params.input.controlMean,
    treatmentMean: params.input.treatmentMean,
    controlVariance: params.input.controlVariance,
    treatmentVariance: params.input.treatmentVariance,
    alpha: params.input.alpha,
    tauSq: params.input.tauSq,
    degradedMode: params.degradedMode,
    decision: params.decision,
    effectEstimate: params.effectEstimate,
    combinedVariance: params.combinedVariance,
    lambda: params.lambda,
    alwaysValidPValue: params.alwaysValidPValue,
    ciRadius: params.ciRadius,
    ciLower: params.ciLower,
    ciUpper: params.ciUpper,
    fallbackApplied: params.fallbackApplied,
  });

  return createHash("sha256").update(canonicalPayload, "utf8").digest("hex");
}

/**
 * Evaluates an always-valid sequential hypothesis test using the exact
 * mixture Sequential Probability Ratio Test (mSPRT) e-value / Bayes factor.
 *
 * When `degradedMode` is true ([SES-2]), deterministically falls back to
 * the conservative `"continue"` decision with `fallbackApplied: true`.
 */
export function evaluateAlwaysValidSequentialTest(
  input: SequentialTestInput,
  degradedMode = false,
): SequentialTestResult {
  validateInput(input);

  const diff = input.treatmentMean - input.controlMean;
  const v =
    input.controlVariance / input.controlN +
    input.treatmentVariance / input.treatmentN;
  const vPlusTauSq = v + input.tauSq;

  const lambda =
    Math.sqrt(v / vPlusTauSq) *
    Math.exp((input.tauSq * diff * diff) / (2 * v * vPlusTauSq));

  const alwaysValidPValue = Math.min(1, 1 / Math.max(lambda, MIN_LAMBDA_FLOOR));

  const ciRadius = Math.sqrt(
    v *
      (vPlusTauSq / input.tauSq) *
      Math.log(vPlusTauSq / (v * input.alpha * input.alpha)),
  );
  const ciLower = diff - ciRadius;
  const ciUpper = diff + ciRadius;

  const computedDecision: SequentialDecision =
    alwaysValidPValue <= input.alpha ? "reject_null" : "continue";

  const decision: SequentialDecision = degradedMode
    ? "continue"
    : computedDecision;
  const fallbackApplied = degradedMode;

  const auditChecksum = computeAuditChecksum({
    input,
    degradedMode,
    decision,
    effectEstimate: diff,
    combinedVariance: v,
    lambda,
    alwaysValidPValue,
    ciRadius,
    ciLower,
    ciUpper,
    fallbackApplied,
  });

  return {
    decision,
    effectEstimate: diff,
    combinedVariance: v,
    lambda,
    alwaysValidPValue,
    ciRadius,
    ciLower,
    ciUpper,
    fallbackApplied,
    auditChecksum,
  };
}
