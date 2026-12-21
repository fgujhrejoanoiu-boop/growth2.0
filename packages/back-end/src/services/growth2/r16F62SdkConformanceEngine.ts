import { createHash, createHmac } from "node:crypto";

export type ConformanceMode =
  | "cross_sdk_sha256_gate"
  | "canonical_only_fallback";

export interface SdkBucketReport {
  readonly sdkName: string;
  readonly reportedBucket: number;
}

export interface SdkConformanceVector {
  readonly vectorId: string;
  readonly hashKey: string;
  readonly sdkBuckets: ReadonlyArray<SdkBucketReport>;
}

export interface SdkConformanceInput {
  readonly tenantId: string;
  readonly seed: string;
  readonly vectors: ReadonlyArray<SdkConformanceVector>;
}

export interface SdkConformanceOutput {
  readonly seed: string;
  readonly vectorCount: number;
  readonly matchRatePct: number;
  readonly driftedSdks: string[];
  readonly releaseGatePassed: boolean;
  readonly conformanceMode: ConformanceMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly conformanceSignature: string;
}

const BUCKET_TOLERANCE = 0.0001;
const FLOAT_EPSILON = 1e-12;

function computeCanonicalBucket(seed: string, hashKey: string): number {
  const hex = createHash("sha256")
    .update(`${seed}:${hashKey}`, "utf8")
    .digest("hex");
  return Number(((parseInt(hex.slice(0, 8), 16) % 10000) / 10000).toFixed(4));
}

function validateInputs(
  input: SdkConformanceInput,
  signingSecret: string,
): void {
  if (
    typeof input.seed !== "string" ||
    input.seed.trim().length === 0 ||
    !Array.isArray(input.vectors) ||
    input.vectors.length === 0 ||
    typeof signingSecret !== "string" ||
    signingSecret.trim().length === 0
  ) {
    throw new Error(
      "Invalid SDK conformance inputs: seed, vectors, and signingSecret must be non-empty",
    );
  }

  for (const vector of input.vectors) {
    for (const sdk of vector.sdkBuckets) {
      if (
        typeof sdk.reportedBucket !== "number" ||
        !Number.isFinite(sdk.reportedBucket) ||
        sdk.reportedBucket < 0 ||
        sdk.reportedBucket > 1
      ) {
        throw new Error(
          `Invalid SDK conformance inputs: reportedBucket for sdk "${sdk.sdkName}" in vector "${vector.vectorId}" must be within [0, 1]`,
        );
      }
    }
  }
}

export function evaluateSdkConformance(
  input: SdkConformanceInput,
  signingSecret: string,
  degraded = false,
): SdkConformanceOutput {
  validateInputs(input, signingSecret);

  const canonicalBuckets = input.vectors.map((vector) => ({
    vectorId: vector.vectorId,
    canonicalBucket: computeCanonicalBucket(input.seed, vector.hashKey),
  }));

  let driftedSdks: string[] = [];
  let matchRatePct = 100;
  let releaseGatePassed = true;
  let conformanceMode: ConformanceMode = "canonical_only_fallback";
  let degradedFallback = true;

  if (!degraded) {
    let totalComparisons = 0;
    let matchedComparisons = 0;
    const driftedSet = new Set<string>();

    for (let i = 0; i < input.vectors.length; i++) {
      const vector = input.vectors[i];
      const { canonicalBucket } = canonicalBuckets[i];

      for (const sdk of vector.sdkBuckets) {
        totalComparisons += 1;
        const delta = Math.abs(sdk.reportedBucket - canonicalBucket);
        if (delta <= BUCKET_TOLERANCE + FLOAT_EPSILON) {
          matchedComparisons += 1;
        } else {
          driftedSet.add(sdk.sdkName);
        }
      }
    }

    driftedSdks = Array.from(driftedSet).sort();
    matchRatePct = Number(
      ((matchedComparisons / Math.max(totalComparisons, 1)) * 100).toFixed(2),
    );
    releaseGatePassed = driftedSdks.length === 0;
    conformanceMode = "cross_sdk_sha256_gate";
    degradedFallback = false;
  }

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    seed: input.seed,
    vectorCount: input.vectors.length,
    matchRatePct,
    driftedSdks,
    releaseGatePassed,
    conformanceMode,
    degradedFallback,
    canonicalBuckets,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");

  const conformanceSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    seed: input.seed,
    vectorCount: input.vectors.length,
    matchRatePct,
    driftedSdks,
    releaseGatePassed,
    conformanceMode,
    degradedFallback,
    auditChecksum,
    conformanceSignature,
  };
}
