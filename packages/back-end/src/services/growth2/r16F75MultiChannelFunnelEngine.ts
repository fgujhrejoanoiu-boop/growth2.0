import { createHash, createHmac } from "node:crypto";

export interface MultiChannelFunnelPair {
  readonly pairId: string;
  readonly utmCreativeVariant: string;
  readonly landingPageVariant: string;
  readonly clusterDays: number;
  readonly visits: number;
  readonly dealsClosed: number;
  readonly revenueUsd: number;
}

export interface MultiChannelFunnelInput {
  readonly tenantId: string;
  readonly campaignKey: string;
  readonly pairs: ReadonlyArray<MultiChannelFunnelPair>;
}

export type MultiChannelAttributionMode =
  | "cluster_day_first_party_utm_join"
  | "last_touch_summary_fallback";

export interface EvaluatedFunnelPair extends MultiChannelFunnelPair {
  readonly conversionRate: number;
  readonly revenuePerVisit: number;
}

export interface MultiChannelFunnelOutput {
  readonly campaignKey: string;
  readonly winningPairId: string;
  readonly winningCreative: string;
  readonly winningLandingPage: string;
  readonly endToEndLiftPct: number;
  readonly clusterDayAdjusted: boolean;
  readonly attributionMode: MultiChannelAttributionMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly hubSignature: string;
}

export function evaluateMultiChannelFunnel(
  input: MultiChannelFunnelInput,
  signingSecret: string,
  degraded = false,
): MultiChannelFunnelOutput {
  if (
    !input.campaignKey ||
    input.campaignKey.trim().length === 0 ||
    !Array.isArray(input.pairs) ||
    input.pairs.length === 0
  ) {
    throw new Error("Invalid multi-channel funnel inputs");
  }

  const evaluatedPairs: EvaluatedFunnelPair[] = input.pairs.map((pair) => {
    if (
      !Number.isFinite(pair.visits) ||
      pair.visits <= 0 ||
      !Number.isFinite(pair.clusterDays) ||
      pair.clusterDays < 1
    ) {
      throw new Error("Invalid multi-channel funnel inputs");
    }

    const conversionRate = Number((pair.dealsClosed / pair.visits).toFixed(6));
    const revenuePerVisit = Number((pair.revenueUsd / pair.visits).toFixed(4));

    return {
      ...pair,
      conversionRate,
      revenuePerVisit,
    };
  });

  const baseline = evaluatedPairs[0];
  let best = baseline;

  for (let i = 1; i < evaluatedPairs.length; i += 1) {
    const candidate = evaluatedPairs[i];
    if (
      candidate.revenuePerVisit > best.revenuePerVisit ||
      (candidate.revenuePerVisit === best.revenuePerVisit &&
        candidate.conversionRate > best.conversionRate)
    ) {
      best = candidate;
    }
  }

  const endToEndLiftPct =
    baseline.revenuePerVisit > 0
      ? Number(
          (
            ((best.revenuePerVisit - baseline.revenuePerVisit) /
              baseline.revenuePerVisit) *
            100
          ).toFixed(2),
        )
      : 0;

  const degradedFallback = Boolean(degraded);
  const clusterDayAdjusted = !degradedFallback;
  const attributionMode: MultiChannelAttributionMode = degradedFallback
    ? "last_touch_summary_fallback"
    : "cluster_day_first_party_utm_join";

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    campaignKey: input.campaignKey,
    winningPairId: best.pairId,
    winningCreative: best.utmCreativeVariant,
    winningLandingPage: best.landingPageVariant,
    endToEndLiftPct,
    clusterDayAdjusted,
    attributionMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");
  const hubSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    campaignKey: input.campaignKey,
    winningPairId: best.pairId,
    winningCreative: best.utmCreativeVariant,
    winningLandingPage: best.landingPageVariant,
    endToEndLiftPct,
    clusterDayAdjusted,
    attributionMode,
    degradedFallback,
    auditChecksum,
    hubSignature,
  };
}
