import { createHash, createHmac } from "node:crypto";
import {
  planShadowModelMirror,
  type ShadowModelMirrorInput,
} from "../../src/services/growth2/r16F58ShadowModelMirrorEngine";

describe("r16F58ShadowModelMirrorEngine", () => {
  const signingSecret = "test-signing-secret-r16-f58";
  const requestIds = Array.from({ length: 500 }, (_, i) => `req-${i + 1}`);

  const baseInput: ShadowModelMirrorInput = {
    tenantId: "tenant-alpha",
    primaryModelId: "model-v1-prod",
    shadowModelId: "model-v2-shadow",
    sampleRatePct: 5,
    requestIds,
  };

  it("deterministically mirrors requests using SHA-256 with zero user latency delta", () => {
    const first = planShadowModelMirror(baseInput, signingSecret);
    const second = planShadowModelMirror(baseInput, signingSecret);

    const expectedMirrored = requestIds.filter((requestId) => {
      const hex = createHash("sha256")
        .update(
          `${baseInput.tenantId}:${baseInput.shadowModelId}:${requestId}`,
          "utf8",
        )
        .digest("hex");
      return (
        (parseInt(hex.slice(0, 8), 16) % 10000) / 100 < baseInput.sampleRatePct
      );
    });

    expect(first).toEqual(second);
    expect(first.primaryModelId).toBe(baseInput.primaryModelId);
    expect(first.shadowModelId).toBe(baseInput.shadowModelId);
    expect(first.evaluatedCount).toBe(requestIds.length);
    expect(first.mirroredRequestIds).toEqual(expectedMirrored);
    expect(first.mirroredCount).toBe(expectedMirrored.length);
    expect(first.userLatencyDeltaMs).toBe(0);
    expect(first.mirrorMode).toBe("async_shadow_mirror");
    expect(first.degradedFallback).toBe(false);
    expect(first.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it("throws when sampleRatePct exceeds 5 or is below 0.01", () => {
    expect(() =>
      planShadowModelMirror(
        { ...baseInput, sampleRatePct: 5.01 },
        signingSecret,
      ),
    ).toThrow("Invalid shadow sampleRatePct: must be between 0.01 and 5");

    expect(() =>
      planShadowModelMirror(
        { ...baseInput, sampleRatePct: 0.009 },
        signingSecret,
      ),
    ).toThrow("Invalid shadow sampleRatePct: must be between 0.01 and 5");

    expect(() =>
      planShadowModelMirror(
        { ...baseInput, sampleRatePct: Number.NaN },
        signingSecret,
      ),
    ).toThrow("Invalid shadow sampleRatePct: must be between 0.01 and 5");
  });

  it("throws when requestIds is empty", () => {
    expect(() =>
      planShadowModelMirror({ ...baseInput, requestIds: [] }, signingSecret),
    ).toThrow("Invalid requestIds: must be a non-empty array");
  });

  it("bypasses mirroring completely in degraded mode", () => {
    const result = planShadowModelMirror(baseInput, signingSecret, true);

    expect(result.evaluatedCount).toBe(requestIds.length);
    expect(result.mirroredCount).toBe(0);
    expect(result.mirroredRequestIds).toEqual([]);
    expect(result.userLatencyDeltaMs).toBe(0);
    expect(result.mirrorMode).toBe("bypass_disabled_fallback");
    expect(result.degradedFallback).toBe(true);
  });

  it("produces verifiable HMAC-SHA256 signatures using signingSecret", () => {
    const result = planShadowModelMirror(baseInput, signingSecret);

    const expectedSignature = createHmac("sha256", signingSecret)
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    const otherSecretResult = planShadowModelMirror(
      baseInput,
      "different-signing-secret",
    );

    expect(result.mirrorSignature).toMatch(/^[a-f0-9]{64}$/);
    expect(result.mirrorSignature).toBe(expectedSignature);
    expect(result.mirrorSignature).not.toBe(otherSecretResult.mirrorSignature);
    expect(result.auditChecksum).toBe(otherSecretResult.auditChecksum);
  });
});
