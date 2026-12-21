import { createHmac } from "node:crypto";
import {
  evaluateLlmJudgeMatrix,
  LlmJudgeMatrixInput,
} from "../../src/services/growth2/r16F55LlmJudgeEvalMatrixEngine";

describe("r16F55LlmJudgeEvalMatrixEngine", () => {
  const testSecret = "test-signing-secret-r16-f55";

  it("neutralizes position-biased pairs to TIE and computes exact calibratedWinRateB and positionConsistencyPct", () => {
    const input: LlmJudgeMatrixInput = {
      tenantId: "tenant-alpha",
      rubricKey: "rubric-v38-accuracy",
      dlpScrubbed: true,
      pairs: [
        { pairId: "p1", forwardWinner: "B", swappedWinner: "B" }, // consistent -> B
        { pairId: "p2", forwardWinner: "A", swappedWinner: "A" }, // consistent -> A
        { pairId: "p3", forwardWinner: "B", swappedWinner: "A" }, // biased -> TIE
        { pairId: "p4", forwardWinner: "TIE", swappedWinner: "TIE" }, // consistent -> TIE
        { pairId: "p5", forwardWinner: "A", swappedWinner: "B" }, // biased -> TIE
      ],
    };

    const result = evaluateLlmJudgeMatrix(input, testSecret);

    expect(result.rubricKey).toBe("rubric-v38-accuracy");
    expect(result.totalPairs).toBe(5);
    expect(result.consistentPairs).toBe(3);
    expect(result.positionBiasedPairs).toBe(2);
    expect(result.positionConsistencyPct).toBe(60);
    expect(result.winsA).toBe(1);
    expect(result.winsB).toBe(1);
    expect(result.ties).toBe(3);
    expect(result.calibratedWinRateB).toBe(0.5);
    expect(result.evalMode).toBe("position_swap_calibrated");
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.matrixSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("computes fractional calibratedWinRateB and positionConsistencyPct accurately", () => {
    const input: LlmJudgeMatrixInput = {
      tenantId: "tenant-beta",
      rubricKey: "rubric-v38-conciseness",
      dlpScrubbed: true,
      pairs: [
        { pairId: "p1", forwardWinner: "B", swappedWinner: "B" }, // consistent -> B
        { pairId: "p2", forwardWinner: "B", swappedWinner: "B" }, // consistent -> B
        { pairId: "p3", forwardWinner: "B", swappedWinner: "A" }, // biased -> TIE
      ],
    };

    const result = evaluateLlmJudgeMatrix(input, testSecret);

    expect(result.consistentPairs).toBe(2);
    expect(result.positionBiasedPairs).toBe(1);
    expect(result.positionConsistencyPct).toBe(66.67);
    expect(result.winsA).toBe(0);
    expect(result.winsB).toBe(2);
    expect(result.ties).toBe(1);
    expect(result.calibratedWinRateB).toBe(0.833333);
  });

  it("throws when dlpScrubbed is false and not in degraded mode", () => {
    const input: LlmJudgeMatrixInput = {
      tenantId: "tenant-alpha",
      rubricKey: "rubric-v38-safety",
      dlpScrubbed: false,
      pairs: [{ pairId: "p1", forwardWinner: "B", swappedWinner: "B" }],
    };

    expect(() => evaluateLlmJudgeMatrix(input, testSecret)).toThrow(
      "Invalid trace hygiene: dlpScrubbed must be true",
    );
  });

  it("throws when eval pairs are empty", () => {
    const input: LlmJudgeMatrixInput = {
      tenantId: "tenant-alpha",
      rubricKey: "rubric-v38-empty",
      dlpScrubbed: true,
      pairs: [],
    };

    expect(() => evaluateLlmJudgeMatrix(input, testSecret)).toThrow(
      "Invalid eval pairs",
    );
  });

  it("uses forward_only_fallback and allows dlpScrubbed=false in degraded mode", () => {
    const input: LlmJudgeMatrixInput = {
      tenantId: "tenant-gamma",
      rubricKey: "rubric-v38-degraded",
      dlpScrubbed: false,
      pairs: [
        { pairId: "p1", forwardWinner: "B", swappedWinner: "A" }, // forward B
        { pairId: "p2", forwardWinner: "B", swappedWinner: "B" }, // forward B
        { pairId: "p3", forwardWinner: "A", swappedWinner: "B" }, // forward A
        { pairId: "p4", forwardWinner: "TIE", swappedWinner: "A" }, // forward TIE
      ],
    };

    const result = evaluateLlmJudgeMatrix(input, testSecret, true);

    expect(result.evalMode).toBe("forward_only_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.totalPairs).toBe(4);
    expect(result.consistentPairs).toBe(1);
    expect(result.positionBiasedPairs).toBe(3);
    expect(result.positionConsistencyPct).toBe(25);
    expect(result.winsA).toBe(1);
    expect(result.winsB).toBe(2);
    expect(result.ties).toBe(1);
    expect(result.calibratedWinRateB).toBe(0.625);
  });

  it("produces a verifiable HMAC-SHA256 matrixSignature matching auditChecksum", () => {
    const input: LlmJudgeMatrixInput = {
      tenantId: "tenant-crypto",
      rubricKey: "rubric-v38-sig",
      dlpScrubbed: true,
      pairs: [
        { pairId: "p1", forwardWinner: "B", swappedWinner: "B" },
        { pairId: "p2", forwardWinner: "A", swappedWinner: "A" },
      ],
    };

    const result = evaluateLlmJudgeMatrix(input, testSecret);
    const expectedSignature = createHmac("sha256", testSecret)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.matrixSignature).toBe(expectedSignature);

    const otherResult = evaluateLlmJudgeMatrix(input, "different-secret");
    expect(otherResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherResult.matrixSignature).not.toBe(result.matrixSignature);
  });
});
