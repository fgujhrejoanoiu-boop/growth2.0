import { createHash, createHmac } from "node:crypto";
import {
  evaluateFeatureFlagRollout,
  type FeatureFlagRolloutInput,
} from "../../src/services/growth2/r16F25FeatureFlagRolloutEngine";

const TEST_SIGNING_SECRET = "test-only-hmac-secret-key-r16-f25";

function createBaseInput(
  overrides: Partial<FeatureFlagRolloutInput> = {},
): FeatureFlagRolloutInput {
  return {
    tenantId: "tenant-acme",
    flagKey: "checkout_v2",
    salt: "salt-2026-q4",
    subjectKey: "user-42",
    killSwitchActive: false,
    defaultVariation: "control",
    rolloutPct: 100,
    variations: [
      { key: "treatment_a", weightPct: 50 },
      { key: "treatment_b", weightPct: 50 },
    ],
    ...overrides,
  };
}

describe("r16F25FeatureFlagRolloutEngine", () => {
  it("produces deterministic sticky bucketing across repeated calls", () => {
    const input = createBaseInput();

    const first = evaluateFeatureFlagRollout(input, TEST_SIGNING_SECRET);
    const second = evaluateFeatureFlagRollout(input, TEST_SIGNING_SECRET);

    const expectedBucket = Number(
      (
        (createHash("sha256")
          .update(
            `${input.tenantId}:${input.flagKey}:${input.salt}:${input.subjectKey}`,
          )
          .digest()
          .readUInt32BE(0) /
          0x100000000) *
        100
      ).toFixed(4),
    );

    expect(first).toEqual(second);
    expect(first.bucket).toBe(expectedBucket);
    expect(first.bucket).toBeGreaterThanOrEqual(0);
    expect(first.bucket).toBeLessThan(100);
    expect(first.reason).toBe("sticky_bucket");
    expect(first.degradedFallback).toBe(false);
  });

  it("forces defaultVariation with kill_switch overriding allowlist and rollout", () => {
    const input = createBaseInput({
      killSwitchActive: true,
      allowlist: ["user-42"],
      rolloutPct: 100,
    });

    const result = evaluateFeatureFlagRollout(input, TEST_SIGNING_SECRET);

    expect(result.assignedVariation).toBe("control");
    expect(result.reason).toBe("kill_switch");
    expect(result.degradedFallback).toBe(false);
  });

  it("forces defaultVariation with blocklist overriding allowlist and rollout", () => {
    const input = createBaseInput({
      killSwitchActive: false,
      blocklist: ["user-42"],
      allowlist: ["user-42"],
      rolloutPct: 100,
    });

    const result = evaluateFeatureFlagRollout(input, TEST_SIGNING_SECRET);

    expect(result.assignedVariation).toBe("control");
    expect(result.reason).toBe("blocklist");
    expect(result.degradedFallback).toBe(false);
  });

  it("forces first variation for allowlisted subjects even when rolloutPct is 0", () => {
    const input = createBaseInput({
      allowlist: ["user-42"],
      rolloutPct: 0,
    });

    const result = evaluateFeatureFlagRollout(input, TEST_SIGNING_SECRET);

    expect(result.assignedVariation).toBe("treatment_a");
    expect(result.reason).toBe("allowlist");
    expect(result.degradedFallback).toBe(false);
  });

  it("assigns defaultVariation with outside_rollout when bucket >= rolloutPct", () => {
    const input = createBaseInput({
      rolloutPct: 0,
    });

    const result = evaluateFeatureFlagRollout(input, TEST_SIGNING_SECRET);

    expect(result.assignedVariation).toBe("control");
    expect(result.reason).toBe("outside_rollout");
    expect(result.degradedFallback).toBe(false);
  });

  it("throws when variation weights do not sum to 100 within tolerance", () => {
    const input = createBaseInput({
      variations: [
        { key: "treatment_a", weightPct: 60 },
        { key: "treatment_b", weightPct: 30 },
      ],
    });

    expect(() =>
      evaluateFeatureFlagRollout(input, TEST_SIGNING_SECRET),
    ).toThrow("Invalid variation weights");
  });

  it("forces degraded_safe_default in degraded mode even with allowlist and kill-switch", () => {
    const input = createBaseInput({
      killSwitchActive: true,
      allowlist: ["user-42"],
      rolloutPct: 100,
    });

    const result = evaluateFeatureFlagRollout(input, TEST_SIGNING_SECRET, true);

    expect(result.assignedVariation).toBe("control");
    expect(result.reason).toBe("degraded_safe_default");
    expect(result.degradedFallback).toBe(true);
  });

  it("computes verifiable SHA-256 auditChecksum and HMAC-SHA256 assignmentSignature", () => {
    const input = createBaseInput();
    const result = evaluateFeatureFlagRollout(input, TEST_SIGNING_SECRET);

    const expectedPayload = JSON.stringify({
      tenantId: result.tenantId,
      flagKey: result.flagKey,
      salt: input.salt,
      subjectKey: result.subjectKey,
      assignedVariation: result.assignedVariation,
      reason: result.reason,
      bucket: result.bucket,
      rolloutPct: result.rolloutPct,
      degradedFallback: result.degradedFallback,
    });

    const expectedChecksum = createHash("sha256")
      .update(expectedPayload)
      .digest("hex");
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(expectedPayload)
      .digest("hex");
    const wrongSignature = createHmac("sha256", "wrong-secret")
      .update(expectedPayload)
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.assignmentSignature).toBe(expectedSignature);
    expect(result.assignmentSignature).not.toBe(wrongSignature);
  });
});
