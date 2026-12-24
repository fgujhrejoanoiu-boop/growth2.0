import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface EdgeCacheLatencyInput {
  readonly tenantId: string;
  readonly routeKey: string;
  readonly baselineP95Ms: number;
  readonly originP95Ms: number;
  readonly edgeCacheHitP95Ms: number;
  readonly totalRequests: number;
  readonly cacheHits: number;
  readonly coalescedRequests: number;
  readonly targetReductionPct?: number;
}

export interface EdgeCacheLatencyOutput {
  readonly routeKey: string;
  readonly effectiveHitRatePct: number;
  readonly coalescingRatioPct: number;
  readonly effectiveP95Ms: number;
  readonly latencyReductionPct: number;
  readonly slaMet: boolean;
  readonly cacheStrategy:
    | "edge_lru_singleflight"
    | "origin_passthrough_degraded";
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly perfSignature: string;
}

/**
 * R16-F21 Edge Caching, Streaming & Latency Optimization.
 * Models singleflight request coalescing + adaptive edge LRU cache hit rates,
 * verifies >= 40% P95 latency reduction SLA, and degrades safely to origin
 * passthrough when edge cache is unavailable.
 */
export function evaluateEdgeCacheLatency(
  input: EdgeCacheLatencyInput,
  signingSecret: string,
  degraded = false,
): EdgeCacheLatencyOutput {
  if (input.cacheHits + input.coalescedRequests > input.totalRequests) {
    throw new Growth2DomainError(
      400,
      "INVALID_CACHE_COUNTS",
      "cacheHits + coalescedRequests cannot exceed totalRequests",
    );
  }

  const targetReductionPct = input.targetReductionPct ?? 40;
  const effectiveHitRatePct = degraded
    ? 0
    : Number(((input.cacheHits / input.totalRequests) * 100).toFixed(2));
  const coalescingRatioPct = degraded
    ? 0
    : Number(
        ((input.coalescedRequests / input.totalRequests) * 100).toFixed(2),
      );

  const hitFraction = degraded ? 0 : input.cacheHits / input.totalRequests;
  const coalescedFraction = degraded
    ? 0
    : input.coalescedRequests / input.totalRequests;
  const missFraction = Math.max(0, 1 - hitFraction - coalescedFraction);

  // Coalesced requests share in-flight origin work with ~60% amortized wait
  const effectiveP95Ms = degraded
    ? Number(input.originP95Ms.toFixed(2))
    : Number(
        (
          hitFraction * input.edgeCacheHitP95Ms +
          coalescedFraction * input.originP95Ms * 0.6 +
          missFraction * input.originP95Ms
        ).toFixed(2),
      );

  const latencyReductionPct = Number(
    (
      ((input.baselineP95Ms - effectiveP95Ms) / input.baselineP95Ms) *
      100
    ).toFixed(2),
  );
  const slaMet = !degraded && latencyReductionPct >= targetReductionPct;
  const cacheStrategy = degraded
    ? "origin_passthrough_degraded"
    : "edge_lru_singleflight";

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    routeKey: input.routeKey,
    effectiveP95Ms,
    latencyReductionPct,
    slaMet,
    degraded,
  });
  const perfSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    routeKey: input.routeKey,
    effectiveHitRatePct,
    coalescingRatioPct,
    effectiveP95Ms,
    latencyReductionPct,
    slaMet,
    cacheStrategy,
    degradedFallback: degraded,
    auditChecksum,
    perfSignature,
  };
}
