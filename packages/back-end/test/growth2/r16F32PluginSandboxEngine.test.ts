import { createHash, createHmac } from "node:crypto";
import {
  evaluatePluginSandboxHook,
  PluginSandboxInput,
} from "../../src/services/growth2/r16F32PluginSandboxEngine";

const TEST_SIGNING_SECRET = "test-runtime-signing-secret-r16f32";

describe("r16F32PluginSandboxEngine", () => {
  it("executes allowed capabilities within the < 20ms cold-start SLA and clamps memory limits", () => {
    const input: PluginSandboxInput = {
      tenantId: "tenant-alpha",
      pluginId: "plugin-webhook-emitter",
      hookPoint: "on_flag_eval",
      requestedCapabilities: ["emit_webhook", "read_flags", "read_flags"],
      memoryLimitMb: 512,
      payloadKeys: ["flagKey", "userId", "flagKey"],
    };

    const result = evaluatePluginSandboxHook(input, TEST_SIGNING_SECRET);

    expect(result.sandboxDecision).toBe("executed_sandboxed");
    expect(result.executed).toBe(true);
    expect(result.degradedFallback).toBe(false);
    expect(result.grantedCapabilities).toEqual(["emit_webhook", "read_flags"]);
    expect(result.deniedCapabilities).toEqual([]);
    expect(result.memoryLimitMb).toBe(256);
    expect(result.payloadKeys).toEqual(["flagKey", "userId"]);
    expect(result.estimatedColdStartMs).toBe(12);
    expect(result.estimatedColdStartMs).toBeLessThan(20);
    expect(result.slaMet).toBe(true);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.pluginSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("denies privileged or undeclared capabilities (fs_write) with denied_capability_violation", () => {
    const input: PluginSandboxInput = {
      tenantId: "tenant-beta",
      pluginId: "plugin-unsafe",
      hookPoint: "on_metric_ingest",
      requestedCapabilities: ["read_metrics", "fs_write", "fs_write"],
      memoryLimitMb: 4,
      payloadKeys: ["metricId", "value"],
    };

    const result = evaluatePluginSandboxHook(input, TEST_SIGNING_SECRET, true);

    expect(result.sandboxDecision).toBe("denied_capability_violation");
    expect(result.executed).toBe(false);
    expect(result.degradedFallback).toBe(false);
    expect(result.grantedCapabilities).toEqual(["read_metrics"]);
    expect(result.deniedCapabilities).toEqual(["fs_write"]);
    expect(result.memoryLimitMb).toBe(16);
    expect(result.estimatedColdStartMs).toBe(0);
    expect(result.slaMet).toBe(true);
  });

  it("disables hook execution when degraded mode is enabled and all capabilities are allowed", () => {
    const input: PluginSandboxInput = {
      tenantId: "tenant-gamma",
      pluginId: "plugin-transformer",
      hookPoint: "on_experiment_assign",
      requestedCapabilities: ["transform_payload"],
      payloadKeys: ["experimentId", "variationId"],
    };

    const result = evaluatePluginSandboxHook(input, TEST_SIGNING_SECRET, true);

    expect(result.sandboxDecision).toBe("degraded_plugins_disabled");
    expect(result.executed).toBe(false);
    expect(result.degradedFallback).toBe(true);
    expect(result.grantedCapabilities).toEqual(["transform_payload"]);
    expect(result.deniedCapabilities).toEqual([]);
    expect(result.memoryLimitMb).toBe(64);
    expect(result.estimatedColdStartMs).toBe(0);
    expect(result.slaMet).toBe(true);
  });

  it("produces deterministic SHA-256 auditChecksum and verifiable HMAC-SHA256 pluginSignature", () => {
    const input: PluginSandboxInput = {
      tenantId: "tenant-delta",
      pluginId: "plugin-audit",
      hookPoint: "on_flag_eval",
      requestedCapabilities: ["read_flags", "read_metrics"],
      memoryLimitMb: 128,
      payloadKeys: ["env", "flagKey"],
    };

    const result = evaluatePluginSandboxHook(input, TEST_SIGNING_SECRET, false);

    const expectedCanonicalPayload = JSON.stringify({
      tenantId: result.tenantId,
      pluginId: result.pluginId,
      hookPoint: result.hookPoint,
      memoryLimitMb: result.memoryLimitMb,
      grantedCapabilities: result.grantedCapabilities,
      deniedCapabilities: result.deniedCapabilities,
      payloadKeys: result.payloadKeys,
      sandboxDecision: result.sandboxDecision,
      executed: result.executed,
      degradedFallback: result.degradedFallback,
      estimatedColdStartMs: result.estimatedColdStartMs,
      slaMet: result.slaMet,
    });

    const expectedAuditChecksum = createHash("sha256")
      .update(expectedCanonicalPayload)
      .digest("hex");
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(expectedAuditChecksum)
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedAuditChecksum);
    expect(result.pluginSignature).toBe(expectedSignature);

    const otherSecretResult = evaluatePluginSandboxHook(
      input,
      "different-secret-key",
      false,
    );
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.pluginSignature).not.toBe(result.pluginSignature);
  });

  it("rejects an empty signingSecret", () => {
    const input: PluginSandboxInput = {
      tenantId: "tenant-epsilon",
      pluginId: "plugin-empty-secret",
      hookPoint: "on_flag_eval",
      requestedCapabilities: ["read_flags"],
      payloadKeys: ["flagKey"],
    };

    expect(() => evaluatePluginSandboxHook(input, "   ")).toThrow(
      "signingSecret must be a non-empty string",
    );
  });
});
