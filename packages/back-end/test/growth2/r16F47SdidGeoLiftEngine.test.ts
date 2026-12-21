import { createHash, createHmac } from "node:crypto";
import {
  computeSdidGeoLift,
  type SdidGeoLiftInput,
} from "../../src/services/growth2/r16F47SdidGeoLiftEngine";

const TEST_SIGNING_SECRET = "test-geo-lift-signing-secret-r16f47";

function buildValidInput(
  overrides: Partial<SdidGeoLiftInput> = {},
): SdidGeoLiftInput {
  return {
    tenantId: "tenant-acme-01",
    treatedRegion: "US-CA",
    prePeriodTreated: [100, 102, 101, 103, 99, 100, 102, 101],
    prePeriodSynthetic: [100, 101, 101, 102, 100, 100, 101, 101],
    postPeriodTreated: [120, 122, 124, 126],
    postPeriodSynthetic: [105, 106, 107, 108],
    ...overrides,
  };
}

describe("r16F47SdidGeoLiftEngine", () => {
  it("recovers exact SDID lift and meets < 2% RMSE SLA for 8+ week pre-period", () => {
    const input = buildValidInput();
    const result = computeSdidGeoLift(input, TEST_SIGNING_SECRET);

    expect(result.estimatorMode).toBe("synthetic_diff_in_diff");
    expect(result.degradedFallback).toBe(false);
    expect(result.prePeriodWeeks).toBe(8);
    expect(result.postPeriodWeeks).toBe(4);
    expect(result.meanTreatedPre).toBe(101);
    expect(result.meanSynthPre).toBe(100.75);
    expect(result.meanTreatedPost).toBe(123);
    expect(result.meanSynthPost).toBe(106.5);
    // (123 - 101) - (106.5 - 100.75) = 22 - 5.75 = 16.25
    expect(result.attLift).toBe(16.25);
    expect(result.prePeriodRmsePct).toBeLessThan(2);
    expect(result.prePeriodFitSlaMet).toBe(true);
  });

  it("throws Invalid pre-period history when pre-period has fewer than 8 weeks", () => {
    const input = buildValidInput({
      prePeriodTreated: [100, 101, 102, 103, 104, 105, 106],
      prePeriodSynthetic: [100, 101, 102, 103, 104, 105, 106],
    });

    expect(() => computeSdidGeoLift(input, TEST_SIGNING_SECRET)).toThrow(
      "Invalid pre-period history",
    );
  });

  it("throws when pre-period or post-period series lengths mismatch", () => {
    const mismatchedPre = buildValidInput({
      prePeriodSynthetic: [100, 101, 101, 102, 100, 100, 101],
    });
    expect(() =>
      computeSdidGeoLift(mismatchedPre, TEST_SIGNING_SECRET),
    ).toThrow("Pre-period series length mismatch");

    const mismatchedPost = buildValidInput({
      postPeriodSynthetic: [105, 106, 107],
    });
    expect(() =>
      computeSdidGeoLift(mismatchedPost, TEST_SIGNING_SECRET),
    ).toThrow("Post-period series length mismatch");

    const emptyPost = buildValidInput({
      postPeriodTreated: [],
      postPeriodSynthetic: [],
    });
    expect(() => computeSdidGeoLift(emptyPost, TEST_SIGNING_SECRET)).toThrow(
      "Post-period treated series must be non-empty",
    );
  });

  it("uses naive_pre_post_fallback when degraded mode is enabled", () => {
    const input = buildValidInput();
    const result = computeSdidGeoLift(input, TEST_SIGNING_SECRET, true);

    expect(result.estimatorMode).toBe("naive_pre_post_fallback");
    expect(result.degradedFallback).toBe(true);
    // 123 - 101 = 22
    expect(result.attLift).toBe(22);
  });

  it("produces verifiable SHA-256 auditChecksum and HMAC-SHA256 geoLiftSignature", () => {
    const input = buildValidInput();
    const result = computeSdidGeoLift(input, TEST_SIGNING_SECRET);

    const expectedPayload = JSON.stringify({
      tenantId: result.tenantId,
      treatedRegion: result.treatedRegion,
      estimatorMode: result.estimatorMode,
      degradedFallback: result.degradedFallback,
      prePeriodWeeks: result.prePeriodWeeks,
      postPeriodWeeks: result.postPeriodWeeks,
      meanTreatedPre: Number(result.meanTreatedPre.toFixed(6)),
      meanSynthPre: Number(result.meanSynthPre.toFixed(6)),
      meanTreatedPost: Number(result.meanTreatedPost.toFixed(6)),
      meanSynthPost: Number(result.meanSynthPost.toFixed(6)),
      prePeriodRmsePct: result.prePeriodRmsePct,
      prePeriodFitSlaMet: result.prePeriodFitSlaMet,
      attLift: result.attLift,
    });

    const expectedChecksum = createHash("sha256")
      .update(expectedPayload)
      .digest("hex");
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(expectedPayload)
      .digest("hex");

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.geoLiftSignature).toMatch(/^[a-f0-9]{64}$/);
    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.geoLiftSignature).toBe(expectedSignature);

    const otherSecretResult = computeSdidGeoLift(
      input,
      "different-signing-secret",
    );
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.geoLiftSignature).not.toBe(
      result.geoLiftSignature,
    );
  });
});
