import { createHash, createHmac } from "node:crypto";

export type QuantileRatioEngineMode =
  | "winsorized_quantile_delta"
  | "simple_mean_fallback";

export interface QuantileRatioDeltaInput {
  readonly tenantId: string;
  readonly metricKey: string;
  readonly values: ReadonlyArray<number>;
  readonly denominators: ReadonlyArray<number>;
  readonly trimPct: number;
}

export interface QuantileSummary {
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
}

export interface QuantileRatioDeltaOutput {
  readonly tenantId: string;
  readonly metricKey: string;
  readonly sampleSize: number;
  readonly trimPct: number;
  readonly winsorizedLowerBound: number;
  readonly winsorizedUpperBound: number;
  readonly quantiles: QuantileSummary;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly meanY: number;
  readonly meanX: number;
  readonly ratioEstimate: number;
  readonly ratioVariance: number;
  readonly ratioStandardError: number;
  readonly engineMode: QuantileRatioEngineMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly deltaSignature: string;
}

const EPSILON = 1e-12;

function assertValidInput(
  input: QuantileRatioDeltaInput,
  signingSecret: string,
): void {
  if (
    !input ||
    typeof input.tenantId !== "string" ||
    input.tenantId.trim().length === 0 ||
    typeof input.metricKey !== "string" ||
    input.metricKey.trim().length === 0 ||
    !Array.isArray(input.values) ||
    !Array.isArray(input.denominators) ||
    input.values.length < 4 ||
    input.values.length !== input.denominators.length ||
    typeof input.trimPct !== "number" ||
    !Number.isFinite(input.trimPct) ||
    input.trimPct < 0 ||
    input.trimPct > 0.25
  ) {
    throw new Error("Invalid quantile inputs");
  }

  for (let i = 0; i < input.values.length; i += 1) {
    if (
      !Number.isFinite(input.values[i]) ||
      !Number.isFinite(input.denominators[i])
    ) {
      throw new Error("Invalid quantile inputs");
    }
  }

  if (typeof signingSecret !== "string" || signingSecret.length === 0) {
    throw new Error("Invalid quantile inputs: signing secret is required");
  }
}

function linearQuantile(
  sortedValues: ReadonlyArray<number>,
  quantile: number,
): number {
  const n = sortedValues.length;
  const position = (n - 1) * quantile;
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  if (lowerIndex === upperIndex) {
    return sortedValues[lowerIndex];
  }
  const weight = position - lowerIndex;
  return (
    sortedValues[lowerIndex] * (1 - weight) + sortedValues[upperIndex] * weight
  );
}

function computeCanonicalPayload(params: {
  tenantId: string;
  metricKey: string;
  sampleSize: number;
  trimPct: number;
  p50: number;
  p95: number;
  p99: number;
  meanY: number;
  meanX: number;
  ratioEstimate: number;
  ratioStandardError: number;
  engineMode: QuantileRatioEngineMode;
  degradedFallback: boolean;
}): string {
  return JSON.stringify({
    tenantId: params.tenantId,
    metricKey: params.metricKey,
    sampleSize: params.sampleSize,
    trimPct: params.trimPct,
    p50: params.p50,
    p95: params.p95,
    p99: params.p99,
    meanY: params.meanY,
    meanX: params.meanX,
    ratioEstimate: params.ratioEstimate,
    ratioStandardError: params.ratioStandardError,
    engineMode: params.engineMode,
    degradedFallback: params.degradedFallback,
  });
}

export function computeQuantileAndRatioDelta(
  input: QuantileRatioDeltaInput,
  signingSecret: string,
  degraded = false,
): QuantileRatioDeltaOutput {
  assertValidInput(input, signingSecret);

  const n = input.values.length;
  const sorted = [...input.values].sort((a, b) => a - b);

  const degradedFallback = degraded === true;
  const engineMode: QuantileRatioEngineMode = degradedFallback
    ? "simple_mean_fallback"
    : "winsorized_quantile_delta";

  const trimCount =
    !degradedFallback && input.trimPct > 0 ? Math.floor(n * input.trimPct) : 0;
  const winsorizedLowerBound = sorted[trimCount];
  const winsorizedUpperBound = sorted[n - 1 - trimCount];

  const winsorizedSorted =
    trimCount > 0
      ? sorted.map((value) =>
          Math.min(winsorizedUpperBound, Math.max(winsorizedLowerBound, value)),
        )
      : sorted;

  const p50 = linearQuantile(winsorizedSorted, 0.5);
  const p95 = linearQuantile(winsorizedSorted, 0.95);
  const p99 = linearQuantile(winsorizedSorted, 0.99);

  let sumY = 0;
  let sumX = 0;
  for (let i = 0; i < n; i += 1) {
    sumY += input.values[i];
    sumX += input.denominators[i];
  }
  const meanY = sumY / n;
  const meanX = sumX / n;

  if (Math.abs(meanX) <= EPSILON) {
    throw new Error("Invalid denominator mean");
  }

  const ratioEstimate = meanY / meanX;

  let ssY = 0;
  let ssX = 0;
  let spXY = 0;
  for (let i = 0; i < n; i += 1) {
    const dy = input.values[i] - meanY;
    const dx = input.denominators[i] - meanX;
    ssY += dy * dy;
    ssX += dx * dx;
    spXY += dy * dx;
  }

  const dof = n - 1;
  const varY = ssY / dof;
  const varX = ssX / dof;
  const covXY = spXY / dof;

  const ratioVariance =
    (varY - 2 * ratioEstimate * covXY + ratioEstimate * ratioEstimate * varX) /
    (n * meanX * meanX);
  const ratioStandardError = Math.sqrt(Math.max(0, ratioVariance));

  const canonicalPayload = computeCanonicalPayload({
    tenantId: input.tenantId,
    metricKey: input.metricKey,
    sampleSize: n,
    trimPct: input.trimPct,
    p50,
    p95,
    p99,
    meanY,
    meanX,
    ratioEstimate,
    ratioStandardError,
    engineMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");
  const deltaSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    tenantId: input.tenantId,
    metricKey: input.metricKey,
    sampleSize: n,
    trimPct: input.trimPct,
    winsorizedLowerBound,
    winsorizedUpperBound,
    quantiles: { p50, p95, p99 },
    p50,
    p95,
    p99,
    meanY,
    meanX,
    ratioEstimate,
    ratioVariance,
    ratioStandardError,
    engineMode,
    degradedFallback,
    auditChecksum,
    deltaSignature,
  };
}
