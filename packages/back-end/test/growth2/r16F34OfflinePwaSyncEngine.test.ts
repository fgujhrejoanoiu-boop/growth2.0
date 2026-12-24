import { createHmac } from "node:crypto";
import {
  OfflinePwaSyncInput,
  reconcileOfflinePwaQueue,
} from "../../src/services/growth2/r16F34OfflinePwaSyncEngine";

describe("r16F34OfflinePwaSyncEngine", () => {
  const secret = "test-signing-secret-key-r16-f34";

  it("skips mutations with seq <= serverCursor and advances nextCursor", () => {
    const input: OfflinePwaSyncInput = {
      tenantId: "tenant-alpha",
      deviceId: "device-01",
      serverCursor: 10,
      mutations: [
        { seq: 8, entityId: "item-1", op: "upsert" },
        { seq: 10, entityId: "item-2", op: "delete" },
        { seq: 11, entityId: "item-3", op: "upsert" },
        { seq: 12, entityId: "item-4", op: "delete" },
      ],
      pushSubscribed: true,
    };

    const result = reconcileOfflinePwaQueue(input, secret);

    expect(result.previousCursor).toBe(10);
    expect(result.nextCursor).toBe(12);
    expect(result.skippedDuplicateCount).toBe(2);
    expect(result.appliedMutations).toEqual([
      { seq: 11, entityId: "item-3", op: "upsert" },
      { seq: 12, entityId: "item-4", op: "delete" },
    ]);
    expect(result.pushAlertsEnabled).toBe(true);
    expect(result.degradedFallback).toBe(false);
  });

  it("handles out-of-order queue deterministically and deduplicates by seq", () => {
    const inputA: OfflinePwaSyncInput = {
      tenantId: "tenant-beta",
      deviceId: "device-02",
      serverCursor: 5,
      mutations: [
        { seq: 9, entityId: "e-9", op: "upsert" },
        { seq: 6, entityId: "e-6", op: "upsert" },
        { seq: 7, entityId: "e-7", op: "delete" },
        { seq: 7, entityId: "e-7", op: "delete" },
      ],
      pushSubscribed: false,
    };

    const inputB: OfflinePwaSyncInput = {
      ...inputA,
      mutations: [
        { seq: 6, entityId: "e-6", op: "upsert" },
        { seq: 7, entityId: "e-7", op: "delete" },
        { seq: 9, entityId: "e-9", op: "upsert" },
        { seq: 7, entityId: "e-7", op: "delete" },
      ],
    };

    const resultA = reconcileOfflinePwaQueue(inputA, secret);
    const resultB = reconcileOfflinePwaQueue(inputB, secret);

    expect(resultA.appliedMutations).toEqual([
      { seq: 6, entityId: "e-6", op: "upsert" },
      { seq: 7, entityId: "e-7", op: "delete" },
      { seq: 9, entityId: "e-9", op: "upsert" },
    ]);
    expect(resultA.skippedDuplicateCount).toBe(1);
    expect(resultA.nextCursor).toBe(9);
    expect(resultA.auditChecksum).toBe(resultB.auditChecksum);
    expect(resultA.syncSignature).toBe(resultB.syncSignature);
  });

  it("disables push alerts in degraded mode while preserving sync", () => {
    const input: OfflinePwaSyncInput = {
      tenantId: "tenant-gamma",
      deviceId: "device-03",
      serverCursor: 2,
      mutations: [{ seq: 3, entityId: "e-3", op: "upsert" }],
      pushSubscribed: true,
    };

    const result = reconcileOfflinePwaQueue(input, secret, true);

    expect(result.degradedFallback).toBe(true);
    expect(result.pushAlertsEnabled).toBe(false);
    expect(result.nextCursor).toBe(3);
    expect(result.appliedMutations).toEqual([
      { seq: 3, entityId: "e-3", op: "upsert" },
    ]);
  });

  it("meets Lighthouse SLA >= 95 in both normal and degraded modes", () => {
    const input: OfflinePwaSyncInput = {
      tenantId: "tenant-delta",
      deviceId: "device-04",
      serverCursor: 0,
      mutations: [],
      pushSubscribed: true,
    };

    const normal = reconcileOfflinePwaQueue(input, secret, false);
    const degraded = reconcileOfflinePwaQueue(input, secret, true);

    expect(normal.pwaReadinessScore).toBe(98);
    expect(normal.lighthouseSlaMet).toBe(true);
    expect(normal.nextCursor).toBe(0);

    expect(degraded.pwaReadinessScore).toBe(95);
    expect(degraded.lighthouseSlaMet).toBe(true);
    expect(degraded.nextCursor).toBe(0);
  });

  it("produces verifiable SHA-256 auditChecksum and HMAC-SHA256 syncSignature", () => {
    const input: OfflinePwaSyncInput = {
      tenantId: "tenant-epsilon",
      deviceId: "device-05",
      serverCursor: 4,
      mutations: [{ seq: 5, entityId: "e-5", op: "delete" }],
      pushSubscribed: true,
    };

    const result = reconcileOfflinePwaQueue(input, secret);
    const expectedSignature = createHmac("sha256", secret)
      .update(result.auditChecksum)
      .digest("hex");
    const wrongSecretSignature = createHmac("sha256", "wrong-secret")
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.syncSignature).toBe(expectedSignature);
    expect(result.syncSignature).not.toBe(wrongSecretSignature);
  });
});
