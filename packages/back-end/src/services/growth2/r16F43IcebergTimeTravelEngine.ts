import { createHash, createHmac } from "node:crypto";

export type LakehouseTableFormat = "iceberg" | "delta";

export type LakehouseReadMode = "direct_snapshot_scan" | "pinned_metadata_only";

export interface LakehousePartitionFilter {
  readonly column: string;
  readonly value: string;
}

export interface LakehouseTimeTravelInput {
  readonly tenantId: string;
  readonly tableFormat: LakehouseTableFormat;
  readonly tableUri: string;
  readonly snapshotId: string;
  readonly partitionFilters: ReadonlyArray<LakehousePartitionFilter>;
  readonly totalPartitions: number;
  readonly prunedPartitions: number;
}

export interface LakehouseTimeTravelOutput {
  readonly tenantId: string;
  readonly tableFormat: LakehouseTableFormat;
  readonly tableUri: string;
  readonly snapshotId: string;
  readonly partitionFilters: ReadonlyArray<LakehousePartitionFilter>;
  readonly totalPartitions: number;
  readonly prunedPartitions: number;
  readonly scannedPartitions: number;
  readonly pruningEfficiencyPct: number;
  readonly readMode: LakehouseReadMode;
  readonly degradedFallback: boolean;
  readonly bitExactReproducible: boolean;
  readonly auditChecksum: string;
  readonly snapshotSignature: string;
}

const VALID_TABLE_URI_REGEX = /^(s3|gs|abfs|iceberg|delta):\/\//i;
const IMMUTABLE_SNAPSHOT_ID_REGEX = /^[0-9a-f]{8,64}$/i;

export function resolveLakehouseTimeTravel(
  input: LakehouseTimeTravelInput,
  signingSecret: string,
  degraded?: boolean,
): LakehouseTimeTravelOutput {
  if (!input.tenantId || input.tenantId.trim().length === 0) {
    throw new Error("Invalid tenantId: must be a non-empty string");
  }

  if (!VALID_TABLE_URI_REGEX.test(input.tableUri)) {
    throw new Error(
      `Invalid tableUri: "${input.tableUri}" must start with s3://, gs://, abfs://, iceberg://, or delta://`,
    );
  }

  if (!IMMUTABLE_SNAPSHOT_ID_REGEX.test(input.snapshotId)) {
    throw new Error(
      `Invalid snapshotId: "${input.snapshotId}" must be an immutable numeric or hex ID matching /^[0-9a-f]{8,64}$/i`,
    );
  }

  if (
    !Number.isFinite(input.totalPartitions) ||
    !Number.isFinite(input.prunedPartitions) ||
    input.totalPartitions < 1 ||
    input.prunedPartitions < 0 ||
    input.prunedPartitions > input.totalPartitions
  ) {
    throw new Error(
      `Invalid partition bounds: totalPartitions=${input.totalPartitions}, prunedPartitions=${input.prunedPartitions}`,
    );
  }

  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string");
  }

  const isDegraded = degraded === true;
  const readMode: LakehouseReadMode = isDegraded
    ? "pinned_metadata_only"
    : "direct_snapshot_scan";
  const degradedFallback = isDegraded;
  const bitExactReproducible = !isDegraded;

  const pruningEfficiencyPct = Number(
    ((input.prunedPartitions / input.totalPartitions) * 100).toFixed(2),
  );
  const scannedPartitions = input.totalPartitions - input.prunedPartitions;

  const canonicalFilters = [...input.partitionFilters]
    .map((filter) => ({ column: filter.column, value: filter.value }))
    .sort((a, b) => {
      if (a.column !== b.column) {
        return a.column.localeCompare(b.column);
      }
      return a.value.localeCompare(b.value);
    });

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    tableFormat: input.tableFormat,
    tableUri: input.tableUri,
    snapshotId: input.snapshotId.toLowerCase(),
    partitionFilters: canonicalFilters,
    totalPartitions: input.totalPartitions,
    prunedPartitions: input.prunedPartitions,
    pruningEfficiencyPct,
    readMode,
    degradedFallback,
    bitExactReproducible,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const snapshotSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    tenantId: input.tenantId,
    tableFormat: input.tableFormat,
    tableUri: input.tableUri,
    snapshotId: input.snapshotId,
    partitionFilters: canonicalFilters,
    totalPartitions: input.totalPartitions,
    prunedPartitions: input.prunedPartitions,
    scannedPartitions,
    pruningEfficiencyPct,
    readMode,
    degradedFallback,
    bitExactReproducible,
    auditChecksum,
    snapshotSignature,
  };
}
