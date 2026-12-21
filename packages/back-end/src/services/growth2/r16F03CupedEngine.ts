import { createHash } from "node:crypto";

export interface CupedObservation {
  readonly id: string;
  readonly postMetric: number;
  readonly preCovariate: number;
}

export interface CupedComputeInput {
  readonly experimentId: string;
  readonly observations: readonly CupedObservation[];
  readonly ridgeLambda?: number;
}

export interface CupedComputeResult {
  readonly experimentId: string;
  readonly sampleSize: number;
  readonly meanY: number;
  readonly meanX: number;
  readonly covarianceYX: number;
  readonly varianceX: number;
  readonly ridgeLambda: number;
  readonly theta: number;
  readonly adjustedValues: readonly number[];
  readonly rawVariance: number;
  readonly adjustedVariance: number;
  readonly varianceReductionPct: number;
  readonly fallbackApplied: boolean;
  readonly auditChecksum: string;
}

export type VectorClock = Readonly<Record<string, number>>;

export interface CupedDeltaState {
  readonly replicaId: string;
  readonly lamport: number;
  readonly vectorClock: VectorClock;
  readonly observationCount: number;
  readonly theta: number;
  readonly meanY: number;
  readonly meanX: number;
  readonly rawVariance: number;
  readonly adjustedVariance: number;
  readonly payloadDigest?: string;
}

export type CupedCausalRelation =
  | "happens_before"
  | "happens_after"
  | "concurrent_merged";

export interface CupedReconcileResult {
  readonly relation: CupedCausalRelation;
  readonly merged: CupedDeltaState;
  readonly winnerReplicaId: string;
  readonly tieBreakerApplied: boolean;
  readonly auditChecksum: string;
}

const VARIANCE_EPSILON = 1e-12;

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function computeMean(values: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return sum / values.length;
}

function computeSampleCovariance(
  ys: readonly number[],
  meanY: number,
  xs: readonly number[],
  meanX: number,
): number {
  let sum = 0;
  for (let i = 0; i < ys.length; i += 1) {
    sum += (ys[i] - meanY) * (xs[i] - meanX);
  }
  return sum / (ys.length - 1);
}

function computeSampleVariance(
  values: readonly number[],
  mean: number,
): number {
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    const diff = values[i] - mean;
    sum += diff * diff;
  }
  return sum / (values.length - 1);
}

function canonicalNumber(value: number): string {
  if (Object.is(value, -0)) {
    return "0";
  }
  return Number.isFinite(value) ? value.toPrecision(12) : String(value);
}

function mergeVectorClocks(a: VectorClock, b: VectorClock): VectorClock {
  const keys = Array.from(
    new Set([...Object.keys(a), ...Object.keys(b)]),
  ).sort();
  const merged: Record<string, number> = {};
  for (const key of keys) {
    merged[key] = Math.max(a[key] ?? 0, b[key] ?? 0);
  }
  return merged;
}

function compareVectorClocks(
  local: VectorClock,
  remote: VectorClock,
): CupedCausalRelation {
  const keys = Array.from(
    new Set([...Object.keys(local), ...Object.keys(remote)]),
  );
  let localLessOrEqual = true;
  let remoteLessOrEqual = true;

  for (const key of keys) {
    const localVal = local[key] ?? 0;
    const remoteVal = remote[key] ?? 0;
    if (localVal > remoteVal) {
      localLessOrEqual = false;
    }
    if (remoteVal > localVal) {
      remoteLessOrEqual = false;
    }
  }

  if (localLessOrEqual && !remoteLessOrEqual) {
    return "happens_before";
  }
  if (remoteLessOrEqual && !localLessOrEqual) {
    return "happens_after";
  }
  return "concurrent_merged";
}

function computeDeltaDigest(state: CupedDeltaState): string {
  const sortedClockEntries = Object.keys(state.vectorClock)
    .sort()
    .map((key) => [key, state.vectorClock[key] ?? 0] as const);

  return sha256Hex(
    JSON.stringify({
      replicaId: state.replicaId,
      lamport: state.lamport,
      vectorClock: sortedClockEntries,
      observationCount: state.observationCount,
      theta: canonicalNumber(state.theta),
      meanY: canonicalNumber(state.meanY),
      meanX: canonicalNumber(state.meanX),
      rawVariance: canonicalNumber(state.rawVariance),
      adjustedVariance: canonicalNumber(state.adjustedVariance),
      payloadDigest: state.payloadDigest ?? "",
    }),
  );
}

/**
 * Computes CUPED / CUPED++ variance-reduced metric estimates using OLS or
 * optional ridge-regularized covariate adjustment. When `degradedMode` is
 * enabled (`[SES-2]`), falls back deterministically to the unadjusted raw
 * estimator.
 */
