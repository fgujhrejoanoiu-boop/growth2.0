import { createHash, createHmac } from "node:crypto";

export type TelemetryDropDetectorMode =
  | "ewma_cusum_seasonal"
  | "static_threshold_fallback";

export interface TelemetryDropInput {
  tenantId: string;
  streamKey: string;
  seasonalBaselineRate: number;
  observedRates: ReadonlyArray<number>;
  ewmaAlpha: number;
  dropThresholdPct: number;
}

export interface TelemetryDropOutput {
  streamKey: string;
  ewmaRate: number;
  cusumScore: number;
  dropPct: number;
  dropDetected: boolean;
  metadataOnlyAlert: true;
  detectorMode: TelemetryDropDetectorMode;
  degradedFallback: boolean;
  auditChecksum: string;
  detectorSignature: string;
}

const CUSUM_ALLOWANCE = 0.1;
const CUSUM_ALERT_THRESHOLD = 1.5;

function roundTo4(value: number): number {
  return Number(value.toFixed(4));
}

function isValidInput(
  input: TelemetryDropInput,
  signingSecret: string,
): boolean {
  if (
    typeof input.tenantId !== "string" ||
    input.tenantId.trim().length === 0
  ) {
    return false;
  }

  if (
    typeof input.streamKey !== "string" ||
    input.streamKey.trim().length === 0
  ) {
    return false;
  }

  if (typeof signingSecret !== "string" || signingSecret.trim().length === 0) {
    return false;
  }

  if (
    !Number.isFinite(input.seasonalBaselineRate) ||
    input.seasonalBaselineRate <= 0
  ) {
    return false;
  }

  if (
    !Array.isArray(input.observedRates) ||
    input.observedRates.length === 0 ||
    input.observedRates.some((rate) => !Number.isFinite(rate) || rate < 0)
  ) {
    return false;
  }

  if (
    !Number.isFinite(input.ewmaAlpha) ||
    input.ewmaAlpha <= 0 ||
    input.ewmaAlpha > 1
  ) {
    return false;
  }

  if (
    !Number.isFinite(input.dropThresholdPct) ||
    input.dropThresholdPct <= 0 ||
    input.dropThresholdPct > 100
  ) {
    return false;
  }

  return true;
}

export function detectTelemetryDrop(
  input: TelemetryDropInput,
  signingSecret: string,
  degraded?: boolean,
): TelemetryDropOutput {
  if (!isValidInput(input, signingSecret)) {
    throw new Error("Invalid telemetry drop detector inputs");
  }

  const normalizedTenantId = input.tenantId.trim();
  const normalizedStreamKey = input.streamKey.trim();
  const baseline = input.seasonalBaselineRate;

  let ewma = baseline;
  let cusum = 0;

  for (const rate of input.observedRates) {
    ewma = input.ewmaAlpha * rate + (1 - input.ewmaAlpha) * ewma;
    cusum = Math.max(0, cusum + (baseline - rate) / baseline - CUSUM_ALLOWANCE);
  }

  const latestRate = input.observedRates[input.observedRates.length - 1];
  const isDegraded = degraded === true;

  const dropPct = isDegraded
    ? roundTo4(((baseline - latestRate) / baseline) * 100)
    : roundTo4(((baseline - ewma) / baseline) * 100);

  const dropDetected = isDegraded
    ? dropPct >= input.dropThresholdPct
    : dropPct >= input.dropThresholdPct || cusum >= CUSUM_ALERT_THRESHOLD;

  const detectorMode: TelemetryDropDetectorMode = isDegraded
    ? "static_threshold_fallback"
    : "ewma_cusum_seasonal";

  const degradedFallback = isDegraded;
  const ewmaRate = roundTo4(ewma);
  const cusumScore = roundTo4(cusum);
  const metadataOnlyAlert = true as const;

  const auditPayload = JSON.stringify({
    tenantId: normalizedTenantId,
    streamKey: normalizedStreamKey,
    ewmaRate,
    cusumScore,
    dropPct,
    dropDetected,
    metadataOnlyAlert,
    detectorMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256").update(auditPayload).digest("hex");
  const detectorSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    streamKey: normalizedStreamKey,
    ewmaRate,
    cusumScore,
    dropPct,
    dropDetected,
    metadataOnlyAlert,
    detectorMode,
    degradedFallback,
    auditChecksum,
    detectorSignature,
  };
}
