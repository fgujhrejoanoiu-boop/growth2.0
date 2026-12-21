import { createHmac } from "node:crypto";
import {
  resolveLakehouseTimeTravel,
  type LakehouseTimeTravelInput,
} from "../../src/services/growth2/r16F43IcebergTimeTravelEngine";

describe("R16-F43 Apache Iceberg / Delta Lake Direct Time-Travel Engine", () => {
  const TEST_SECRET = "test-signing-secret-r16-f43";

  it("resolves a valid Iceberg immutable snapshot with pruning efficiency and bitExactReproducible=true", () => {
    const input: LakehouseTimeTravelInput = {
      tenantId: "tenant-alpha",
      tableFormat: "iceberg",
      tableUri: "s3://warehouse-bucket/events_iceberg",
      snapshotId: "8492017364519283",
      partitionFilters: [
        { column: "event_date", value: "2026-12-20" },
        { column: "region", value: "us-east-1" },
      ],
      totalPartitions: 120,
      prunedPartitions: 90,
    };

    const result = resolveLakehouseTimeTravel(input, TEST_SECRET);

    expect(result.tableFormat).toBe("iceberg");
    expect(result.readMode).toBe("direct_snapshot_scan");
    expect(result.degradedFallback).toBe(false);
    expect(result.bitExactReproducible).toBe(true);
    expect(result.pruningEfficiencyPct).toBe(75);
    expect(result.scannedPartitions).toBe(30);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.snapshotSignature).toMatch(/^[0-9a-f]{64}$/);
  });

  it("resolves a valid Delta immutable hex snapshot with rounded pruning efficiency", () => {
    const input: LakehouseTimeTravelInput = {
      tenantId: "tenant-beta",
      tableFormat: "delta",
      tableUri: "delta://analytics/exposures",
      snapshotId: "deadbeef12345678abcdef01",
      partitionFilters: [{ column: "org", value: "acme" }],
      totalPartitions: 3,
      prunedPartitions: 2,
    };

    const result = resolveLakehouseTimeTravel(input, TEST_SECRET);

    expect(result.tableFormat).toBe("delta");
    expect(result.readMode).toBe("direct_snapshot_scan");
    expect(result.degradedFallback).toBe(false);
    expect(result.bitExactReproducible).toBe(true);
    expect(result.pruningEfficiencyPct).toBe(66.67);
    expect(result.scannedPartitions).toBe(1);
  });

  it("rejects floating 'latest' snapshotId", () => {
    const input: LakehouseTimeTravelInput = {
      tenantId: "tenant-alpha",
      tableFormat: "iceberg",
      tableUri: "gs://lakehouse/metrics",
      snapshotId: "latest",
      partitionFilters: [],
      totalPartitions: 10,
      prunedPartitions: 5,
    };

    expect(() => resolveLakehouseTimeTravel(input, TEST_SECRET)).toThrow(
      "Invalid snapshotId",
    );
  });

  it("rejects invalid tableUri scheme", () => {
    const input: LakehouseTimeTravelInput = {
      tenantId: "tenant-alpha",
      tableFormat: "delta",
      tableUri: "https://example.com/not-a-lakehouse-uri",
      snapshotId: "1234567890abcdef",
      partitionFilters: [],
      totalPartitions: 10,
      prunedPartitions: 2,
    };

    expect(() => resolveLakehouseTimeTravel(input, TEST_SECRET)).toThrow(
      "Invalid tableUri",
    );
  });

  it("rejects invalid partition bounds", () => {
    const baseInput: LakehouseTimeTravelInput = {
      tenantId: "tenant-alpha",
      tableFormat: "iceberg",
      tableUri: "abfs://container@account/table",
      snapshotId: "12345678",
      partitionFilters: [],
      totalPartitions: 0,
      prunedPartitions: 0,
    };

    expect(() => resolveLakehouseTimeTravel(baseInput, TEST_SECRET)).toThrow(
      "Invalid partition bounds",
    );

    expect(() =>
      resolveLakehouseTimeTravel(
        { ...baseInput, totalPartitions: 5, prunedPartitions: 6 },
        TEST_SECRET,
      ),
    ).toThrow("Invalid partition bounds");
  });

  it("switches to pinned_metadata_only and marks degradedFallback in degraded mode", () => {
    const input: LakehouseTimeTravelInput = {
      tenantId: "tenant-gamma",
      tableFormat: "iceberg",
      tableUri: "iceberg://catalog/db/events",
      snapshotId: "a1b2c3d4e5f60718",
      partitionFilters: [{ column: "country", value: "IN" }],
      totalPartitions: 50,
      prunedPartitions: 40,
    };

    const result = resolveLakehouseTimeTravel(input, TEST_SECRET, true);

    expect(result.readMode).toBe("pinned_metadata_only");
    expect(result.degradedFallback).toBe(true);
    expect(result.bitExactReproducible).toBe(false);
    expect(result.pruningEfficiencyPct).toBe(80);
  });

  it("produces verifiable HMAC-SHA256 signature and deterministic checksum regardless of filter order", () => {
    const inputA: LakehouseTimeTravelInput = {
      tenantId: "tenant-sig",
      tableFormat: "iceberg",
      tableUri: "s3://bucket/table",
      snapshotId: "0011223344556677",
      partitionFilters: [
        { column: "region", value: "eu-west-1" },
        { column: "date", value: "2026-12-21" },
      ],
      totalPartitions: 20,
      prunedPartitions: 10,
    };

    const inputB: LakehouseTimeTravelInput = {
      ...inputA,
      partitionFilters: [
        { column: "date", value: "2026-12-21" },
        { column: "region", value: "eu-west-1" },
      ],
    };

    const resultA = resolveLakehouseTimeTravel(inputA, TEST_SECRET);
    const resultB = resolveLakehouseTimeTravel(inputB, TEST_SECRET);
    const otherSecretResult = resolveLakehouseTimeTravel(
      inputA,
      "different-secret-value",
    );

    const expectedHmac = createHmac("sha256", TEST_SECRET)
      .update(resultA.auditChecksum)
      .digest("hex");

    expect(resultA.auditChecksum).toBe(resultB.auditChecksum);
    expect(resultA.snapshotSignature).toBe(expectedHmac);
    expect(resultA.snapshotSignature).toBe(resultB.snapshotSignature);
    expect(otherSecretResult.snapshotSignature).not.toBe(
      resultA.snapshotSignature,
    );
  });
});