export function computeCupedAdjustment(
  input: CupedComputeInput,
  degradedMode = false,
): CupedComputeResult {
  const { experimentId, observations } = input;
  if (observations.length < 2) {
    throw new Error(
      `INSUFFICIENT_OBSERVATIONS: expected at least 2 observations, received ${observations.length}`,
    );
  }

  const ridgeLambda = input.ridgeLambda ?? 0;
  if (!Number.isFinite(ridgeLambda) || ridgeLambda < 0) {
    throw new Error(
      "INVALID_RIDGE_LAMBDA: ridgeLambda must be a finite number >= 0",
    );
  }

  const ys: number[] = new Array(observations.length);
  const xs: number[] = new Array(observations.length);

  for (let i = 0; i < observations.length; i += 1) {
    const obs = observations[i];
    if (
      !Number.isFinite(obs.postMetric) ||
      !Number.isFinite(obs.preCovariate)
    ) {
      throw new Error(
        `INVALID_OBSERVATION: non-finite metric or covariate at index ${i}`,
      );
    }
    ys[i] = obs.postMetric;
    xs[i] = obs.preCovariate;
  }

  const meanY = computeMean(ys);
  const meanX = computeMean(xs);
  const rawVariance = computeSampleVariance(ys, meanY);
  const varianceX = computeSampleVariance(xs, meanX);
  const covarianceYX = computeSampleCovariance(ys, meanY, xs, meanX);

  let theta = 0;
  let adjustedValues: number[];
  let adjustedVariance: number;
  let varianceReductionPct: number;
  let fallbackApplied = false;

  if (degradedMode) {
    theta = 0;
    adjustedValues = ys.slice();
    adjustedVariance = rawVariance;
    varianceReductionPct = 0;
    fallbackApplied = true;
  } else {
    const denominator = varianceX + ridgeLambda;
    theta =
      varianceX > VARIANCE_EPSILON && denominator > VARIANCE_EPSILON
        ? covarianceYX / denominator
        : 0;

    adjustedValues = new Array(observations.length);
    for (let i = 0; i < observations.length; i += 1) {
      adjustedValues[i] = ys[i] - theta * (xs[i] - meanX);
    }

    adjustedVariance = computeSampleVariance(adjustedValues, meanY);
    varianceReductionPct =
      rawVariance > VARIANCE_EPSILON
        ? clamp(((rawVariance - adjustedVariance) / rawVariance) * 100, 0, 100)
        : 0;
  }

  const auditChecksum = sha256Hex(
    JSON.stringify({
      experimentId,
      sampleSize: observations.length,
      meanY: canonicalNumber(meanY),
      meanX: canonicalNumber(meanX),
      covarianceYX: canonicalNumber(covarianceYX),
      varianceX: canonicalNumber(varianceX),
      ridgeLambda: canonicalNumber(ridgeLambda),
      theta: canonicalNumber(theta),
      rawVariance: canonicalNumber(rawVariance),
      adjustedVariance: canonicalNumber(adjustedVariance),
      varianceReductionPct: canonicalNumber(varianceReductionPct),
      fallbackApplied,
      observationIds: observations.map((obs) => obs.id),
    }),
  );

  return {
    experimentId,
    sampleSize: observations.length,
    meanY,
    meanX,
    covarianceYX,
    varianceX,
    ridgeLambda,
    theta,
    adjustedValues,
    rawVariance,
    adjustedVariance,
    varianceReductionPct,
    fallbackApplied,
    auditChecksum,
  };
}

/**
 * Reconciles two CUPED delta states using Lamport timestamps and vector-clock
 * causal ordering. Concurrent updates are resolved deterministically and
 * commutatively using SHA-256 tie-breaking.
 */
export function reconcileCupedDelta(
  local: CupedDeltaState,
  remote: CupedDeltaState,
): CupedReconcileResult {
  const relation = compareVectorClocks(local.vectorClock, remote.vectorClock);
  const mergedClock = mergeVectorClocks(local.vectorClock, remote.vectorClock);

  let winner: CupedDeltaState;
  let tieBreakerApplied = false;
  let mergedLamport: number;

  if (relation === "happens_before") {
    winner = remote;
    mergedLamport = Math.max(local.lamport, remote.lamport);
  } else if (relation === "happens_after") {
    winner = local;
    mergedLamport = Math.max(local.lamport, remote.lamport);
  } else {
    mergedLamport = Math.max(local.lamport, remote.lamport) + 1;
    if (local.lamport > remote.lamport) {
      winner = local;
    } else if (remote.lamport > local.lamport) {
      winner = remote;
    } else {
      tieBreakerApplied = true;
      const localDigest = computeDeltaDigest(local);
      const remoteDigest = computeDeltaDigest(remote);
      if (localDigest > remoteDigest) {
        winner = local;
      } else if (remoteDigest > localDigest) {
        winner = remote;
      } else {
        winner = local.replicaId >= remote.replicaId ? local : remote;
      }
    }
  }

  const merged: CupedDeltaState = {
    replicaId: winner.replicaId,
    lamport: mergedLamport,
    vectorClock: mergedClock,
    observationCount: winner.observationCount,
    theta: winner.theta,
    meanY: winner.meanY,
    meanX: winner.meanX,
    rawVariance: winner.rawVariance,
    adjustedVariance: winner.adjustedVariance,
    payloadDigest: computeDeltaDigest(winner),
  };

  const auditChecksum = sha256Hex(
    JSON.stringify({
      relation,
      winnerReplicaId: winner.replicaId,
      tieBreakerApplied,
      mergedLamport,
      mergedClock: Object.keys(mergedClock)
        .sort()
        .map((key) => [key, mergedClock[key] ?? 0] as const),
      mergedPayloadDigest: merged.payloadDigest,
    }),
  );

  return {
    relation,
    merged,
    winnerReplicaId: winner.replicaId,
    tieBreakerApplied,
    auditChecksum,
  };
}
