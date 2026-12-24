import { createHash, createHmac } from "node:crypto";

export type CanaryRampDecision =
  | "ADVANCE"
  | "HOLD_MIN_SAMPLE"
  | "HOLD_SAFE_FALLBACK"
  | "AUTO_HALT";

export interface CanaryRampGovernorInput {
  tenantId: string;
  rolloutKey: string;
  currentPct: number;
  rampSchedulePct: ReadonlyArray<number>;
  sampleSize: number;
  minSampleSize: number;
  baseline5xxPct: number;
  observed5xxPct: number;
  max5xxDeltaPct: number;
}

export interface CanaryRampGovernorOutput {
  rolloutKey: string;
  decision: CanaryRampDecision;
  currentPct: number;
  nextPct: number;
  delta5xxPct: number;
  reason: string;
  degradedFallback: boolean;
  auditChecksum: string;
  governorSignature: string;
}

function isFiniteNumber(value: number): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

function validateInput(
  input: CanaryRampGovernorInput,
  signingSecret: string,
): void {
  if (typeof signingSecret !== "string" || signingSecret.length === 0) {
    throw new Error(
      "Invalid canary ramp governor inputs: signingSecret must be a non-empty string",
    );
  }
  if (
    typeof input.tenantId !== "string" ||
    input.tenantId.trim().length === 0
  ) {
    throw new Error(
      "Invalid canary ramp governor inputs: tenantId must be a non-empty string",
    );
  }
  if (
    typeof input.rolloutKey !== "string" ||
    input.rolloutKey.trim().length === 0
  ) {
    throw new Error(
      "Invalid canary ramp governor inputs: rolloutKey must be a non-empty string",
    );
  }
  if (
    !isFiniteNumber(input.currentPct) ||
    input.currentPct < 0 ||
    input.currentPct > 100
  ) {
    throw new Error(
      "Invalid canary ramp governor inputs: currentPct must be within [0, 100]",
    );
  }
  if (
    !Array.isArray(input.rampSchedulePct) ||
    input.rampSchedulePct.length === 0
  ) {
    throw new Error(
      "Invalid canary ramp governor inputs: rampSchedulePct must be a non-empty array",
    );
  }
  for (let i = 0; i < input.rampSchedulePct.length; i += 1) {
    const step = input.rampSchedulePct[i];
    if (!isFiniteNumber(step) || step < 1 || step > 100) {
      throw new Error(
        "Invalid canary ramp governor inputs: rampSchedulePct entries must be within [1, 100]",
      );
    }
    if (i > 0 && step < input.rampSchedulePct[i - 1]) {
      throw new Error(
        "Invalid canary ramp governor inputs: rampSchedulePct must be sorted ascending",
      );
    }
  }
  if (!isFiniteNumber(input.sampleSize) || input.sampleSize < 0) {
    throw new Error(
      "Invalid canary ramp governor inputs: sampleSize must be >= 0",
    );
  }
  if (!isFiniteNumber(input.minSampleSize) || input.minSampleSize <= 0) {
    throw new Error(
      "Invalid canary ramp governor inputs: minSampleSize must be > 0",
    );
  }
  if (!isFiniteNumber(input.baseline5xxPct) || input.baseline5xxPct < 0) {
    throw new Error(
      "Invalid canary ramp governor inputs: baseline5xxPct must be >= 0",
    );
  }
  if (!isFiniteNumber(input.observed5xxPct) || input.observed5xxPct < 0) {
    throw new Error(
      "Invalid canary ramp governor inputs: observed5xxPct must be >= 0",
    );
  }
  if (!isFiniteNumber(input.max5xxDeltaPct) || input.max5xxDeltaPct <= 0) {
    throw new Error(
      "Invalid canary ramp governor inputs: max5xxDeltaPct must be > 0",
    );
  }
}

export function evaluateCanaryRampGovernor(
  input: CanaryRampGovernorInput,
  signingSecret: string,
  degraded?: boolean,
): CanaryRampGovernorOutput {
  validateInput(input, signingSecret);

  const delta5xxPct = Number(
    (input.observed5xxPct - input.baseline5xxPct).toFixed(4),
  );
  const degradedFallback = Boolean(degraded);

  let decision: CanaryRampDecision;
  let nextPct: number;
  let reason: string;

  if (delta5xxPct >= input.max5xxDeltaPct) {
    decision = "AUTO_HALT";
    nextPct = 0;
    reason = "5xx blast-radius threshold breached";
  } else if (degraded === true) {
    decision = "HOLD_SAFE_FALLBACK";
    nextPct = input.currentPct;
    reason = "Degraded mode ramp freeze";
  } else if (input.sampleSize < input.minSampleSize) {
    decision = "HOLD_MIN_SAMPLE";
    nextPct = input.currentPct;
    reason = "Minimum sample gate not yet met";
  } else {
    const nextStep = input.rampSchedulePct.find(
      (step) => step > input.currentPct,
    );
    decision = "ADVANCE";
    nextPct = nextStep !== undefined ? nextStep : input.currentPct;
    reason = "Healthy canary advancing to next ramp step";
  }

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    rolloutKey: input.rolloutKey,
    decision,
    currentPct: input.currentPct,
    nextPct,
    delta5xxPct,
    sampleSize: input.sampleSize,
    minSampleSize: input.minSampleSize,
    baseline5xxPct: input.baseline5xxPct,
    observed5xxPct: input.observed5xxPct,
    max5xxDeltaPct: input.max5xxDeltaPct,
    degradedFallback,
    reason,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const governorSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    rolloutKey: input.rolloutKey,
    decision,
    currentPct: input.currentPct,
    nextPct,
    delta5xxPct,
    reason,
    degradedFallback,
    auditChecksum,
    governorSignature,
  };
}
