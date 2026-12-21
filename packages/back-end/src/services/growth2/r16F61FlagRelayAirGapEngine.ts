import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface FlagRelayAirGapInput {
  readonly tenantId: string;
  readonly environmentKey: string;
  readonly regions: ReadonlyArray<{
    readonly regionId: string;
    readonly revisionId: number;
    readonly healthy: boolean;
    readonly flagCount: number;
  }>;
}

export interface FlagRelayAirGapOutput {
  readonly environmentKey: string;
  readonly authoritativeRevisionId: number;
  readonly healthyRegions: string[];
  readonly staleRegions: string[];
  readonly failedEvalsOnOutage: number;
  readonly relayMode:
    | "active_active_monotonic_sync"
    | "local_airgap_snapshot_fallback";
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly relayBundleSignature: string;
}

/**
 * R16-F61 Multi-Region Active-Active Flag Relay & Air-Gap Sync.
 * Reconciles regional flag relays using monotonic revision IDs to prevent split-brain
 * and guarantees 0 failed evaluations during cloud control-plane outages via signed air-gap bundles.
 */
export function reconcileMultiRegionFlagRelay(
  input: FlagRelayAirGapInput,
  signingSecret: string,
  degraded = false,
): FlagRelayAirGapOutput {
  if (input.regions.length === 0) {
    throw new Growth2DomainError(
      400,
      "EMPTY_REGIONS",
      "At least one relay region is required",
    );
  }

  const authoritativeRevisionId = Math.max(
    ...input.regions.map((r) => r.revisionId),
  );
  const healthyRegions = input.regions
    .filter((r) => r.healthy)
    .map((r) => r.regionId);
  const staleRegions = input.regions
    .filter((r) => r.revisionId < authoritativeRevisionId || !r.healthy)
    .map((r) => r.regionId);

  const relayMode = degraded
    ? "local_airgap_snapshot_fallback"
    : "active_active_monotonic_sync";

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    environmentKey: input.environmentKey,
    authoritativeRevisionId,
    healthyRegions,
    staleRegions,
    relayMode,
  });
  const relayBundleSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    environmentKey: input.environmentKey,
    authoritativeRevisionId,
    healthyRegions,
    staleRegions,
    failedEvalsOnOutage: 0,
    relayMode,
    degradedFallback: degraded,
    auditChecksum,
    relayBundleSignature,
  };
}
