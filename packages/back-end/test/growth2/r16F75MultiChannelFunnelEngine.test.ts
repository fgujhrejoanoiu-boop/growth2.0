import { createHmac } from "node:crypto";
import {
  evaluateMultiChannelFunnel,
  type MultiChannelFunnelInput,
} from "../../src/services/growth2/r16F75MultiChannelFunnelEngine";

describe("r16F75MultiChannelFunnelEngine", () => {
  const signingSecret = "test-signing-secret-r16-f75";

  const baseInput: MultiChannelFunnelInput = {
    tenantId: "tenant-growth2-01",
    campaignKey: "q4-multi-channel-hero",
    pairs: [
      {
        pairId: "pair-control",
        utmCreativeVariant: "creative-a",
        landingPageVariant: "lp-control",
        clusterDays: 14,
        visits: 1000,
        dealsClosed: 20,
        revenueUsd: 10000,
      },
      {
        pairId: "pair-challenger-1",
        utmCreativeVariant: "creative-b",
        landingPageVariant: "lp-variant-1",
        clusterDays: 14,
        visits: 1000,
        dealsClosed: 30,
        revenueUsd: 15000,
      },
      {
        pairId: "pair-challenger-2",
        utmCreativeVariant: "creative-c",
        landingPageVariant: "lp-variant-2",
        clusterDays: 14,
        visits: 500,
        dealsClosed: 12,
        revenueUsd: 6000,
      },
    ],
  };

  it("selects the winning creative+landing-page pair and computes end-to-end lift", () => {
    const result = evaluateMultiChannelFunnel(baseInput, signingSecret);

    expect(result.campaignKey).toBe("q4-multi-channel-hero");
    expect(result.winningPairId).toBe("pair-challenger-1");
    expect(result.winningCreative).toBe("creative-b");
    expect(result.winningLandingPage).toBe("lp-variant-1");
    expect(result.endToEndLiftPct).toBe(50);
    expect(result.clusterDayAdjusted).toBe(true);
    expect(result.attributionMode).toBe("cluster_day_first_party_utm_join");
    expect(result.degradedFallback).toBe(false);
  });

  it("breaks revenuePerVisit ties using conversionRate", () => {
    const tieInput: MultiChannelFunnelInput = {
      tenantId: "tenant-growth2-01",
      campaignKey: "tie-break-campaign",
      pairs: [
        {
          pairId: "pair-a",
          utmCreativeVariant: "creative-a",
          landingPageVariant: "lp-a",
          clusterDays: 7,
          visits: 1000,
          dealsClosed: 10,
          revenueUsd: 5000,
        },
        {
          pairId: "pair-b",
          utmCreativeVariant: "creative-b",
          landingPageVariant: "lp-b",
          clusterDays: 7,
          visits: 1000,
          dealsClosed: 15,
          revenueUsd: 5000,
        },
      ],
    };

    const result = evaluateMultiChannelFunnel(tieInput, signingSecret);
    expect(result.winningPairId).toBe("pair-b");
    expect(result.endToEndLiftPct).toBe(0);
  });

  it("uses last_touch_summary_fallback and disables clusterDayAdjusted in degraded mode", () => {
    const result = evaluateMultiChannelFunnel(baseInput, signingSecret, true);

    expect(result.clusterDayAdjusted).toBe(false);
    expect(result.attributionMode).toBe("last_touch_summary_fallback");
    expect(result.degradedFallback).toBe(true);
  });

  it("rejects zero visits with Invalid multi-channel funnel inputs", () => {
    const invalidInput: MultiChannelFunnelInput = {
      tenantId: "tenant-growth2-01",
      campaignKey: "invalid-visits-campaign",
      pairs: [
        {
          pairId: "pair-zero-visits",
          utmCreativeVariant: "creative-a",
          landingPageVariant: "lp-a",
          clusterDays: 7,
          visits: 0,
          dealsClosed: 0,
          revenueUsd: 0,
        },
      ],
    };

    expect(() =>
      evaluateMultiChannelFunnel(invalidInput, signingSecret),
    ).toThrow("Invalid multi-channel funnel inputs");
  });

  it("produces a verifiable SHA-256 auditChecksum and HMAC-SHA256 hubSignature", () => {
    const result = evaluateMultiChannelFunnel(baseInput, signingSecret);

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    const expectedSignature = createHmac("sha256", signingSecret)
      .update(result.auditChecksum)
      .digest("hex");
    expect(result.hubSignature).toBe(expectedSignature);

    const wrongSignature = createHmac("sha256", "different-secret")
      .update(result.auditChecksum)
      .digest("hex");
    expect(result.hubSignature).not.toBe(wrongSignature);
  });
});
