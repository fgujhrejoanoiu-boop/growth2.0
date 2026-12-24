import { evaluatePricingPaywallKit } from "back-end/src/services/growth2/r16F76PricingPaywallKitEngine";
import { Growth2DomainError } from "back-end/src/services/growth2ProdRuntime";

describe("R16-F76 R18 Pricing, Paywall & Booking-Cadence Experiment Kit", () => {
  const baseArms = [
    {
      armKey: "control_monthly",
      stripePriceId: "price_r18_monthly_20",
      monthlyPriceUsd: 20,
      bookingCadenceDays: 30,
      weightPct: 50,
    },
    {
      armKey: "retainer_quarterly",
      stripePriceId: "price_r18_quarterly_24",
      monthlyPriceUsd: 24,
      bookingCadenceDays: 90,
      weightPct: 50,
    },
  ];

  it("assigns deterministic sticky account-level price arm with 0 inconsistent user prices", () => {
    const first = evaluatePricingPaywallKit({
      tenantId: "org_pricing",
      experimentKey: "exp-pricing-v1",
      accountId: "acct_sticky_42",
      cohortId: "cohort_2026_12",
      cohortOnlyRollout: true,
      legalSignOffActor: "legal@strataiq.io",
      usesDemographicProxyTargeting: false,
      priceArms: baseArms,
    });
    const second = evaluatePricingPaywallKit({
      tenantId: "org_pricing",
      experimentKey: "exp-pricing-v1",
      accountId: "acct_sticky_42",
      cohortId: "cohort_2026_12",
      cohortOnlyRollout: true,
      legalSignOffActor: "legal@strataiq.io",
      usesDemographicProxyTargeting: false,
      priceArms: baseArms,
    });

    expect(first.fairnessStatus).toBe("ASSIGNED_STICKY_PRICE");
    expect(first.inconsistentUserPrices).toBe(0);
    expect(first.regulatedExperiment).toBe(true);
    expect(first.assignedStripePriceId).toBe(second.assignedStripePriceId);
    expect(first.stickyAssignmentHash).toBe(second.stickyAssignmentHash);
    expect(first.stickyAssignmentHash).toHaveLength(64);
  });

  it("blocks demographic-proxy targeting under EU AI Act Annex III guard", () => {
    const result = evaluatePricingPaywallKit({
      tenantId: "org_pricing",
      experimentKey: "exp-pricing-v1",
      accountId: "acct_proxy_1",
      cohortId: "cohort_2026_12",
      cohortOnlyRollout: true,
      legalSignOffActor: "legal@strataiq.io",
      usesDemographicProxyTargeting: true,
      priceArms: baseArms,
    });

    expect(result.fairnessStatus).toBe("BLOCKED_DEMOGRAPHIC_PROXY");
    expect(result.assignedStripePriceId).toBeNull();
  });

  it("blocks non-cohort rollouts and missing legal sign-off", () => {
    const nonCohort = evaluatePricingPaywallKit({
      tenantId: "org_pricing",
      experimentKey: "exp-pricing-v1",
      accountId: "acct_1",
      cohortId: "cohort_2026_12",
      cohortOnlyRollout: false,
      legalSignOffActor: "legal@strataiq.io",
      usesDemographicProxyTargeting: false,
      priceArms: baseArms,
    });
    expect(nonCohort.fairnessStatus).toBe("BLOCKED_COHORT_FAIRNESS");

    const noLegal = evaluatePricingPaywallKit({
      tenantId: "org_pricing",
      experimentKey: "exp-pricing-v1",
      accountId: "acct_1",
      cohortId: "cohort_2026_12",
      cohortOnlyRollout: true,
      usesDemographicProxyTargeting: false,
      priceArms: baseArms,
    });
    expect(noLegal.fairnessStatus).toBe("AWAITING_LEGAL_SIGNOFF");
  });

  it("rejects invalid arm weight sum with 400 domain error", () => {
    expect(() =>
      evaluatePricingPaywallKit({
        tenantId: "org_pricing",
        experimentKey: "exp-pricing-v1",
        accountId: "acct_1",
        cohortId: "cohort_2026_12",
        cohortOnlyRollout: true,
        legalSignOffActor: "legal@strataiq.io",
        usesDemographicProxyTargeting: false,
        priceArms: [
          { ...baseArms[0], weightPct: 30 },
          { ...baseArms[1], weightPct: 30 },
        ],
      }),
    ).toThrow(Growth2DomainError);
  });
});
