import { createHash, createHmac } from "node:crypto";

export type HierarchicalBayesPriorMode =
  | "org_surface_empirical_bayes"
  | "conservative_zero_prior_fallback";

export interface HierarchicalBayesInput {
  tenantId: string;
  surfaceKey: string;
  priorMean: number;
  priorVariance: number;
  observedLift: number;
  observedVariance: number;
}

export interface HierarchicalBayesOutput {
  surfaceKey: string;
  posteriorMean: number;
  posteriorVariance: number;
  shrinkageWeight: number;
  winnerCurseReductionPct: number;
  priorMode: HierarchicalBayesPriorMode;
  degradedFallback: boolean;
  auditChecksum: string;
  priorSignature: string;
}

export function computeHierarchicalBayesShrinkage(
  input: HierarchicalBayesInput,
  signingSecret: string,
  degraded?: boolean,
): HierarchicalBayesOutput {
  const surfaceKey = input.surfaceKey.trim();

  if (
    surfaceKey.length === 0 ||
    !Number.isFinite(input.priorVariance) ||
    input.priorVariance <= 0 ||
    !Number.isFinite(input.observedVariance) ||
    input.observedVariance <= 0 ||
    !Number.isFinite(input.priorMean) ||
    !Number.isFinite(input.observedLift)
  ) {
    throw new Error(
      "Invalid hierarchical Bayes inputs: surfaceKey must be non-empty and priorVariance/observedVariance must be positive finite numbers.",
    );
  }

  const degradedFallback = Boolean(degraded);
  const effectivePriorMean = degradedFallback ? 0 : input.priorMean;
  const priorMode: HierarchicalBayesPriorMode = degradedFallback
    ? "conservative_zero_prior_fallback"
    : "org_surface_empirical_bayes";

  const precisionPrior = 1 / input.priorVariance;
  const precisionObs = 1 / input.observedVariance;
  const totalPrecision = precisionPrior + precisionObs;

  const posteriorVariance = Number((1 / totalPrecision).toFixed(6));
  const posteriorMean = Number(
    (
      (precisionPrior * effectivePriorMean +
        precisionObs * input.observedLift) /
      totalPrecision
    ).toFixed(6),
  );
  const shrinkageWeight = Number((precisionPrior / totalPrecision).toFixed(4));
  const winnerCurseReductionPct = Number((shrinkageWeight * 100).toFixed(2));

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    surfaceKey,
    priorMean: effectivePriorMean,
    priorVariance: input.priorVariance,
    observedLift: input.observedLift,
    observedVariance: input.observedVariance,
    posteriorMean,
    posteriorVariance,
    shrinkageWeight,
    winnerCurseReductionPct,
    priorMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const priorSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    surfaceKey,
    posteriorMean,
    posteriorVariance,
    shrinkageWeight,
    winnerCurseReductionPct,
    priorMode,
    degradedFallback,
    auditChecksum,
    priorSignature,
  };
}
