import { createHash, createHmac } from "node:crypto";
import {
  EdgeBanditWasmInput,
  inferEdgeBanditArm,
} from "../../src/services/growth2/r16F54EdgeBanditWasmEngine";

const TEST_SIGNING_SECRET = "test-edge-bandit-hmac-secret-key";

function buildBaseInput(
  overrides: Partial<EdgeBanditWasmInput> = {},
): EdgeBanditWasmInput {
  return {
    tenantId: "tenant-growth2",
    workerId: "edge-worker-iad-01",
    weightAgeSec: 12,
    contextVector: [0.5, 1.5, -0.5],
    arms: [
      { armId: "control", bias: 0.2, weights: [0.1, 0.1, 0.1] },
      { armId: "variant-a", bias: 0.1, weights: [1.0, 2.0, -1.0] },
      { armId: "variant-b", bias: 0.4, weights: [0.5, 0.5, 0.5] },
    ],
    ...overrides,
  };
}

describe("r16F54EdgeBanditWasmEngine", () => {
  it("picks the highest dot-product arm with weightsFreshSlaMet and sub8msSlaMet true", () => {
    const input = buildBaseInput();
    const result = inferEdgeBanditArm(input, TEST_SIGNING_SECRET);

    // control: 0.2 + 0.05 + 0.15 - 0.05 = 0.35
    // variant-a: 0.1 + 0.5 + 3.0 + 0.5 = 4.1
    // variant-b: 0.4 + 0.25 + 0.75 - 0.25 = 1.15
    expect(result.workerId).toBe(input.workerId);
    expect(result.selectedArmId).toBe("variant-a");
    expect(result.winningScore).toBeCloseTo(4.1, 10);
    expect(result.weightsFreshSlaMet).toBe(true);
    expect(result.inferenceLatencyMs).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(result.inferenceLatencyMs)).toBe(true);
    expect(result.sub8msSlaMet).toBe(true);
    expect(result.inferenceMode).toBe("wasm_linear_dot_product");
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.edgeSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("throws when arm weights dimension does not match contextVector", () => {
    const input = buildBaseInput({
      arms: [{ armId: "control", bias: 0.1, weights: [0.2, 0.3] }],
    });

    expect(() => inferEdgeBanditArm(input, TEST_SIGNING_SECRET)).toThrow(
      "Invalid edge bandit dimensions",
    );
  });

  it("throws when contextVector or arms is empty", () => {
    expect(() =>
      inferEdgeBanditArm(
        buildBaseInput({ contextVector: [] }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid edge bandit dimensions");

    expect(() =>
      inferEdgeBanditArm(buildBaseInput({ arms: [] }), TEST_SIGNING_SECRET),
    ).toThrow("Invalid edge bandit dimensions");
  });

  it("flags weightsFreshSlaMet as false when weightAgeSec > 60", () => {
    const result = inferEdgeBanditArm(
      buildBaseInput({ weightAgeSec: 61 }),
      TEST_SIGNING_SECRET,
    );

    expect(result.weightsFreshSlaMet).toBe(false);
    expect(result.selectedArmId).toBe("variant-a");
    expect(result.inferenceMode).toBe("wasm_linear_dot_product");
  });

  it("uses static_control_fallback with arms[0] when degraded is true", () => {
    const input = buildBaseInput();
    const result = inferEdgeBanditArm(input, TEST_SIGNING_SECRET, true);

    expect(result.selectedArmId).toBe(input.arms[0].armId);
    expect(result.winningScore).toBe(input.arms[0].bias);
    expect(result.inferenceMode).toBe("static_control_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.weightsFreshSlaMet).toBe(true);
  });

  it("produces verifiable SHA-256 auditChecksum and HMAC-SHA256 edgeSignature", () => {
    const input = buildBaseInput();
    const result = inferEdgeBanditArm(input, TEST_SIGNING_SECRET);

    const expectedPayload = JSON.stringify({
      tenantId: input.tenantId,
      workerId: input.workerId,
      selectedArmId: result.selectedArmId,
      winningScore: result.winningScore,
      weightAgeSec: input.weightAgeSec,
      weightsFreshSlaMet: result.weightsFreshSlaMet,
      inferenceMode: result.inferenceMode,
      degradedFallback: result.degradedFallback,
    });
    const expectedChecksum = createHash("sha256")
      .update(expectedPayload)
      .digest("hex");
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(expectedChecksum)
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.edgeSignature).toBe(expectedSignature);

    const wrongKeySignature = createHmac("sha256", "different-secret")
      .update(expectedChecksum)
      .digest("hex");
    expect(result.edgeSignature).not.toBe(wrongKeySignature);
  });
});
