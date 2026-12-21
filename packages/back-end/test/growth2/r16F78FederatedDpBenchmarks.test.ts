import {
  MAX_EPSILON_BUDGET,
  MIN_K_ANONYMITY_COHORTS,
  computeFederatedDpBenchmark,
} from "back-end/src/services/growth2/r16F78FederatedDpBenchmarksEngine";
import { Growth2DomainError } from "back-end/src/services/growth2ProdRuntime";

describe("r16F78FederatedDpBenchmarksEngine", () => {
  const baseInput = {
    tenantId: "tenant_growth_01",
    benchmarkName: "q4_checkout_win_rate",
    industryVertical: "ecommerce",
    optInOrgCount: MIN_K_ANONYMITY_COHORTS,
    rawMeanWinRate: 0.42,
    rawMedianMdePct: 3.5,
    epsilon: 1.0,
    sensitivity: 0.05,
  };

  it("publishes deterministic bounded DP metrics when k-anonymity and privacy budget are satisfied", () => {
    const first = computeFederatedDpBenchmark({
      ...baseInput,
      deterministicSeed: "seed-alpha-2026",
    });
    const second = computeFederatedDpBenchmark({
      ...baseInput,
      deterministicSeed: "seed-alpha-2026",
    });

    expect(first).toEqual(second);
    expect(first.releaseStatus).toBe("PUBLISHED_DP_BENCHMARK");
    expect(first.kAnonymitySatisfied).toBe(true);
    expect(first.privacyBudgetSatisfied).toBe(true);
    expect(first.laplaceScale).toBeCloseTo(0.05, 10);
    expect(first.noisyWinRate).not.toBeNull();
    expect(first.noisyMedianMdePct).not.toBeNull();
    expect(first.noisyWinRate as number).toBeGreaterThanOrEqual(0);
    expect(first.noisyWinRate as number).toBeLessThanOrEqual(1);
    expect(first.noisyMedianMdePct as number).toBeGreaterThanOrEqual(0);
    expect(first.noisyMedianMdePct as number).toBeLessThanOrEqual(100);
    expect(first.attestationHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("supports non-deterministic entropy when deterministicSeed is omitted", () => {
    const result = computeFederatedDpBenchmark(baseInput);

    expect(result.releaseStatus).toBe("PUBLISHED_DP_BENCHMARK");
    expect(result.noisyWinRate).not.toBeNull();
    expect(result.noisyMedianMdePct).not.toBeNull();
    expect(result.noisyWinRate as number).toBeGreaterThanOrEqual(0);
    expect(result.noisyWinRate as number).toBeLessThanOrEqual(1);
    expect(result.noisyMedianMdePct as number).toBeGreaterThanOrEqual(0);
    expect(result.noisyMedianMdePct as number).toBeLessThanOrEqual(100);
  });

  it("suppresses output with zero raw leakage when optInOrgCount is below MIN_K_ANONYMITY_COHORTS", () => {
    const low = computeFederatedDpBenchmark({
      ...baseInput,
      optInOrgCount: MIN_K_ANONYMITY_COHORTS - 1,
      rawMeanWinRate: 0.12,
      rawMedianMdePct: 1.5,
    });
    const high = computeFederatedDpBenchmark({
      ...baseInput,
      optInOrgCount: MIN_K_ANONYMITY_COHORTS - 1,
      rawMeanWinRate: 0.89,
      rawMedianMdePct: 14.2,
    });

    expect(low.releaseStatus).toBe("SUPPRESSED_K_ANONYMITY");
    expect(low.kAnonymitySatisfied).toBe(false);
    expect(low.privacyBudgetSatisfied).toBe(true);
    expect(low.noisyWinRate).toBeNull();
    expect(low.noisyMedianMdePct).toBeNull();
    expect(low.attestationHash).toBe(high.attestationHash);
  });

  it("blocks output when epsilon exceeds MAX_EPSILON_BUDGET", () => {
    const result = computeFederatedDpBenchmark({
      ...baseInput,
      epsilon: MAX_EPSILON_BUDGET + 0.01,
    });

    expect(result.releaseStatus).toBe("BLOCKED_PRIVACY_BUDGET");
    expect(result.privacyBudgetSatisfied).toBe(false);
    expect(result.kAnonymitySatisfied).toBe(true);
    expect(result.noisyWinRate).toBeNull();
    expect(result.noisyMedianMdePct).toBeNull();
    expect(result.attestationHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it.each([
    ["epsilon <= 0", { epsilon: 0 }],
    ["negative epsilon", { epsilon: -1 }],
    ["sensitivity <= 0", { sensitivity: 0 }],
    ["optInOrgCount < 0", { optInOrgCount: -1 }],
    ["rawMeanWinRate > 1", { rawMeanWinRate: 1.01 }],
    ["rawMeanWinRate < 0", { rawMeanWinRate: -0.01 }],
    ["rawMedianMdePct < 0", { rawMedianMdePct: -0.5 }],
  ])(
    "throws Growth2DomainError(400) for invalid input: %s",
    (_label, patch) => {
      expect(() =>
        computeFederatedDpBenchmark({
          ...baseInput,
          ...patch,
        }),
      ).toThrow(Growth2DomainError);

      try {
        computeFederatedDpBenchmark({
          ...baseInput,
          ...patch,
        });
      } catch (err) {
        expect(err).toBeInstanceOf(Growth2DomainError);
        expect((err as Growth2DomainError).statusCode).toBe(400);
      }
    },
  );
});
