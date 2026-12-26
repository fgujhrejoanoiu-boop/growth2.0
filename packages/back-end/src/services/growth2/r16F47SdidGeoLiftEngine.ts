import { createHash, createHmac } from "node:crypto";

export const MIN_PRE_PERIOD_LENGTH = 8;
export const PRE_PERIOD_RMSE_SLA_PCT = 2;

export type SdidEstimatorMode =
  | "synthetic_diff_in_diff"
  | "naive_pre_post_fallback";

export interface SdidGeoLiftInput {
  readonly tenantId: string;
  readonly treatedRegion: string;
  readonly prePeriodTreated: ReadonlyArray<number>;
  readonly prePeriodSynthetic: ReadonlyArray<number>;
  readonly postPeriodTreated: ReadonlyArray<number>;
  readonly postPeriodSynthetic: ReadonlyArray<number>;
}

export interface SdidGeoLiftOutput {
  readonly tenantId: string;
  readonly treatedRegion: string;
  readonly estimatorMode: SdidEstimatorMode;
  readonly degradedFallback: boolean;
  readonly prePeriodWeeks: number;
  readonly postPeriodWeeks: number;
  readonly meanTreatedPre: number;
  readonly meanSynthPre: number;
  readonly meanTreatedPost: number;
  readonly meanSynthPost: number;
  readonly prePeriodRmsePct: number;
  readonly prePeriodFitSlaMet: boolean;
  readonly attLift: number;
  readonly auditChecksum: string;
  readonly geoLiftSignature: string;
}

function assertFiniteSeries(
  values: ReadonlyArray<number>,
  label: string,
): void {
  for (let i = 0; i < values.length; i += 1) {
    if (!Number.isFinite(values[i])) {
      throw new Error(`Invalid numeric value in ${label} at index ${i}`);
    }
  }
}

function mean(values: ReadonlyArray<number>): number {
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return sum / values.length;
}

function computeRmse(
  treated: ReadonlyArray<number>,
  synthetic: ReadonlyArray<number>,
): number {
  let squaredErrorSum = 0;
  for (let i = 0; i < treated.length; i += 1) {
    const diff = treated[i] - synthetic[i];
    squaredErrorSum += diff * diff;
  }
  return Math.sqrt(squaredErrorSum / treated.length);
}

export function computeSdidGeoLift(
  input: SdidGeoLiftInput,
  signingSecret: string,
  degraded = false,
): SdidGeoLiftOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("Signing secret must be a non-empty string");
  }

  if (!input.tenantId || input.tenantId.trim().length === 0) {
    throw new Error("tenantId must be a non-empty string");
  }

  if (!input.treatedRegion || input.treatedRegion.trim().length === 0) {
    throw new Error("treatedRegion must be a non-empty string");
  }

  if (input.prePeriodTreated.length < MIN_PRE_PERIOD_LENGTH) {
    throw new Error(
      `Invalid pre-period history: expected at least ${MIN_PRE_PERIOD_LENGTH} periods, received ${input.prePeriodTreated.length}`,
    );
  }

  if (input.prePeriodSynthetic.length !== input.prePeriodTreated.length) {
    throw new Error(
      `Pre-period series length mismatch: treated=${input.prePeriodTreated.length}, synthetic=${input.prePeriodSynthetic.length}`,
    );
  }

  if (input.postPeriodTreated.length === 0) {
    throw new Error("Post-period treated series must be non-empty");
  }

  if (input.postPeriodSynthetic.length !== input.postPeriodTreated.length) {
    throw new Error(
      `Post-period series length mismatch: treated=${input.postPeriodTreated.length}, synthetic=${input.postPeriodSynthetic.length}`,
    );
  }

  assertFiniteSeries(input.prePeriodTreated, "prePeriodTreated");
  assertFiniteSeries(input.prePeriodSynthetic, "prePeriodSynthetic");
  assertFiniteSeries(input.postPeriodTreated, "postPeriodTreated");
  assertFiniteSeries(input.postPeriodSynthetic, "postPeriodSynthetic");

  const meanTreatedPre = mean(input.prePeriodTreated);
  const meanSynthPre = mean(input.prePeriodSynthetic);
  const meanTreatedPost = mean(input.postPeriodTreated);
  const meanSynthPost = mean(input.postPeriodSynthetic);

  const rmse = computeRmse(input.prePeriodTreated, input.prePeriodSynthetic);
  const prePeriodRmsePct =
    meanTreatedPre > 0 ? Number(((rmse / meanTreatedPre) * 100).toFixed(4)) : 0;
  const prePeriodFitSlaMet = prePeriodRmsePct < PRE_PERIOD_RMSE_SLA_PCT;

  const degradedFallback = degraded === true;
  const estimatorMode: SdidEstimatorMode = degradedFallback
    ? "naive_pre_post_fallback"
    : "synthetic_diff_in_diff";
  const attLift = degradedFallback
    ? Number((meanTreatedPost - meanTreatedPre).toFixed(6))
    : Number(
        (
          meanTreatedPost -
          meanTreatedPre -
          (meanSynthPost - meanSynthPre)
        ).toFixed(6),
      );

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    treatedRegion: input.treatedRegion,
    estimatorMode,
    degradedFallback,
    prePeriodWeeks: input.prePeriodTreated.length,
    postPeriodWeeks: input.postPeriodTreated.length,
    meanTreatedPre: Number(meanTreatedPre.toFixed(6)),
    meanSynthPre: Number(meanSynthPre.toFixed(6)),
    meanTreatedPost: Number(meanTreatedPost.toFixed(6)),
    meanSynthPost: Number(meanSynthPost.toFixed(6)),
    prePeriodRmsePct,
    prePeriodFitSlaMet,
    attLift,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");
  const geoLiftSignature = createHmac("sha256", signingSecret)
    .update(canonicalPayload)
    .digest("hex");

  return {
    tenantId: input.tenantId,
    treatedRegion: input.treatedRegion,
    estimatorMode,
    degradedFallback,
    prePeriodWeeks: input.prePeriodTreated.length,
    postPeriodWeeks: input.postPeriodTreated.length,
    meanTreatedPre,
    meanSynthPre,
    meanTreatedPost,
    meanSynthPost,
    prePeriodRmsePct,
    prePeriodFitSlaMet,
    attLift,
    auditChecksum,
    geoLiftSignature,
  };
}
