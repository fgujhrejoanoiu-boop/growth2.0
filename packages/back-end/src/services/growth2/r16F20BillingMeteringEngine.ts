import { createHash, createHmac } from "node:crypto";

export type BillingPlanTier = "free" | "pro" | "enterprise";

export type BillingEntitlementState =
  | "allowed"
  | "soft_limit_overage"
  | "hard_limit_blocked"
  | "degraded_grace";

export interface BillingUsageEvent {
  readonly eventId: string;
  readonly units: number;
}

export interface BillingMeteringInput {
  readonly tenantId: string;
  readonly planTier: BillingPlanTier;
  readonly billingWindowKey: string;
  readonly includedUnits: number;
  readonly hardCapUnits: number;
  readonly unitPriceCents: number;
  readonly baseFeeCents: number;
  readonly usageEvents: ReadonlyArray<BillingUsageEvent>;
}

export interface BillingMeteringOutput {
  readonly tenantId: string;
  readonly planTier: BillingPlanTier;
  readonly billingWindowKey: string;
  readonly includedUnits: number;
  readonly hardCapUnits: number;
  readonly unitPriceCents: number;
  readonly baseFeeCents: number;
  readonly uniqueEventCount: number;
  readonly duplicateEventsIgnored: number;
  readonly totalBillableUnits: number;
  readonly overageUnits: number;
  readonly overageCents: number;
  readonly totalInvoiceCents: number;
  readonly entitlementState: BillingEntitlementState;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly billingSignature: string;
}

function assertNonNegativeInteger(value: number, fieldName: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${fieldName} must be an integer >= 0`);
  }
}

function assertNonNegativeFinite(value: number, fieldName: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${fieldName} must be a finite number >= 0`);
  }
}

export function evaluateBillingUsageEntitlement(
  input: BillingMeteringInput,
  signingSecret: string,
  degraded = false,
): BillingMeteringOutput {
  if (typeof signingSecret !== "string" || signingSecret.length === 0) {
    throw new Error("signingSecret must be a non-empty string");
  }
  if (input.tenantId.length === 0) {
    throw new Error("tenantId must be a non-empty string");
  }
  if (input.billingWindowKey.length === 0) {
    throw new Error("billingWindowKey must be a non-empty string");
  }

  assertNonNegativeFinite(input.includedUnits, "includedUnits");
  assertNonNegativeFinite(input.hardCapUnits, "hardCapUnits");
  if (input.hardCapUnits < input.includedUnits) {
    throw new Error("hardCapUnits must be >= includedUnits");
  }
  assertNonNegativeInteger(input.unitPriceCents, "unitPriceCents");
  assertNonNegativeInteger(input.baseFeeCents, "baseFeeCents");

  const seenEventIds = new Set<string>();
  const uniqueEvents: Array<BillingUsageEvent> = [];
  let duplicateEventsIgnored = 0;
  let totalBillableUnits = 0;

  for (const event of input.usageEvents) {
    if (event.eventId.length === 0) {
      throw new Error("usageEvents[].eventId must be a non-empty string");
    }
    if (!Number.isFinite(event.units) || event.units < 0) {
      throw new Error(
        `usageEvents[].units must be a finite non-negative number (eventId=${event.eventId})`,
      );
    }

    if (seenEventIds.has(event.eventId)) {
      duplicateEventsIgnored += 1;
      continue;
    }

    seenEventIds.add(event.eventId);
    uniqueEvents.push(event);
    totalBillableUnits += event.units;
  }

  const overageUnits = Math.max(0, totalBillableUnits - input.includedUnits);
  const overageCents = Math.round(overageUnits * input.unitPriceCents);
  const totalInvoiceCents = input.baseFeeCents + overageCents;

  let entitlementState: BillingEntitlementState;
  let degradedFallback = false;

  if (degraded === true) {
    entitlementState = "degraded_grace";
    degradedFallback = true;
  } else if (totalBillableUnits > input.hardCapUnits) {
    entitlementState = "hard_limit_blocked";
  } else if (totalBillableUnits > input.includedUnits) {
    entitlementState = "soft_limit_overage";
  } else {
    entitlementState = "allowed";
  }

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    planTier: input.planTier,
    billingWindowKey: input.billingWindowKey,
    includedUnits: input.includedUnits,
    hardCapUnits: input.hardCapUnits,
    unitPriceCents: input.unitPriceCents,
    baseFeeCents: input.baseFeeCents,
    uniqueEventCount: uniqueEvents.length,
    duplicateEventsIgnored,
    totalBillableUnits,
    overageUnits,
    overageCents,
    totalInvoiceCents,
    entitlementState,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");

  const billingSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    tenantId: input.tenantId,
    planTier: input.planTier,
    billingWindowKey: input.billingWindowKey,
    includedUnits: input.includedUnits,
    hardCapUnits: input.hardCapUnits,
    unitPriceCents: input.unitPriceCents,
    baseFeeCents: input.baseFeeCents,
    uniqueEventCount: uniqueEvents.length,
    duplicateEventsIgnored,
    totalBillableUnits,
    overageUnits,
    overageCents,
    totalInvoiceCents,
    entitlementState,
    degradedFallback,
    auditChecksum,
    billingSignature,
  };
}
