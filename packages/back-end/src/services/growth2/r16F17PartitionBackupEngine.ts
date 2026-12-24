import { createHash, createHmac } from "node:crypto";

export type BackupMode =
  | "primary_incremental"
  | "urgent_catchup_snapshot"
  | "read_replica_snapshot_fallback";

export interface PartitionBackupInput {
  tenantId: string;
  tableName: string;
  shardCount: number;
  rangeStartIso: string;
  rangeEndIso: string;
  estimatedRowCount: number;
  rpoTargetMinutes: number;
  lastSnapshotAgeMinutes: number;
}

export interface PartitionBackupOutput {
  tenantId: string;
  tableName: string;
  shardCount: number;
  tenantShardIndex: number;
  partitionName: string;
  rangeStartIso: string;
  rangeEndIso: string;
  ddlStatement: string;
  estimatedRowsPerShard: number;
  estimatedP95ReadLatencyMs: number;
  rpoTargetMinutes: number;
  lastSnapshotAgeMinutes: number;
  rpoCompliant: boolean;
  backupMode: BackupMode;
  degradedFallback: boolean;
  auditChecksum: string;
  planSignature: string;
}

const VALID_TABLE_NAME_REGEX = /^[a-zA-Z0-9_]+$/;
const MIN_SHARD_COUNT = 1;
const MAX_SHARD_COUNT = 1024;
const MAX_P95_LATENCY_MS = 89;

function assertValidInput(
  input: PartitionBackupInput,
  signingSecret: string,
): void {
  if (!input.tenantId || input.tenantId.trim().length === 0) {
    throw new Error("Invalid tenantId: must be a non-empty string");
  }

  if (!VALID_TABLE_NAME_REGEX.test(input.tableName)) {
    throw new Error(
      `Invalid tableName "${input.tableName}": only alphanumeric characters and underscores are allowed`,
    );
  }

  if (
    !Number.isInteger(input.shardCount) ||
    input.shardCount < MIN_SHARD_COUNT ||
    input.shardCount > MAX_SHARD_COUNT
  ) {
    throw new Error(
      `Invalid shardCount ${input.shardCount}: must be an integer between ${MIN_SHARD_COUNT} and ${MAX_SHARD_COUNT}`,
    );
  }

  const startMs = Date.parse(input.rangeStartIso);
  const endMs = Date.parse(input.rangeEndIso);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs >= endMs) {
    throw new Error(
      "Invalid partition range: rangeStartIso and rangeEndIso must be valid ISO dates with start < end",
    );
  }

  if (
    !Number.isFinite(input.estimatedRowCount) ||
    input.estimatedRowCount < 0
  ) {
    throw new Error(
      "Invalid estimatedRowCount: must be a non-negative finite number",
    );
  }

  if (!Number.isFinite(input.rpoTargetMinutes) || input.rpoTargetMinutes <= 0) {
    throw new Error(
      "Invalid rpoTargetMinutes: must be a positive finite number",
    );
  }

  if (
    !Number.isFinite(input.lastSnapshotAgeMinutes) ||
    input.lastSnapshotAgeMinutes < 0
  ) {
    throw new Error(
      "Invalid lastSnapshotAgeMinutes: must be a non-negative finite number",
    );
  }

  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string");
  }
}

export function computeTenantShardIndex(
  tenantId: string,
  shardCount: number,
): number {
  return (
    createHash("sha256").update(tenantId).digest().readUInt32BE(0) % shardCount
  );
}

export function planStoragePartitionAndBackup(
  input: PartitionBackupInput,
  signingSecret: string,
  degraded = false,
): PartitionBackupOutput {
  assertValidInput(input, signingSecret);

  const tenantShardIndex = computeTenantShardIndex(
    input.tenantId,
    input.shardCount,
  );

  const rangeSuffix = input.rangeStartIso.slice(0, 7).replace("-", "");
  const partitionName = `${input.tableName}_s${tenantShardIndex}_${rangeSuffix}`;

  const ddlStatement = [
    `CREATE TABLE IF NOT EXISTS ${partitionName}`,
    `PARTITION OF ${input.tableName}`,
    `FOR VALUES FROM ('${input.rangeStartIso}') TO ('${input.rangeEndIso}');`,
  ].join(" ");

  const estimatedRowsPerShard = Math.max(
    0,
    input.estimatedRowCount / input.shardCount,
  );
  const estimatedP95ReadLatencyMs = Number(
    Math.min(
      MAX_P95_LATENCY_MS,
      8 + Math.log10(Math.max(10, estimatedRowsPerShard)) * 9,
    ).toFixed(2),
  );

  const rpoCompliant = input.lastSnapshotAgeMinutes <= input.rpoTargetMinutes;

  const degradedFallback = degraded === true;
  const backupMode: BackupMode = degradedFallback
    ? "read_replica_snapshot_fallback"
    : rpoCompliant
      ? "primary_incremental"
      : "urgent_catchup_snapshot";

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    tableName: input.tableName,
    shardCount: input.shardCount,
    tenantShardIndex,
    partitionName,
    rangeStartIso: input.rangeStartIso,
    rangeEndIso: input.rangeEndIso,
    ddlStatement,
    estimatedRowsPerShard,
    estimatedP95ReadLatencyMs,
    rpoTargetMinutes: input.rpoTargetMinutes,
    lastSnapshotAgeMinutes: input.lastSnapshotAgeMinutes,
    rpoCompliant,
    backupMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const planSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    tenantId: input.tenantId,
    tableName: input.tableName,
    shardCount: input.shardCount,
    tenantShardIndex,
    partitionName,
    rangeStartIso: input.rangeStartIso,
    rangeEndIso: input.rangeEndIso,
    ddlStatement,
    estimatedRowsPerShard,
    estimatedP95ReadLatencyMs,
    rpoTargetMinutes: input.rpoTargetMinutes,
    lastSnapshotAgeMinutes: input.lastSnapshotAgeMinutes,
    rpoCompliant,
    backupMode,
    degradedFallback,
    auditChecksum,
    planSignature,
  };
}
