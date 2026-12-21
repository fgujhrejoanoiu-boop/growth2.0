import { createHmac } from "node:crypto";
import {
  planStaleFlagRemovalSwarm,
  StaleFlagSwarmInput,
} from "../../src/services/growth2/r16F68StaleFlagPrSwarmEngine";

describe("r16F68StaleFlagPrSwarmEngine", () => {
  const testSigningSecret = "unit-test-ephemeral-signing-key-r16f68";

  const baseInput: StaleFlagSwarmInput = {
    tenantId: "org_acme",
    repoName: "acme/web-app",
    staleThresholdDays: 90,
    flags: [
      {
        flagKey: "checkout_v2",
        daysSinceLastChange: 120,
        rolloutPct: 50,
        isDynamicKeyRef: false,
        fileCount: 4,
      },
      {
        flagKey: "dark_mode_legacy",
        daysSinceLastChange: 15,
        rolloutPct: 100,
        isDynamicKeyRef: false,
        fileCount: 2,
      },
      {
        flagKey: "dynamic_pricing_exp",
        daysSinceLastChange: 140,
        rolloutPct: 100,
        isDynamicKeyRef: true,
        fileCount: 7,
      },
      {
        flagKey: "fresh_banner_test",
        daysSinceLastChange: 10,
        rolloutPct: 25,
        isDynamicKeyRef: false,
        fileCount: 1,
      },
    ],
  };

  it("auto-PRs static stale flags, routes dynamic key refs to manualReviewKeys, and ignores fresh flags", () => {
    const result = planStaleFlagRemovalSwarm(baseInput, testSigningSecret);

    expect(result.repoName).toBe("acme/web-app");
    expect(result.autoPrKeys).toEqual(["checkout_v2", "dark_mode_legacy"]);
    expect(result.manualReviewKeys).toEqual(["dynamic_pricing_exp"]);
    expect(result.autoPrKeys).not.toContain("fresh_banner_test");
    expect(result.manualReviewKeys).not.toContain("fresh_banner_test");
    expect(result.staleCount).toBe(3);
    expect(result.dispatchedPrCount).toBe(2);
    expect(result.autoPrRatePct).toBe(66.67);
    expect(result.dispatchMode).toBe("autonomous_mcp_pr_swarm");
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.swarmSignature).toMatch(/^[0-9a-f]{64}$/);
  });

  it("sets dispatchedPrCount to 0 and uses report_only_fallback in degraded mode", () => {
    const result = planStaleFlagRemovalSwarm(
      baseInput,
      testSigningSecret,
      true,
    );

    expect(result.degradedFallback).toBe(true);
    expect(result.dispatchMode).toBe("report_only_fallback");
    expect(result.dispatchedPrCount).toBe(0);
    expect(result.autoPrKeys).toEqual(["checkout_v2", "dark_mode_legacy"]);
    expect(result.manualReviewKeys).toEqual(["dynamic_pricing_exp"]);
    expect(result.staleCount).toBe(3);
  });

  it("produces a verifiable HMAC-SHA256 signature over auditChecksum", () => {
    const result = planStaleFlagRemovalSwarm(baseInput, testSigningSecret);
    const expectedSignature = createHmac("sha256", testSigningSecret)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.swarmSignature).toBe(expectedSignature);

    const differentSecretResult = planStaleFlagRemovalSwarm(
      baseInput,
      "different-ephemeral-signing-key",
    );
    expect(differentSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(differentSecretResult.swarmSignature).not.toBe(
      result.swarmSignature,
    );
  });

  it("returns autoPrRatePct of 100 when no flags are stale", () => {
    const freshOnlyInput: StaleFlagSwarmInput = {
      tenantId: "org_acme",
      repoName: "acme/fresh-service",
      staleThresholdDays: 60,
      flags: [
        {
          flagKey: "new_search_algo",
          daysSinceLastChange: 12,
          rolloutPct: 40,
          isDynamicKeyRef: false,
          fileCount: 3,
        },
      ],
    };

    const result = planStaleFlagRemovalSwarm(freshOnlyInput, testSigningSecret);

    expect(result.staleCount).toBe(0);
    expect(result.autoPrKeys).toEqual([]);
    expect(result.manualReviewKeys).toEqual([]);
    expect(result.dispatchedPrCount).toBe(0);
    expect(result.autoPrRatePct).toBe(100);
  });

  it("throws on invalid stale flag swarm inputs", () => {
    expect(() =>
      planStaleFlagRemovalSwarm(
        { ...baseInput, repoName: "   " },
        testSigningSecret,
      ),
    ).toThrow("Invalid stale flag swarm inputs");

    expect(() =>
      planStaleFlagRemovalSwarm(
        { ...baseInput, staleThresholdDays: 0 },
        testSigningSecret,
      ),
    ).toThrow("Invalid stale flag swarm inputs");

    expect(() =>
      planStaleFlagRemovalSwarm({ ...baseInput, flags: [] }, testSigningSecret),
    ).toThrow("Invalid stale flag swarm inputs");
  });
});
