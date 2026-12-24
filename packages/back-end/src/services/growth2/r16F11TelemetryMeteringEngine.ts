import crypto from "node:crypto";
import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface TelemetrySpanInput {
  readonly spanId: string;
  readonly operation: string;
  readonly durationMs: number;
  readonly isError: boolean;
  readonly costUnits: number;
}

export interface TelemetryMeteringInput {
  readonly tenantId: string;
  readonly serviceKey: string;
  readonly baseHeadSampleRate: number;
  readonly highLatencyThresholdMs: number;
  readonly costAnomalyThresholdUnits: number;
  readonly sloTargetAvailabilityPct?: number;
  readonly spans: ReadonlyArray<TelemetrySpanInput>;
}

export interface TelemetrySpanDecision {
  readonly spanId: string;
  readonly retained: boolean;
  readonly reason:
    | "tail_error_preserved"
    | "tail_high_latency_preserved"
    | "tail_cost_anomaly_preserved"
    | "head_sampled"
    | "dropped";
}

export interface TelemetryMeteringOutput {
  readonly serviceKey: string;
  readonly totalSpans: number;
  readonly retainedCount: number;
  readonly errorSpansPreserved: number;
  readonly highLatencySpansPreserved: number;
  readonly costAnomalySpansPreserved: number;
  readonly observedAvailabilityPct: number;
  readonly sloBurnRate: number;
  readonly totalCostUnits: number;
  readonly decisions: readonly TelemetrySpanDecision[];
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly meteringSignature: string;
}

function deterministicUnitFraction(seed: string): number {
  const digest = crypto.createHash("sha256").update(seed).digest();
  const num = digest.readUInt32BE(0);
  return num / 0xffffffff;
}

/**
 * R16-F11 R07 Telemetry, Error & Usage Metering Hook.
 * Implements head + tail adaptive sampling preserving 100% of error, high-latency,
 * and cost-anomaly traces, calculates SLO error-budget burn rate, and signs
 * metering output with real node:crypto SHA-256 + HMAC-SHA256.
 */
export function evaluateTelemetryMetering(
  input: TelemetryMeteringInput,
  signingSecret: string,
  degraded = false,
): TelemetryMeteringOutput {
  if (!input.spans || input.spans.length === 0) {
    throw new Growth2DomainError(
      400,
      "EMPTY_SPANS",
      "At least one telemetry span is required",
    );
  }

  const sloTarget = input.sloTargetAvailabilityPct ?? 99.9;
  const effectiveHeadRate = degraded ? 0 : input.baseHeadSampleRate;
  const decisions: TelemetrySpanDecision[] = [];

  let retainedCount = 0;
  let errorSpansPreserved = 0;
  let highLatencySpansPreserved = 0;
  let costAnomalySpansPreserved = 0;
  let errorCount = 0;
  let totalCostUnits = 0;

  for (const span of input.spans) {
    totalCostUnits += span.costUnits;
    if (span.isError) {
      errorCount += 1;
      errorSpansPreserved += 1;
      retainedCount += 1;
      decisions.push({
        spanId: span.spanId,
        retained: true,
        reason: "tail_error_preserved",
      });
      continue;
    }
    if (span.durationMs >= input.highLatencyThresholdMs) {
      highLatencySpansPreserved += 1;
      retainedCount += 1;
      decisions.push({
        spanId: span.spanId,
        retained: true,
        reason: "tail_high_latency_preserved",
      });
      continue;
    }
    if (span.costUnits >= input.costAnomalyThresholdUnits) {
      costAnomalySpansPreserved += 1;
      retainedCount += 1;
      decisions.push({
        spanId: span.spanId,
        retained: true,
        reason: "tail_cost_anomaly_preserved",
      });
      continue;
    }
    const frac = deterministicUnitFraction(
      `${input.tenantId}:${input.serviceKey}:${span.spanId}`,
    );
    if (frac < effectiveHeadRate) {
      retainedCount += 1;
      decisions.push({
        spanId: span.spanId,
        retained: true,
        reason: "head_sampled",
      });
    } else {
      decisions.push({
        spanId: span.spanId,
        retained: false,
        reason: "dropped",
      });
    }
  }

  const observedAvailabilityPct = Number(
    (((input.spans.length - errorCount) / input.spans.length) * 100).toFixed(4),
  );
  const allowedErrorRate = Math.max(100 - sloTarget, 0.0001);
  const actualErrorRate = (errorCount / input.spans.length) * 100;
  const sloBurnRate = Number((actualErrorRate / allowedErrorRate).toFixed(4));

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    serviceKey: input.serviceKey,
    totalSpans: input.spans.length,
    retainedCount,
    sloBurnRate,
    totalCostUnits,
    degraded,
  });
  const meteringSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    serviceKey: input.serviceKey,
    totalSpans: input.spans.length,
    retainedCount,
    errorSpansPreserved,
    highLatencySpansPreserved,
    costAnomalySpansPreserved,
    observedAvailabilityPct,
    sloBurnRate,
    totalCostUnits: Number(totalCostUnits.toFixed(4)),
    decisions,
    degradedFallback: degraded,
    auditChecksum,
    meteringSignature,
  };
}
