import { createHash, createHmac } from "node:crypto";
import {
  evaluateSdkConformance,
  type SdkConformanceInput,
} from "../../src/services/growth2/r16F62SdkConformanceEngine";

function expectedCanonicalBucket(seed: string, hashKey: string): number {
  const hex = createHash("sha256")
    .update(`${seed}:${hashKey}`, "utf8")
    .digest("hex");
  return Number(((parseInt(hex.slice(0, 8), 16) % 10000) / 10000).toFixed(4));
}

describe("R16-F62 Deterministic Cross-Platform SDK Conformance Engine", () => {
  const signingSecret = "test-signing-secret-value";
  const seed = "exp-seed-2026";

  it("passes release gate when all SDK buckets match canonical SHA-256 buckets", () => {
    const bucketA = expectedCanonicalBucket(seed, "user-1");
    const bucketB = expectedCanonicalBucket(seed, "user-2");

    const input: SdkConformanceInput = {
      tenantId: "tenant-alpha",
      seed,
      vectors: [
        {
          vectorId: "v1",
          hashKey: "user-1",
          sdkBuckets: [
            { sdkName: "js", reportedBucket: bucketA },
            { sdkName: "python", reportedBucket: bucketA },
          ],
        },
        {
          vectorId: "v2",
          hashKey: "user-2",
          sdkBuckets: [
            { sdkName: "js", reportedBucket: bucketB },
            { sdkName: "go", reportedBucket: bucketB },
          ],
        },
      ],
    };

    const result = evaluateSdkConformance(input, signingSecret);

    expect(result.seed).toBe(seed);
    expect(result.vectorCount).toBe(2);
    expect(result.matchRatePct).toBe(100);
    expect(result.driftedSdks).toEqual([]);
    expect(result.releaseGatePassed).toBe(true);
    expect(result.conformanceMode).toBe("cross_sdk_sha256_gate");
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.conformanceSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("fails release gate and lists unique driftedSdks when an SDK diverges beyond tolerance", () => {
    const bucketA = expectedCanonicalBucket(seed, "user-1");
    const bucketB = expectedCanonicalBucket(seed, "user-2");
    const driftedBucketA = bucketA <= 0.5 ? bucketA + 0.05 : bucketA - 0.05;
    const driftedBucketB = bucketB <= 0.5 ? bucketB + 0.05 : bucketB - 0.05;

    const input: SdkConformanceInput = {
      tenantId: "tenant-beta",
      seed,
      vectors: [
        {
          vectorId: "v1",
          hashKey: "user-1",
          sdkBuckets: [
            { sdkName: "js", reportedBucket: bucketA },
            { sdkName: "ruby", reportedBucket: driftedBucketA },
          ],
        },
        {
          vectorId: "v2",
          hashKey: "user-2",
          sdkBuckets: [
            { sdkName: "js", reportedBucket: bucketB },
            { sdkName: "ruby", reportedBucket: driftedBucketB },
          ],
        },
      ],
    };

    const result = evaluateSdkConformance(input, signingSecret);

    expect(result.matchRatePct).toBe(50);
    expect(result.driftedSdks).toEqual(["ruby"]);
    expect(result.releaseGatePassed).toBe(false);
    expect(result.conformanceMode).toBe("cross_sdk_sha256_gate");
    expect(result.degradedFallback).toBe(false);
  });

  it("throws on invalid bucket values outside [0, 1] and empty inputs", () => {
    const invalidBucketInput: SdkConformanceInput = {
      tenantId: "tenant-gamma",
      seed,
      vectors: [
        {
          vectorId: "v1",
          hashKey: "user-1",
          sdkBuckets: [{ sdkName: "js", reportedBucket: 1.5 }],
        },
      ],
    };

    expect(() =>
      evaluateSdkConformance(invalidBucketInput, signingSecret),
    ).toThrow("Invalid SDK conformance inputs");

    const emptySeedInput: SdkConformanceInput = {
      tenantId: "tenant-gamma",
      seed: "   ",
      vectors: [
        {
          vectorId: "v1",
          hashKey: "user-1",
          sdkBuckets: [{ sdkName: "js", reportedBucket: 0.5 }],
        },
      ],
    };

    expect(() => evaluateSdkConformance(emptySeedInput, signingSecret)).toThrow(
      "Invalid SDK conformance inputs",
    );

    const emptyVectorsInput: SdkConformanceInput = {
      tenantId: "tenant-gamma",
      seed,
      vectors: [],
    };

    expect(() =>
      evaluateSdkConformance(emptyVectorsInput, signingSecret),
    ).toThrow("Invalid SDK conformance inputs");
  });

  it("uses canonical_only_fallback and passes gate when degraded is true", () => {
    const bucketA = expectedCanonicalBucket(seed, "user-1");
    const heavilyDrifted = bucketA <= 0.5 ? bucketA + 0.4 : bucketA - 0.4;

    const input: SdkConformanceInput = {
      tenantId: "tenant-delta",
      seed,
      vectors: [
        {
          vectorId: "v1",
          hashKey: "user-1",
          sdkBuckets: [
            { sdkName: "legacy-sdk", reportedBucket: heavilyDrifted },
          ],
        },
      ],
    };

    const result = evaluateSdkConformance(input, signingSecret, true);

    expect(result.driftedSdks).toEqual([]);
    expect(result.matchRatePct).toBe(100);
    expect(result.releaseGatePassed).toBe(true);
    expect(result.conformanceMode).toBe("canonical_only_fallback");
    expect(result.degradedFallback).toBe(true);
  });

  it("produces a verifiable HMAC-SHA256 conformanceSignature over auditChecksum", () => {
    const bucketA = expectedCanonicalBucket(seed, "user-1");

    const input: SdkConformanceInput = {
      tenantId: "tenant-epsilon",
      seed,
      vectors: [
        {
          vectorId: "v1",
          hashKey: "user-1",
          sdkBuckets: [{ sdkName: "js", reportedBucket: bucketA }],
        },
      ],
    };

    const result = evaluateSdkConformance(input, signingSecret);
    const expectedHmac = createHmac("sha256", signingSecret)
      .update(result.auditChecksum, "utf8")
      .digest("hex");
    const wrongSecretHmac = createHmac("sha256", "different-secret")
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.conformanceSignature).toBe(expectedHmac);
    expect(result.conformanceSignature).not.toBe(wrongSecretHmac);
  });
});
