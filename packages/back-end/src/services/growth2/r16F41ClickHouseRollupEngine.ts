import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface ClickHouseRollupInput {
  readonly tenantId: string;
  readonly viewName: string;
  readonly schemaVersion: number;
  readonly freshnessLagSec: number;
  readonly buckets: ReadonlyArray<{
    readonly dimensionKey: string;
    readonly eventsCount: number;
    readonly sumValue: number;
  }>;
}

export interface ClickHouseRollupOutput {
  readonly versionedView: string;
  readonly executionMode: "zero_copy_materialized_rollup" | "raw_scan_fallback";
  readonly totalEvents: number;
  readonly totalValue: number;
  readonly meanValue: number;
  readonly freshnessSlaMet: boolean;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly rollupSignature: string;
}

const VALID_VIEW_NAME_RE = /^[a-z][a-z0-9_]{1,127}$/i;

/**
 * R16-F41 Zero-Copy R07 ClickHouse Materialized Rollups.
 * Pins versioned materialized view identifiers against ClickHouse schema drift,
 * aggregates zero-copy rollup buckets, and degrades safely to raw_scan_fallback.
 */
export function evaluateClickHouseRollup(
  input: ClickHouseRollupInput,
  signingSecret: string,
  degraded = false,
): ClickHouseRollupOutput {
  if (!VALID_VIEW_NAME_RE.test(input.viewName)) {
    throw new Growth2DomainError(
      400,
      "INVALID_VIEW_NAME",
      `Invalid ClickHouse viewName '${input.viewName}'`,
    );
  }
  if (input.buckets.length === 0) {
    throw new Growth2DomainError(
      400,
      "EMPTY_ROLLUP_BUCKETS",
      "At least one rollup bucket is required",
    );
  }

  let totalEvents = 0;
  let totalValue = 0;
  for (const b of input.buckets) {
    totalEvents += b.eventsCount;
    totalValue += b.sumValue;
  }
  const meanValue =
    totalEvents > 0 ? Number((totalValue / totalEvents).toFixed(6)) : 0;
  const versionedView = `${input.viewName}_v${input.schemaVersion}`;
  const executionMode = degraded
    ? "raw_scan_fallback"
    : "zero_copy_materialized_rollup";

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    versionedView,
    executionMode,
    totalEvents,
    totalValue: Number(totalValue.toFixed(6)),
    freshnessLagSec: input.freshnessLagSec,
  });
  const rollupSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    versionedView,
    executionMode,
    totalEvents,
    totalValue: Number(totalValue.toFixed(6)),
    meanValue,
    freshnessSlaMet: input.freshnessLagSec <= 60,
    degradedFallback: degraded,
    auditChecksum,
    rollupSignature,
  };
}
