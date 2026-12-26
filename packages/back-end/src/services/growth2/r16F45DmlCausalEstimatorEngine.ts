import { createHash, createHmac } from "node:crypto";

export interface DmlResidualPair {
  readonly treatmentResidual: number;
  readonly outcomeResidual: number;
}

export interface DmlCausalInput {
  readonly tenantId: string;
  readonly experimentKey: string;
  readonly folds: number;
  readonly residuals: ReadonlyArray<DmlResidualPair>;
}

export type DmlEstimatorMode =
  | "neyman_orthogonal_dml"
  | "naive_unadjusted_fallback";

export interface DmlCausalOutput {
  readonly tenantId: string;
  readonly experimentKey: string;
  readonly folds: number;
  readonly sampleSize: number;
  readonly theta: number;
  readonly standardError: number;
  readonly ci95Lower: number;
  readonly ci95Upper: number;
  readonly sensitivityBound: number;
  readonly estimatorMode: DmlEstimatorMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly causalSignature: string;
}

const MIN_FOLDS = 2;
const MAX_FOLDS = 20;
const MIN_SAMPLE_SIZE = 4;
const MIN_DENOMINATOR = 1e-12;
const Z_SCORE_95 = 1.96;

export function estimateDmlCausalEffect(
  input: DmlCausalInput,
  signingSecret: string,
  degraded?: boolean,
): DmlCausalOutput {
  if (!input.tenantId || input.tenantId.trim().length === 0) {
    throw new Error("Invalid tenantId: must be a non-empty string.");
  }
  if (!input.experimentKey || input.experimentKey.trim().length === 0) {
    throw new Error("Invalid experimentKey: must be a non-empty string.");
  }
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string.");
  }
  if (
    !Number.isInteger(input.folds) ||
    input.folds < MIN_FOLDS ||
    input.folds > MAX_FOLDS
  ) {
    throw new Error(
      `Invalid folds: expected integer between ${MIN_FOLDS} and ${MAX_FOLDS}.`,
    );
  }
  if (input.residuals.length < MIN_SAMPLE_SIZE) {
    throw new Error(
      `Invalid sample size: expected at least ${MIN_SAMPLE_SIZE} residual pairs.`,
    );
  }

  let denom = 0;
  let numer = 0;

  for (const pair of input.residuals) {
    const t = pair.treatmentResidual;
    const y = pair.outcomeResidual;
    if (!Number.isFinite(t) || !Number.isFinite(y)) {
      throw new Error(
        "Invalid residual value: treatmentResidual and outcomeResidual must be finite numbers.",
      );
    }
    denom += t * t;
    numer += t * y;
  }

  if (denom <= MIN_DENOMINATOR) {
    throw new Error(
      "Invalid residual variance: treatment residual sum of squares must exceed 1e-12.",
    );
  }

  const theta = numer / denom;

  let meat = 0;
  for (const pair of input.residuals) {
    const t = pair.treatmentResidual;
    const e = pair.outcomeResidual - theta * t;
    const score = t * e;
    meat += score * score;
  }

  const varTheta = meat / (denom * denom);
  const standardError = Math.sqrt(varTheta);
  const ci95Lower = theta - Z_SCORE_95 * standardError;
  const ci95Upper = theta + Z_SCORE_95 * standardError;
  const sensitivityBound = Number(
    (Math.abs(theta) / (1 + standardError)).toFixed(6),
  );

  const degradedFallback = degraded === true;
  const estimatorMode: DmlEstimatorMode = degradedFallback
    ? "naive_unadjusted_fallback"
    : "neyman_orthogonal_dml";
  const sampleSize = input.residuals.length;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    experimentKey: input.experimentKey,
    folds: input.folds,
    sampleSize,
    theta,
    standardError,
    ci95Lower,
    ci95Upper,
    sensitivityBound,
    estimatorMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const causalSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    tenantId: input.tenantId,
    experimentKey: input.experimentKey,
    folds: input.folds,
    sampleSize,
    theta,
    standardError,
    ci95Lower,
    ci95Upper,
    sensitivityBound,
    estimatorMode,
    degradedFallback,
    auditChecksum,
    causalSignature,
  };
}
