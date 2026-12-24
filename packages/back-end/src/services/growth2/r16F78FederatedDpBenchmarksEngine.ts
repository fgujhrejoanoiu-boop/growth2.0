import { createHash, randomBytes } from "node:crypto";
import { Growth2DomainError } from "back-end/src/services/growth2ProdRuntime";

export const MIN_K_ANONYMITY_COHORTS = 50;
export const MAX_EPSILON_BUDGET = 2.0;

export type FederatedDpReleaseStatus =
  | "PUBLISHED_DP_BENCHMARK"
  | "SUPPRESSED_K_ANONYMITY"
  | "BLOCKED_PRIVACY_BUDGET";

export interface FederatedDpBenchmarkInput {
  readonly tenantId: string;
  readonly benchmarkName: string;
  readonly industryVertical: string;
  readonly optInOrgCount: number;
  readonly rawMeanWinRate: number;
  readonly rawMedianMdePct: number;
  readonly epsilon: number;
  readonly sensitivity: number;
  readonly deterministicSeed?: string;
}

export interface FederatedDpBenchmarkResult {
  readonly benchmarkName: string;
  readonly industryVertical: string;
  readonly optInOrgCount: number;
  readonly kAnonymitySatisfied: boolean;
  readonly privacyBudgetSatisfied: boolean;
  readonly epsilon: number;
  readonly laplaceScale: number;
  readonly noisyWinRate: number | null;
  readonly noisyMedianMdePct: number | null;
  readonly releaseStatus: FederatedDpReleaseStatus;
  readonly attestationHash: string;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function bytesToUniformOpenHalf(bytes: Buffer): number {
  const rawUint = bytes.readBigUInt64BE(0);
  // Shift to 53 bits of IEEE-754 mantissa precision and add 0.5 to avoid 0 or 1 endpoints.
  const unit = (Number(rawUint >> 11n) + 0.5) / 2 ** 53;
  return unit - 0.5;
}

function drawLaplaceNoise(
  scale: number,
  deterministicSeed: string | undefined,
  channel: "win" | "mde",
): number {
  const entropy = deterministicSeed
    ? createHash("sha256")
        .update(`${deterministicSeed}:${channel}`)
        .digest()
        .subarray(0, 8)
    : randomBytes(8);
  const u = bytesToUniformOpenHalf(entropy);
  const inner = Math.max(Number.EPSILON, 1 - 2 * Math.abs(u));
  return -scale * Math.sign(u) * Math.log(inner);
}

function computeAttestationHash(payload: {
  benchmarkName: string;
  industryVertical: string;
  optInOrgCount: number;
  epsilon: number;
  releaseStatus: FederatedDpReleaseStatus;
  noisyWinRate: number | null;
  noisyMedianMdePct: number | null;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        benchmarkName: payload.benchmarkName,
        industryVertical: payload.industryVertical,
        optInOrgCount: payload.optInOrgCount,
        epsilon: payload.epsilon,
        releaseStatus: payload.releaseStatus,
        noisyWinRate: payload.noisyWinRate,
        noisyMedianMdePct: payload.noisyMedianMdePct,
      }),
    )
    .digest("hex");
}

function validateInput(input: FederatedDpBenchmarkInput): void {
  if (!Number.isFinite(input.epsilon) || input.epsilon <= 0) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "epsilon must be a finite number > 0",
    );
  }
  if (!Number.isFinite(input.sensitivity) || input.sensitivity <= 0) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "sensitivity must be a finite number > 0",
    );
  }
  if (!Number.isFinite(input.optInOrgCount) || input.optInOrgCount < 0) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "optInOrgCount must be a finite number >= 0",
    );
  }
  if (
    !Number.isFinite(input.rawMeanWinRate) ||
    input.rawMeanWinRate < 0 ||
    input.rawMeanWinRate > 1
  ) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "rawMeanWinRate must be a finite number within [0, 1]",
    );
  }
  if (!Number.isFinite(input.rawMedianMdePct) || input.rawMedianMdePct < 0) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "rawMedianMdePct must be a finite number >= 0",
    );
  }
}

export function computeFederatedDpBenchmark(
  input: FederatedDpBenchmarkInput,
): FederatedDpBenchmarkResult {
  validateInput(input);

  const kAnonymitySatisfied = input.optInOrgCount >= MIN_K_ANONYMITY_COHORTS;
  const privacyBudgetSatisfied = input.epsilon <= MAX_EPSILON_BUDGET;
  const laplaceScale = input.sensitivity / input.epsilon;

  if (!privacyBudgetSatisfied) {
    const releaseStatus: FederatedDpReleaseStatus = "BLOCKED_PRIVACY_BUDGET";
    return {
      benchmarkName: input.benchmarkName,
      industryVertical: input.industryVertical,
      optInOrgCount: input.optInOrgCount,
      kAnonymitySatisfied,
      privacyBudgetSatisfied: false,
      epsilon: input.epsilon,
      laplaceScale,
      noisyWinRate: null,
      noisyMedianMdePct: null,
      releaseStatus,
      attestationHash: computeAttestationHash({
        benchmarkName: input.benchmarkName,
        industryVertical: input.industryVertical,
        optInOrgCount: input.optInOrgCount,
        epsilon: input.epsilon,
        releaseStatus,
        noisyWinRate: null,
        noisyMedianMdePct: null,
      }),
    };
  }

  if (!kAnonymitySatisfied) {
    const releaseStatus: FederatedDpReleaseStatus = "SUPPRESSED_K_ANONYMITY";
    return {
      benchmarkName: input.benchmarkName,
      industryVertical: input.industryVertical,
      optInOrgCount: input.optInOrgCount,
      kAnonymitySatisfied: false,
      privacyBudgetSatisfied: true,
      epsilon: input.epsilon,
      laplaceScale,
      noisyWinRate: null,
      noisyMedianMdePct: null,
      releaseStatus,
      attestationHash: computeAttestationHash({
        benchmarkName: input.benchmarkName,
        industryVertical: input.industryVertical,
        optInOrgCount: input.optInOrgCount,
        epsilon: input.epsilon,
        releaseStatus,
        noisyWinRate: null,
        noisyMedianMdePct: null,
      }),
    };
  }

  const winNoise = drawLaplaceNoise(
    laplaceScale,
    input.deterministicSeed,
    "win",
  );
  const mdeNoise = drawLaplaceNoise(
    laplaceScale,
    input.deterministicSeed,
    "mde",
  );

  const noisyWinRate = round4(clamp(input.rawMeanWinRate + winNoise, 0, 1));
  const noisyMedianMdePct = round4(
    clamp(input.rawMedianMdePct + mdeNoise, 0, 100),
  );
  const releaseStatus: FederatedDpReleaseStatus = "PUBLISHED_DP_BENCHMARK";

  return {
    benchmarkName: input.benchmarkName,
    industryVertical: input.industryVertical,
    optInOrgCount: input.optInOrgCount,
    kAnonymitySatisfied: true,
    privacyBudgetSatisfied: true,
    epsilon: input.epsilon,
    laplaceScale,
    noisyWinRate,
    noisyMedianMdePct,
    releaseStatus,
    attestationHash: computeAttestationHash({
      benchmarkName: input.benchmarkName,
      industryVertical: input.industryVertical,
      optInOrgCount: input.optInOrgCount,
      epsilon: input.epsilon,
      releaseStatus,
      noisyWinRate,
      noisyMedianMdePct,
    }),
  };
}
