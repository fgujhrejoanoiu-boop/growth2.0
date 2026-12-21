import { createHash, createHmac } from "node:crypto";

export type ExposureWarehouse =
  | "clickhouse"
  | "bigquery"
  | "snowflake"
  | "databricks";

export type OutcomeWarehouse = "snowflake" | "stripe" | "bigquery" | "postgres";

export type FederatedBridgeMode =
  | "arrow_flight_join_free"
  | "exposure_only_fallback";

export interface FederatedMetricCohortInput {
  readonly cohortKey: string;
  readonly exposures: number;
  readonly outcomeTotal: number;
}

export interface FederatedMetricBridgeInput {
  readonly tenantId: string;
  readonly exposureWarehouse: ExposureWarehouse;
  readonly outcomeWarehouse: OutcomeWarehouse;
  readonly arrowTlsEnabled: boolean;
  readonly cohorts: ReadonlyArray<FederatedMetricCohortInput>;
}

export interface FederatedMetricCohortRollup {
  readonly cohortKey: string;
  readonly bucketHash: string;
  readonly exposures: number;
  readonly outcomeTotal: number;
  readonly conversionRate: number;
}

export interface FederatedMetricBridgeOutput {
  readonly tenantId: string;
  readonly exposureWarehouse: ExposureWarehouse;
  readonly outcomeWarehouse: OutcomeWarehouse;
  readonly bridgeMode: FederatedBridgeMode;
  readonly degradedFallback: boolean;
  readonly cohorts: ReadonlyArray<FederatedMetricCohortRollup>;
  readonly totalExposures: number;
  readonly totalOutcome: number;
  readonly estimatedRollupMs: number;
  readonly slaMet: boolean;
  readonly auditChecksum: string;
  readonly bridgeSignature: string;
}

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function hmacSha256Hex(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

export function computeJoinFreeFederatedRollup(
  input: FederatedMetricBridgeInput,
  signingSecret: string,
  degraded?: boolean,
): FederatedMetricBridgeOutput {
  if (input.arrowTlsEnabled !== true) {
    throw new Error(
      "Invalid transport security: Arrow Flight TLS must be enabled.",
    );
  }

  if (
    input.cohorts.length === 0 ||
    input.cohorts.some((cohort) => cohort.exposures < 0)
  ) {
    throw new Error(
      "Invalid cohorts: at least one cohort with non-negative exposures is required.",
    );
  }

  if (signingSecret.trim().length === 0) {
    throw new Error(
      "Invalid signing secret: a non-empty signing secret is required.",
    );
  }

  const degradedFallback = degraded === true;
  const bridgeMode: FederatedBridgeMode = degradedFallback
    ? "exposure_only_fallback"
    : "arrow_flight_join_free";

  let totalExposures = 0;
  let totalOutcome = 0;

  const cohorts: FederatedMetricCohortRollup[] = input.cohorts.map((cohort) => {
    const bucketHash = sha256Hex(`${input.tenantId}:${cohort.cohortKey}`).slice(
      0,
      16,
    );
    const exposures = cohort.exposures;
    const outcomeTotal = degradedFallback ? 0 : cohort.outcomeTotal;
    const conversionRate = degradedFallback
      ? 0
      : exposures > 0
        ? Number((outcomeTotal / exposures).toFixed(6))
        : 0;

    totalExposures += exposures;
    totalOutcome += outcomeTotal;

    return {
      cohortKey: cohort.cohortKey,
      bucketHash,
      exposures,
      outcomeTotal,
      conversionRate,
    };
  });

  const estimatedRollupMs = 320 + input.cohorts.length * 15;
  const slaMet = estimatedRollupMs < 5000;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    exposureWarehouse: input.exposureWarehouse,
    outcomeWarehouse: input.outcomeWarehouse,
    bridgeMode,
    degradedFallback,
    cohorts,
    totalExposures,
    totalOutcome,
    estimatedRollupMs,
    slaMet,
  });

  const auditChecksum = sha256Hex(canonicalPayload);
  const bridgeSignature = hmacSha256Hex(signingSecret, auditChecksum);

  return {
    tenantId: input.tenantId,
    exposureWarehouse: input.exposureWarehouse,
    outcomeWarehouse: input.outcomeWarehouse,
    bridgeMode,
    degradedFallback,
    cohorts,
    totalExposures,
    totalOutcome,
    estimatedRollupMs,
    slaMet,
    auditChecksum,
    bridgeSignature,
  };
}
