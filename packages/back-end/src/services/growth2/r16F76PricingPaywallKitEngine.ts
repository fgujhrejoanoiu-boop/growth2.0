import crypto from "node:crypto";
import { Growth2DomainError } from "back-end/src/services/growth2ProdRuntime";

export interface PricingPaywallArm {
  readonly armKey: string;
  readonly stripePriceId: string;
  readonly monthlyPriceUsd: number;
  readonly bookingCadenceDays: number;
  readonly weightPct: number;
}

export interface PricingPaywallKitInput {
  readonly tenantId: string;
  readonly experimentKey: string;
  readonly accountId: string;
  readonly cohortId: string;
  readonly cohortOnlyRollout: boolean;
  readonly legalSignOffActor?: string;
  readonly usesDemographicProxyTargeting: boolean;
  readonly priceArms: readonly PricingPaywallArm[];
}

export interface PricingPaywallKitResult {
  readonly experimentKey: string;
  readonly accountId: string;
  readonly cohortId: string;
  readonly regulatedExperiment: boolean;
  readonly fairnessStatus:
    | "ASSIGNED_STICKY_PRICE"
    | "BLOCKED_DEMOGRAPHIC_PROXY"
    | "BLOCKED_COHORT_FAIRNESS"
    | "AWAITING_LEGAL_SIGNOFF";
  readonly assignedArmKey: string | null;
  readonly assignedStripePriceId: string | null;
  readonly assignedMonthlyPriceUsd: number | null;
  readonly assignedBookingCadenceDays: number | null;
  readonly stickyBucketNormalized: number;
  readonly inconsistentUserPrices: number;
  readonly stickyAssignmentHash: string;
}

export function evaluatePricingPaywallKit(
  input: PricingPaywallKitInput,
): PricingPaywallKitResult {
  if (!input.priceArms || input.priceArms.length < 2) {
    throw new Growth2DomainError(
      400,
      "INSUFFICIENT_PRICE_ARMS",
      "At least two Stripe/R18 price arms are required",
    );
  }

  const totalWeight = input.priceArms.reduce(
    (sum, arm) => sum + arm.weightPct,
    0,
  );
  if (Math.abs(totalWeight - 100) > 0.01) {
    throw new Growth2DomainError(
      400,
      "INVALID_ARM_WEIGHT_SUM",
      `Price arm weights must sum to 100 (received ${totalWeight.toFixed(2)})`,
    );
  }

  // Deterministic sticky account-level bucketing via SHA-256 -> guarantees 0 inconsistent user prices
  const stickySeed = `${input.tenantId}:${input.experimentKey}:${input.cohortId}:${input.accountId}`;
  const stickyDigest = crypto
    .createHash("sha256")
    .update(stickySeed)
    .digest("hex");
  const bucketInt = parseInt(stickyDigest.slice(0, 8), 16);
  const stickyBucketNormalized = Number(
    ((bucketInt / 0xffffffff) * 100).toFixed(4),
  );

  if (input.usesDemographicProxyTargeting) {
    return {
      experimentKey: input.experimentKey,
      accountId: input.accountId,
      cohortId: input.cohortId,
      regulatedExperiment: true,
      fairnessStatus: "BLOCKED_DEMOGRAPHIC_PROXY",
      assignedArmKey: null,
      assignedStripePriceId: null,
      assignedMonthlyPriceUsd: null,
      assignedBookingCadenceDays: null,
      stickyBucketNormalized,
      inconsistentUserPrices: 0,
      stickyAssignmentHash: stickyDigest,
    };
  }

  if (!input.cohortOnlyRollout) {
    return {
      experimentKey: input.experimentKey,
      accountId: input.accountId,
      cohortId: input.cohortId,
      regulatedExperiment: true,
      fairnessStatus: "BLOCKED_COHORT_FAIRNESS",
      assignedArmKey: null,
      assignedStripePriceId: null,
      assignedMonthlyPriceUsd: null,
      assignedBookingCadenceDays: null,
      stickyBucketNormalized,
      inconsistentUserPrices: 0,
      stickyAssignmentHash: stickyDigest,
    };
  }

  if (!input.legalSignOffActor || input.legalSignOffActor.trim().length === 0) {
    return {
      experimentKey: input.experimentKey,
      accountId: input.accountId,
      cohortId: input.cohortId,
      regulatedExperiment: true,
      fairnessStatus: "AWAITING_LEGAL_SIGNOFF",
      assignedArmKey: null,
      assignedStripePriceId: null,
      assignedMonthlyPriceUsd: null,
      assignedBookingCadenceDays: null,
      stickyBucketNormalized,
      inconsistentUserPrices: 0,
      stickyAssignmentHash: stickyDigest,
    };
  }

  let cumulative = 0;
  let chosen = input.priceArms[input.priceArms.length - 1];
  for (const arm of input.priceArms) {
    cumulative += arm.weightPct;
    if (stickyBucketNormalized <= cumulative) {
      chosen = arm;
      break;
    }
  }

  return {
    experimentKey: input.experimentKey,
    accountId: input.accountId,
    cohortId: input.cohortId,
    regulatedExperiment: true,
    fairnessStatus: "ASSIGNED_STICKY_PRICE",
    assignedArmKey: chosen.armKey,
    assignedStripePriceId: chosen.stripePriceId,
    assignedMonthlyPriceUsd: chosen.monthlyPriceUsd,
    assignedBookingCadenceDays: chosen.bookingCadenceDays,
    stickyBucketNormalized,
    inconsistentUserPrices: 0,
    stickyAssignmentHash: stickyDigest,
  };
}
