import { createHash, createHmac } from "node:crypto";

export type ShadowMirrorMode =
  | "async_shadow_mirror"
  | "bypass_disabled_fallback";

export interface ShadowModelMirrorInput {
  tenantId: string;
  primaryModelId: string;
  shadowModelId: string;
  sampleRatePct: number;
  requestIds: ReadonlyArray<string>;
}

export interface ShadowModelMirrorOutput {
  primaryModelId: string;
  shadowModelId: string;
  evaluatedCount: number;
  mirroredCount: number;
  mirroredRequestIds: string[];
  userLatencyDeltaMs: 0;
  mirrorMode: ShadowMirrorMode;
  degradedFallback: boolean;
  auditChecksum: string;
  mirrorSignature: string;
}

const MIN_SAMPLE_RATE_PCT = 0.01;
const MAX_SAMPLE_RATE_PCT = 5;
const BASIS_POINTS_SCALE = 10000;
const PERCENT_DIVISOR = 100;

function computeSampleBucketPct(
  tenantId: string,
  shadowModelId: string,
  requestId: string,
): number {
  const hex = createHash("sha256")
    .update(`${tenantId}:${shadowModelId}:${requestId}`, "utf8")
    .digest("hex");
  return (parseInt(hex.slice(0, 8), 16) % BASIS_POINTS_SCALE) / PERCENT_DIVISOR;
}

export function planShadowModelMirror(
  input: ShadowModelMirrorInput,
  signingSecret: string,
  degraded = false,
): ShadowModelMirrorOutput {
  if (
    !Number.isFinite(input.sampleRatePct) ||
    input.sampleRatePct < MIN_SAMPLE_RATE_PCT ||
    input.sampleRatePct > MAX_SAMPLE_RATE_PCT
  ) {
    throw new Error("Invalid shadow sampleRatePct: must be between 0.01 and 5");
  }

  if (input.requestIds.length === 0) {
    throw new Error("Invalid requestIds: must be a non-empty array");
  }

  if (signingSecret.trim().length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string");
  }

  const evaluatedCount = input.requestIds.length;
  const degradedFallback = degraded === true;
  const mirrorMode: ShadowMirrorMode = degradedFallback
    ? "bypass_disabled_fallback"
    : "async_shadow_mirror";

  const mirroredRequestIds: string[] = degradedFallback
    ? []
    : input.requestIds.filter(
        (requestId) =>
          computeSampleBucketPct(
            input.tenantId,
            input.shadowModelId,
            requestId,
          ) < input.sampleRatePct,
      );

  const mirroredCount = mirroredRequestIds.length;
  const userLatencyDeltaMs = 0 as const;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    primaryModelId: input.primaryModelId,
    shadowModelId: input.shadowModelId,
    sampleRatePct: input.sampleRatePct,
    evaluatedCount,
    mirroredCount,
    mirroredRequestIds,
    userLatencyDeltaMs,
    mirrorMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");

  const mirrorSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    primaryModelId: input.primaryModelId,
    shadowModelId: input.shadowModelId,
    evaluatedCount,
    mirroredCount,
    mirroredRequestIds,
    userLatencyDeltaMs,
    mirrorMode,
    degradedFallback,
    auditChecksum,
    mirrorSignature,
  };
}
