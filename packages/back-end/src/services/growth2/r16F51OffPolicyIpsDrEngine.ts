import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface OffPolicyIpsDrInput {
  readonly tenantId: string;
  readonly policyKey: string;
  readonly propensityClip: number;
  readonly samples: ReadonlyArray<{
    readonly loggedPropensity: number;
    readonly targetPropensity: number;
    readonly reward: number;
    readonly predictedReward: number;
  }>;
}

export interface OffPolicyIpsDrOutput {
  readonly policyKey: string;
  readonly sampleCount: number;
  readonly snipsEstimate: number;
  readonly doublyRobustEstimate: number;
  readonly effectiveSampleSize: number;
  readonly estimatorMode: "snips_doubly_robust" | "direct_method_fallback";
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly simulatorSignature: string;
}

/**
 * R16-F51 Off-Policy Counterfactual Evaluation (IPS/DR) Simulator.
 * Evaluates candidate bandit policies offline using clipped Self-Normalized IPS (SNIPS)
 * and Doubly Robust (DR) estimators with effective sample size diagnostics.
 */
export function simulateOffPolicyEvaluation(
  input: OffPolicyIpsDrInput,
  signingSecret: string,
  degraded = false,
): OffPolicyIpsDrOutput {
  if (input.samples.length < 2) {
    throw new Growth2DomainError(
      400,
      "INSUFFICIENT_SAMPLES",
      "At least 2 logged propensity samples are required",
    );
  }
  if (
    !Number.isFinite(input.propensityClip) ||
    input.propensityClip <= 0 ||
    input.propensityClip > 0.5
  ) {
    throw new Growth2DomainError(
      400,
      "INVALID_PROPENSITY_CLIP",
      "propensityClip must be in (0, 0.5]",
    );
  }

  let sumW = 0;
  let sumW2 = 0;
  let sumWR = 0;
  let sumDr = 0;
  let sumDm = 0;

  for (const s of input.samples) {
    if (
      ![
        s.loggedPropensity,
        s.targetPropensity,
        s.reward,
        s.predictedReward,
      ].every(Number.isFinite) ||
      s.loggedPropensity <= 0 ||
      s.loggedPropensity > 1 ||
      s.targetPropensity < 0 ||
      s.targetPropensity > 1
    ) {
      throw new Growth2DomainError(
        400,
        "INVALID_SAMPLE",
        "Each decision needs valid probabilities and finite rewards.",
      );
    }
    const clippedLogged = Math.max(s.loggedPropensity, input.propensityClip);
    const w = s.targetPropensity / clippedLogged;
    sumW += w;
    sumW2 += w * w;
    sumWR += w * s.reward;
    sumDr += s.predictedReward + w * (s.reward - s.predictedReward);
    sumDm += s.predictedReward;
  }

  if (!degraded && !sumW) {
    throw new Growth2DomainError(
      400,
      "NO_OVERLAP",
      "The logging policy does not support this target.",
    );
  }
  if (![sumW, sumW2, sumWR, sumDr, sumDm].every(Number.isFinite)) {
    throw new Growth2DomainError(
      400,
      "INVALID_SAMPLE",
      "Numerical overflow in policy evaluation.",
    );
  }
  const n = input.samples.length;
  const dmEstimate = Number((sumDm / n).toFixed(6));
  const snipsEstimate = degraded
    ? dmEstimate
    : sumW > 0
      ? Number((sumWR / sumW).toFixed(6))
      : 0;
  const doublyRobustEstimate = degraded
    ? dmEstimate
    : Number((sumDr / n).toFixed(6));
  const effectiveSampleSize =
    sumW2 > 0 ? Number(((sumW * sumW) / sumW2).toFixed(4)) : 0;
  const estimatorMode = degraded
    ? "direct_method_fallback"
    : "snips_doubly_robust";

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    policyKey: input.policyKey,
    snipsEstimate,
    doublyRobustEstimate,
    effectiveSampleSize,
    estimatorMode,
  });
  const simulatorSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    policyKey: input.policyKey,
    sampleCount: n,
    snipsEstimate,
    doublyRobustEstimate,
    effectiveSampleSize,
    estimatorMode,
    degradedFallback: degraded,
    auditChecksum,
    simulatorSignature,
  };
}
