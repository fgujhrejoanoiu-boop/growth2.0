import { createHash, createHmac } from "node:crypto";

export type IvCaceEstimatorMode = "wald_2sls_cace" | "itt_fallback";

export interface IvCaceInput {
  tenantId: string;
  experimentKey: string;
  ittLift: number;
  ittStandardError: number;
  complianceRate: number;
  firstStageFStat: number;
}

export interface IvCaceOutput {
  tenantId: string;
  experimentKey: string;
  ittLift: number;
  ittStandardError: number;
  complianceRate: number;
  firstStageFStat: number;
  caceLift: number;
  caceStandardError: number;
  ci95Lower: number;
  ci95Upper: number;
  estimatorMode: IvCaceEstimatorMode;
  degradedFallback: boolean;
  strongInstrumentVerified: boolean;
  auditChecksum: string;
  caceSignature: string;
}

const WEAK_IV_F_STAT_THRESHOLD = 10;
const Z_SCORE_95 = 1.96;

function round6(value: number): number {
  return Number(value.toFixed(6));
}

function assertValidInput(input: IvCaceInput, signingSecret: string): void {
  if (typeof signingSecret !== "string" || signingSecret.trim().length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string");
  }
  if (
    typeof input.tenantId !== "string" ||
    input.tenantId.trim().length === 0
  ) {
    throw new Error("Invalid tenantId: must be a non-empty string");
  }
  if (
    typeof input.experimentKey !== "string" ||
    input.experimentKey.trim().length === 0
  ) {
    throw new Error("Invalid experimentKey: must be a non-empty string");
  }
  if (!Number.isFinite(input.ittLift)) {
    throw new Error("Invalid ittLift: must be a finite number");
  }
  if (!Number.isFinite(input.ittStandardError) || input.ittStandardError <= 0) {
    throw new Error("Invalid ittStandardError: must be a finite number > 0");
  }
  if (
    !Number.isFinite(input.complianceRate) ||
    input.complianceRate <= 0 ||
    input.complianceRate > 1
  ) {
    throw new Error(
      "Invalid complianceRate: must be a finite number in (0, 1]",
    );
  }
  if (!Number.isFinite(input.firstStageFStat) || input.firstStageFStat < 0) {
    throw new Error("Invalid firstStageFStat: must be a finite number >= 0");
  }
}

export function computeIvCaceEstimate(
  input: IvCaceInput,
  signingSecret: string,
  degraded = false,
): IvCaceOutput {
  assertValidInput(input, signingSecret);

  if (!degraded && input.firstStageFStat <= WEAK_IV_F_STAT_THRESHOLD) {
    throw new Error("Invalid weak instrument: firstStageFStat must exceed 10");
  }

  const caceLift = degraded
    ? round6(input.ittLift)
    : round6(input.ittLift / input.complianceRate);
  const caceStandardError = degraded
    ? round6(input.ittStandardError)
    : round6(input.ittStandardError / input.complianceRate);

  const estimatorMode: IvCaceEstimatorMode = degraded
    ? "itt_fallback"
    : "wald_2sls_cace";
  const degradedFallback = degraded;
  const strongInstrumentVerified =
    input.firstStageFStat > WEAK_IV_F_STAT_THRESHOLD;

  const ci95Lower = round6(caceLift - Z_SCORE_95 * caceStandardError);
  const ci95Upper = round6(caceLift + Z_SCORE_95 * caceStandardError);

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    experimentKey: input.experimentKey,
    ittLift: input.ittLift,
    ittStandardError: input.ittStandardError,
    complianceRate: input.complianceRate,
    firstStageFStat: input.firstStageFStat,
    caceLift,
    caceStandardError,
    ci95Lower,
    ci95Upper,
    estimatorMode,
    degradedFallback,
    strongInstrumentVerified,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");

  const caceSignature = createHmac("sha256", signingSecret)
    .update(canonicalPayload, "utf8")
    .digest("hex");

  return {
    tenantId: input.tenantId,
    experimentKey: input.experimentKey,
    ittLift: input.ittLift,
    ittStandardError: input.ittStandardError,
    complianceRate: input.complianceRate,
    firstStageFStat: input.firstStageFStat,
    caceLift,
    caceStandardError,
    ci95Lower,
    ci95Upper,
    estimatorMode,
    degradedFallback,
    strongInstrumentVerified,
    auditChecksum,
    caceSignature,
  };
}
