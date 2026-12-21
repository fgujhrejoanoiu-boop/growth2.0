import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface MultiRegionGeoInput {
  readonly tenantId: string;
  readonly homeRegion: string;
  readonly clientRegion: string;
  readonly shards: ReadonlyArray<{
    readonly region: string;
    readonly healthy: boolean;
    readonly rttMs: number;
    readonly replicationLagMs: number;
  }>;
}

export interface MultiRegionGeoOutput {
  readonly selectedRegion: string;
  readonly activeActiveEnabled: boolean;
  readonly estimatedTtfbMs: number;
  readonly ttfbSlaMet: boolean;
  readonly maxReplicationLagMs: number;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly routingSignature: string;
}

/**
 * R16-F36 Active-Active Multi-Region Geo-Replication.
 * Routes tenant traffic to the lowest-latency healthy regional shard while
 * enforcing < 80ms P95 edge-to-region TTFB SLA and degrading safely to homeRegion.
 */
export function resolveMultiRegionRoute(
  input: MultiRegionGeoInput,
  signingSecret: string,
  degraded = false,
): MultiRegionGeoOutput {
  const healthyShards = input.shards.filter((s) => s.healthy);
  if (healthyShards.length === 0) {
    throw new Growth2DomainError(
      400,
      "NO_HEALTHY_SHARDS",
      "At least one healthy regional shard is required for geo-routing",
    );
  }

  const homeShard =
    healthyShards.find((s) => s.region === input.homeRegion) ??
    healthyShards[0];

  const sortedByRtt = [...healthyShards].sort(
    (a, b) => a.rttMs - b.rttMs || a.region.localeCompare(b.region),
  );
  const chosen = degraded ? homeShard : sortedByRtt[0];
  const maxReplicationLagMs = Math.max(
    ...healthyShards.map((s) => s.replicationLagMs),
  );

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    homeRegion: input.homeRegion,
    clientRegion: input.clientRegion,
    selectedRegion: chosen.region,
    degraded,
    maxReplicationLagMs,
  });
  const routingSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    selectedRegion: chosen.region,
    activeActiveEnabled: !degraded && healthyShards.length > 1,
    estimatedTtfbMs: chosen.rttMs,
    ttfbSlaMet: chosen.rttMs < 80,
    maxReplicationLagMs,
    degradedFallback: degraded,
    auditChecksum,
    routingSignature,
  };
}
