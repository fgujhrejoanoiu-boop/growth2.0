import { createHmac } from "node:crypto";
import {
  BillingMeteringInput,
  evaluateBillingUsageEntitlement,
} from "../../src/services/growth2/r16F20BillingMeteringEngine";

const TEST_SIGNING_SECRET = "test-billing-signing-secret-r16f20";

function makeBaseInput(
  overrides?: Partial<BillingMeteringInput>,
): BillingMeteringInput {
  return {
    tenantId: "tenant-acme",
    planTier: "pro",
    billingWindowKey: "2026-12",
    includedUnits: 1000,
    hardCapUnits: 2000,
    unitPriceCents: 25,
    baseFeeCents: 4900,
    usageEvents: [
      { eventId: "evt-1", units: 400 },
      { eventId: "evt-2", units: 600 },
    ],
    ...overrides,
  };
}

describe("r16F20BillingMeteringEngine", () => {
  it("returns allowed with zero overage when usage is within included quota", () => {
    const result = evaluateBillingUsageEntitlement(
      makeBaseInput(),
      TEST_SIGNING_SECRET,
    );

    expect(result.entitlementState).toBe("allowed");
    expect(result.degradedFallback).toBe(false);
    expect(result.totalBillableUnits).toBe(1000);
    expect(result.overageUnits).toBe(0);
    expect(result.overageCents).toBe(0);
    expect(result.totalInvoiceCents).toBe(4900);
    expect(result.uniqueEventCount).toBe(2);
    expect(result.duplicateEventsIgnored).toBe(0);
  });

  it("calculates exact integer cents overage billing and returns soft_limit_overage", () => {
    const result = evaluateBillingUsageEntitlement(
      makeBaseInput({
        usageEvents: [
          { eventId: "evt-1", units: 1000 },
          { eventId: "evt-2", units: 123 },
        ],
      }),
      TEST_SIGNING_SECRET,
    );

    expect(result.entitlementState).toBe("soft_limit_overage");
    expect(result.degradedFallback).toBe(false);
    expect(result.totalBillableUnits).toBe(1123);
    expect(result.overageUnits).toBe(123);
    expect(result.overageCents).toBe(3075);
    expect(result.totalInvoiceCents).toBe(7975);
    expect(Number.isInteger(result.overageCents)).toBe(true);
    expect(Number.isInteger(result.totalInvoiceCents)).toBe(true);
  });

  it("enforces hard cap and returns hard_limit_blocked when exceeding hardCapUnits", () => {
    const result = evaluateBillingUsageEntitlement(
      makeBaseInput({
        usageEvents: [
          { eventId: "evt-1", units: 1500 },
          { eventId: "evt-2", units: 501 },
        ],
      }),
      TEST_SIGNING_SECRET,
    );

    expect(result.entitlementState).toBe("hard_limit_blocked");
    expect(result.degradedFallback).toBe(false);
    expect(result.totalBillableUnits).toBe(2001);
    expect(result.overageUnits).toBe(1001);
    expect(result.overageCents).toBe(25025);
    expect(result.totalInvoiceCents).toBe(29925);
  });

  it("deduplicates usageEvents by eventId keeping the first occurrence", () => {
    const result = evaluateBillingUsageEntitlement(
      makeBaseInput({
        usageEvents: [
          { eventId: "evt-1", units: 500 },
          { eventId: "evt-1", units: 9999 },
          { eventId: "evt-2", units: 300 },
          { eventId: "evt-2", units: 100 },
        ],
      }),
      TEST_SIGNING_SECRET,
    );

    expect(result.uniqueEventCount).toBe(2);
    expect(result.duplicateEventsIgnored).toBe(2);
    expect(result.totalBillableUnits).toBe(800);
    expect(result.overageUnits).toBe(0);
    expect(result.entitlementState).toBe("allowed");
  });

  it("fails open to degraded_grace when degraded mode is enabled even past hard cap", () => {
    const result = evaluateBillingUsageEntitlement(
      makeBaseInput({
        usageEvents: [{ eventId: "evt-1", units: 5000 }],
      }),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.entitlementState).toBe("degraded_grace");
    expect(result.degradedFallback).toBe(true);
    expect(result.totalBillableUnits).toBe(5000);
    expect(result.overageUnits).toBe(4000);
    expect(result.overageCents).toBe(100000);
    expect(result.totalInvoiceCents).toBe(104900);
  });

  it("rejects negative usage units with an Error", () => {
    expect(() =>
      evaluateBillingUsageEntitlement(
        makeBaseInput({
          usageEvents: [
            { eventId: "evt-1", units: 100 },
            { eventId: "evt-bad", units: -1 },
          ],
        }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow(/non-negative/i);
  });

  it("produces deterministic SHA-256 auditChecksum and verifiable HMAC-SHA256 billingSignature", () => {
    const input = makeBaseInput();
    const first = evaluateBillingUsageEntitlement(input, TEST_SIGNING_SECRET);
    const second = evaluateBillingUsageEntitlement(input, TEST_SIGNING_SECRET);

    expect(first.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(first.billingSignature).toMatch(/^[a-f0-9]{64}$/);
    expect(first.auditChecksum).toBe(second.auditChecksum);
    expect(first.billingSignature).toBe(second.billingSignature);

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(first.auditChecksum, "utf8")
      .digest("hex");
    expect(first.billingSignature).toBe(expectedSignature);

    const differentSecretResult = evaluateBillingUsageEntitlement(
      input,
      "different-signing-secret",
    );
    expect(differentSecretResult.auditChecksum).toBe(first.auditChecksum);
    expect(differentSecretResult.billingSignature).not.toBe(
      first.billingSignature,
    );
  });
});
