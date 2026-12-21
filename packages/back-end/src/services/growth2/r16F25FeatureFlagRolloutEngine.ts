import { createHash, createHmac } from "node:crypto";

export interface FeatureFlagVariation {
  readonly key: string;
  readonly weightPct: number;
}

export type FeatureFlagRolloutReason =
  | "degraded_safe_default"
  | "kill_switch"
  | "blocklist"
  | "allowlist"
  | "outside_rollout"
  | "sticky_bucket";

export interface FeatureFlagRolloutInput {
  readonly tenantId: string;
  readonly flagKey: string;
  readonly salt: string;
  readonly subjectKey: string;
  readonly killSwitchActive?: boolean;
  readonly defaultVariation: string;
  readonly rolloutPct: number;
  readonly allowlist?: ReadonlyArray<string>;
  readonly blocklist?: ReadonlyArray<string>;
  readonly variations: ReadonlyArray<FeatureFlagVariation>;
}

export interface FeatureFlagRolloutOutput {
  readonly tenantId: string;
  readonly flagKey: string;
  readonly subjectKey: string;
  readonly assignedVariation: string;
  readonly reason: FeatureFlagRolloutReason;
  readonly bucket: number;
  readonly rolloutPct: number;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly assignmentSignature: string;
}

const WEIGHT_SUM_TOLERANCE = 0.01;
const UINT32_RANGE = 0x100000000;

function validateVariationWeights(
  variations: ReadonlyArray<FeatureFlagVariation>,
): void {
  if (variations.length === 0) {
    throw new Error("Invalid variation weights: variations must not be empty");
  }

  let totalWeight = 0;
  for (const variation of variations) {
    if (!Number.isFinite(variation.weightPct) || variation.weightPct < 0) {
      throw new Error(
        `Invalid variation weights: negative or non-finite weight for variation "${variation.key}"`,
      );
    }
    totalWeight += variation.weightPct;
  }

  if (Math.abs(totalWeight - 100) > WEIGHT_SUM_TOLERANCE) {
    throw new Error(
      `Invalid variation weights: expected sum of 100 (±${WEIGHT_SUM_TOLERANCE}), got ${totalWeight}`,
    );
  }
}

function computeStickyBucket(
  tenantId: string,
  flagKey: string,
  salt: string,
  subjectKey: string,
): number {
  const digest = createHash("sha256")
    .update(`${tenantId}:${flagKey}:${salt}:${subjectKey}`)
    .digest();
  return Number(((digest.readUInt32BE(0) / UINT32_RANGE) * 100).toFixed(4));
}

function selectVariationByWeight(
  normalizedBucket: number,
  variations: ReadonlyArray<FeatureFlagVariation>,
): string {
  let cumulative = 0;
  for (const variation of variations) {
    cumulative += variation.weightPct;
    if (normalizedBucket < cumulative) {
      return variation.key;
    }
  }
  return variations[variations.length - 1].key;
}

export function evaluateFeatureFlagRollout(
  input: FeatureFlagRolloutInput,
  signingSecret: string,
  degraded = false,
): FeatureFlagRolloutOutput {
  if (!signingSecret) {
    throw new Error("Signing secret is required for feature flag evaluation");
  }

  if (
    !Number.isFinite(input.rolloutPct) ||
    input.rolloutPct < 0 ||
    input.rolloutPct > 100
  ) {
    throw new Error(
      `Invalid rollout percentage: expected 0..100, got ${input.rolloutPct}`,
    );
  }

  validateVariationWeights(input.variations);

  const bucket = computeStickyBucket(
    input.tenantId,
    input.flagKey,
    input.salt,
    input.subjectKey,
  );

  let assignedVariation: string;
  let reason: FeatureFlagRolloutReason;
  let degradedFallback = false;

  if (degraded === true) {
    assignedVariation = input.defaultVariation;
    reason = "degraded_safe_default";
    degradedFallback = true;
  } else if (input.killSwitchActive === true) {
    assignedVariation = input.defaultVariation;
    reason = "kill_switch";
  } else if (input.blocklist?.includes(input.subjectKey)) {
    assignedVariation = input.defaultVariation;
    reason = "blocklist";
  } else if (input.allowlist?.includes(input.subjectKey)) {
    assignedVariation = input.variations[0].key;
    reason = "allowlist";
  } else if (bucket >= input.rolloutPct) {
    assignedVariation = input.defaultVariation;
    reason = "outside_rollout";
  } else {
    const normalizedBucket = (bucket / input.rolloutPct) * 100;
    assignedVariation = selectVariationByWeight(
      normalizedBucket,
      input.variations,
    );
    reason = "sticky_bucket";
  }

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    flagKey: input.flagKey,
    salt: input.salt,
    subjectKey: input.subjectKey,
    assignedVariation,
    reason,
    bucket,
    rolloutPct: input.rolloutPct,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const assignmentSignature = createHmac("sha256", signingSecret)
    .update(canonicalPayload)
    .digest("hex");

  return {
    tenantId: input.tenantId,
    flagKey: input.flagKey,
    subjectKey: input.subjectKey,
    assignedVariation,
    reason,
    bucket,
    rolloutPct: input.rolloutPct,
    degradedFallback,
    auditChecksum,
    assignmentSignature,
  };
}
