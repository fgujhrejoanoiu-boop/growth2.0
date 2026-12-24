import { createHmac } from "node:crypto";
import {
  optimizeIncrementalWarehouseSql,
  SqlOptimizerInput,
} from "../../src/services/growth2/r16F08SqlOptimizerEngine";

const TEST_SIGNING_SECRET = "test-signing-secret-r16-f08";

const baseInput: SqlOptimizerInput = {
  tenantId: "tenant_acme",
  queryKey: "daily_conversions",
  sql: "SELECT event_id, amount FROM warehouse.conversions",
  partitionColumn: "event_ts",
  watermarkIso: "2026-12-01T00:00:00Z",
  estimatedFullScanBytes: 100 * 1024 * 1024,
};

describe("r16F08SqlOptimizerEngine", () => {
  describe("incremental watermark predicate injection", () => {
    it("injects WHERE tenant_id and partition watermark when no WHERE clause exists", () => {
      const result = optimizeIncrementalWarehouseSql(
        baseInput,
        TEST_SIGNING_SECRET,
      );

      expect(result.optimizedSql).toBe(
        "SELECT event_id, amount FROM warehouse.conversions WHERE tenant_id = 'tenant_acme' AND event_ts >= '2026-12-01T00:00:00Z'",
      );
      expect(result.degradedFallback).toBe(false);
      expect(result.scanReductionPct).toBeGreaterThanOrEqual(75);
      expect(result.scanReductionPct).toBeLessThanOrEqual(92);
      expect(result.estimatedOptimizedBytes).toBeLessThan(
        baseInput.estimatedFullScanBytes,
      );
    });

    it("appends AND predicate when a WHERE clause already exists and preserves trailing clauses", () => {
      const result = optimizeIncrementalWarehouseSql(
        {
          ...baseInput,
          sql: "SELECT event_id, SUM(amount) FROM warehouse.conversions WHERE status = 'paid' GROUP BY event_id ORDER BY event_id LIMIT 100",
        },
        TEST_SIGNING_SECRET,
      );

      expect(result.optimizedSql).toBe(
        "SELECT event_id, SUM(amount) FROM warehouse.conversions WHERE status = 'paid' AND tenant_id = 'tenant_acme' AND event_ts >= '2026-12-01T00:00:00Z' GROUP BY event_id ORDER BY event_id LIMIT 100",
      );
    });

    it("emits SELECT_STAR_WARNING when query contains SELECT *", () => {
      const result = optimizeIncrementalWarehouseSql(
        {
          ...baseInput,
          sql: "SELECT * FROM warehouse.conversions",
        },
        TEST_SIGNING_SECRET,
      );

      expect(
        result.warnings.some((w) => w.includes("SELECT_STAR_WARNING")),
      ).toBe(true);
    });
  });

  describe("destructive and unsafe SQL rejection", () => {
    it("throws UNSAFE_SQL on DROP TABLE statements", () => {
      expect(() =>
        optimizeIncrementalWarehouseSql(
          {
            ...baseInput,
            sql: "DROP TABLE warehouse.conversions",
          },
          TEST_SIGNING_SECRET,
        ),
      ).toThrow("UNSAFE_SQL");
    });

    it("throws UNSAFE_SQL on multi-statement semicolon injection", () => {
      expect(() =>
        optimizeIncrementalWarehouseSql(
          {
            ...baseInput,
            sql: "SELECT event_id FROM warehouse.conversions; DELETE FROM warehouse.conversions",
          },
          TEST_SIGNING_SECRET,
        ),
      ).toThrow("UNSAFE_SQL");
    });

    it("throws UNSAFE_SQL on TRUNCATE, ALTER, GRANT, and REVOKE", () => {
      const dangerousStatements = [
        "TRUNCATE TABLE warehouse.conversions",
        "ALTER TABLE warehouse.conversions ADD COLUMN x INT",
        "GRANT SELECT ON warehouse.conversions TO public",
        "REVOKE SELECT ON warehouse.conversions FROM public",
      ];

      for (const sql of dangerousStatements) {
        expect(() =>
          optimizeIncrementalWarehouseSql(
            { ...baseInput, sql },
            TEST_SIGNING_SECRET,
          ),
        ).toThrow("UNSAFE_SQL");
      }
    });
  });

  describe("Kahn topological sort on lineage DAG", () => {
    it("returns a valid topological ordering for an acyclic DAG", () => {
      const result = optimizeIncrementalWarehouseSql(
        {
          ...baseInput,
          lineageNodes: [
            { id: "raw_events", table: "raw.events" },
            { id: "stg_events", table: "stg.events" },
            { id: "mart_conversions", table: "mart.conversions" },
          ],
          lineageEdges: [
            { from: "raw_events", to: "stg_events" },
            { from: "stg_events", to: "mart_conversions" },
          ],
        },
        TEST_SIGNING_SECRET,
      );

      expect(result.topologicalOrder).toEqual([
        "raw_events",
        "stg_events",
        "mart_conversions",
      ]);
    });

    it("throws CYCLIC_DAG when a cycle exists in the lineage graph", () => {
      expect(() =>
        optimizeIncrementalWarehouseSql(
          {
            ...baseInput,
            lineageNodes: [
              { id: "a", table: "t.a" },
              { id: "b", table: "t.b" },
              { id: "c", table: "t.c" },
            ],
            lineageEdges: [
              { from: "a", to: "b" },
              { from: "b", to: "c" },
              { from: "c", to: "a" },
            ],
          },
          TEST_SIGNING_SECRET,
        ),
      ).toThrow("CYCLIC_DAG");
    });
  });

  describe("memory ceiling enforcement and spill detection", () => {
    it("clamps maxMemoryMb to 512MB ceiling and flags warning", () => {
      const result = optimizeIncrementalWarehouseSql(
        {
          ...baseInput,
          maxMemoryMb: 2048,
        },
        TEST_SIGNING_SECRET,
      );

      expect(result.memoryCeilingMb).toBe(512);
      expect(
        result.warnings.some((w) => w.includes("MEMORY_CEILING_CLAMPED")),
      ).toBe(true);
      expect(result.spillToDiskRequired).toBe(false);
    });

    it("sets spillToDiskRequired to true when estimated optimized scan exceeds memory ceiling", () => {
      const result = optimizeIncrementalWarehouseSql(
        {
          ...baseInput,
          estimatedFullScanBytes: 10 * 1024 * 1024 * 1024, // 10 GB
          maxMemoryMb: 256,
        },
        TEST_SIGNING_SECRET,
      );

      expect(result.memoryCeilingMb).toBe(256);
      expect(result.spillToDiskRequired).toBe(true);
    });
  });

  describe("degraded mode fallback", () => {
    it("returns conservative passthrough SQL with degradedFallback true and 0% scan reduction", () => {
      const result = optimizeIncrementalWarehouseSql(
        baseInput,
        TEST_SIGNING_SECRET,
        true,
      );

      expect(result.degradedFallback).toBe(true);
      expect(result.scanReductionPct).toBe(0);
      expect(result.estimatedOptimizedBytes).toBe(
        baseInput.estimatedFullScanBytes,
      );
      expect(result.optimizedSql).toBe(baseInput.sql);
      expect(result.warnings.some((w) => w.includes("DEGRADED_FALLBACK"))).toBe(
        true,
      );
    });
  });

  describe("cryptographic audit checksum and HMAC-SHA256 signature", () => {
    it("produces a SHA-256 hex auditChecksum and verifiable HMAC-SHA256 planSignature", () => {
      const result = optimizeIncrementalWarehouseSql(
        baseInput,
        TEST_SIGNING_SECRET,
      );

      expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
      expect(result.planSignature).toMatch(/^[a-f0-9]{64}$/);

      const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
        .update(result.auditChecksum, "utf8")
        .digest("hex");
      expect(result.planSignature).toBe(expectedSignature);
    });

    it("throws when signingSecret is empty", () => {
      expect(() => optimizeIncrementalWarehouseSql(baseInput, "")).toThrow(
        "Signing secret",
      );
    });
  });
});
