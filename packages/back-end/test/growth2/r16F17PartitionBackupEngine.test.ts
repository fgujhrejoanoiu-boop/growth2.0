import { createHash, createHmac } from "node:crypto";
import {
  PartitionBackupInput,
  planStoragePartitionAndBackup,
} from "../../src/services/growth2/r16F17PartitionBackupEngine";

const TEST_SIGNING_SECRET = "test-ephemeral-signing-key-r16f17";

function buildBaseInput(
  overrides: Partial<PartitionBackupInput> = {},
): PartitionBackupInput {
  return {
    tenantId: "tenant_alpha_001",
    tableName: "experiment_events_v2",
    shardCount: 64,
    rangeStartIso: "2026-12-01T00:00:00.000Z",
    rangeEndIso: "2027-01-01T00:00:00.000Z",
    estimatedRowCount: 6_400_000,
    rpoTargetMinutes: 15,
    lastSnapshotAgeMinutes: 10,
    ...overrides,
  };
}

describe("r16F17PartitionBackupEngine", () => {
  it("computes deterministic tenant shard index and idempotent SQL DDL", () => {
    const input = buildBaseInput();
    const first = planStoragePartitionAndBackup(input, TEST_SIGNING_SECRET);
    const second = planStoragePartitionAndBackup(input, TEST_SIGNING_SECRET);

    const expectedShard =
      createHash("sha256").update(input.tenantId).digest().readUInt32BE(0) %
      input.shardCount;

    expect(first.tenantShardIndex).toBe(expectedShard);
    expect(second.tenantShardIndex).toBe(expectedShard);
    expect(first.partitionName).toBe(
      `experiment_events_v2_s${expectedShard}_202612`,
    );
    expect(first.ddlStatement).toBe(
      `CREATE TABLE IF NOT EXISTS experiment_events_v2_s${expectedShard}_202612 ` +
        `PARTITION OF experiment_events_v2 ` +
        `FOR VALUES FROM ('2026-12-01T00:00:00.000Z') TO ('2027-01-01T00:00:00.000Z');`,
    );
    expect(first.estimatedP95ReadLatencyMs).toBeGreaterThan(8);
    expect(first.estimatedP95ReadLatencyMs).toBeLessThanOrEqual(89);
    expect(first.auditChecksum).toBe(second.auditChecksum);
    expect(first.planSignature).toBe(second.planSignature);
  });

  it("evaluates RPO compliance and selects urgent_catchup_snapshot when age exceeds target", () => {
    const compliant = planStoragePartitionAndBackup(
      buildBaseInput({ rpoTargetMinutes: 15, lastSnapshotAgeMinutes: 15 }),
      TEST_SIGNING_SECRET,
    );
    expect(compliant.rpoCompliant).toBe(true);
    expect(compliant.backupMode).toBe("primary_incremental");
    expect(compliant.degradedFallback).toBe(false);

    const breached = planStoragePartitionAndBackup(
      buildBaseInput({ rpoTargetMinutes: 15, lastSnapshotAgeMinutes: 22 }),
      TEST_SIGNING_SECRET,
    );
    expect(breached.rpoCompliant).toBe(false);
    expect(breached.backupMode).toBe("urgent_catchup_snapshot");
    expect(breached.degradedFallback).toBe(false);
  });

  it("rejects invalid tableName payloads to prevent SQL injection", () => {
    const maliciousNames = [
      "events; DROP TABLE users; --",
      "events' OR '1'='1",
      "events-table",
      "public.events",
      "",
    ];

    for (const tableName of maliciousNames) {
      expect(() =>
        planStoragePartitionAndBackup(
          buildBaseInput({ tableName }),
          TEST_SIGNING_SECRET,
        ),
      ).toThrow(/Invalid tableName/);
    }
  });

  it("switches to read_replica_snapshot_fallback when degraded mode is enabled", () => {
    const plan = planStoragePartitionAndBackup(
      buildBaseInput({ rpoTargetMinutes: 15, lastSnapshotAgeMinutes: 45 }),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(plan.degradedFallback).toBe(true);
    expect(plan.backupMode).toBe("read_replica_snapshot_fallback");
    expect(plan.rpoCompliant).toBe(false);
  });

  it("produces a verifiable HMAC-SHA256 signature over the SHA-256 audit checksum", () => {
    const plan = planStoragePartitionAndBackup(
      buildBaseInput(),
      TEST_SIGNING_SECRET,
    );

    expect(plan.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(plan.planSignature).toMatch(/^[a-f0-9]{64}$/);

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(plan.auditChecksum)
      .digest("hex");

    expect(plan.planSignature).toBe(expectedSignature);

    const wrongSecretSignature = createHmac("sha256", "wrong-secret")
      .update(plan.auditChecksum)
      .digest("hex");

    expect(plan.planSignature).not.toBe(wrongSecretSignature);
  });
});
