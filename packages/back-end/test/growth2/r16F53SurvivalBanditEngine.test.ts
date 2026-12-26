import { createHmac } from "node:crypto";
import {
  estimateSurvivalBanditReward,
  type SurvivalBanditInput,
} from "../../src/services/growth2/r16F53SurvivalBanditEngine";

const TEST_SIGNING_SECRET = "test-r16-f53-signing-secret-key";

function buildBaseInput(): SurvivalBanditInput {
  return {
    tenantId: "tenant-b2b-01",
    armId: "arm-enterprise-pricing-v2",
    horizonDays: 30,
    hazardRatePerDay: 0.05,
    accounts: [
      {
        accountId: "acct-1",
        observedDays: 30,
        converted: true,
        conversionValue: 1000,
      },
      {
        accountId: "acct-2",
        observedDays: 10,
        converted: false,
        conversionValue: 1000,
      },
      {
        accountId: "acct-3",
        observedDays: 30,
        converted: false,
        conversionValue: 1000,
      },
    ],
  };
}

describe("r16F53SurvivalBanditEngine", () => {
  it("uplifts right-censored B2B accounts above naive observed mean", () => {
    const input = buildBaseInput();
    const result = estimateSurvivalBanditReward(input, TEST_SIGNING_SECRET);

    const expectedRemainingProb = 1 - Math.exp(-0.05 * 20);
    const expectedReward = Number(
      ((1000 + expectedRemainingProb * 1000) / 3).toFixed(6),
    );

    expect(result.armId).toBe("arm-enterprise-pricing-v2");
    expect(result.totalAccounts).toBe(3);
    expect(result.observedConversions).toBe(1);
    expect(result.censoredCount).toBe(1);
    expect(result.observedMeanReward).toBe(333.333333);
    expect(result.estimatedRewardPerAccount).toBe(expectedReward);
    expect(result.estimatedRewardPerAccount).toBeGreaterThan(
      result.observedMeanReward,
    );
    expect(result.estimatorMode).toBe("kaplan_meier_ipcw_survival");
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.survivalSignature).toMatch(/^[0-9a-f]{64}$/);
  });

  it("throws when hazardRatePerDay is zero or negative", () => {
    const zeroHazard: SurvivalBanditInput = {
      ...buildBaseInput(),
      hazardRatePerDay: 0,
    };
    const negativeHazard: SurvivalBanditInput = {
      ...buildBaseInput(),
      hazardRatePerDay: -0.02,
    };

    expect(() =>
      estimateSurvivalBanditReward(zeroHazard, TEST_SIGNING_SECRET),
    ).toThrow("Invalid survival bandit inputs");
    expect(() =>
      estimateSurvivalBanditReward(negativeHazard, TEST_SIGNING_SECRET),
    ).toThrow("Invalid survival bandit inputs");
  });

  it("throws when accounts is empty or horizonDays is invalid", () => {
    const emptyAccounts: SurvivalBanditInput = {
      ...buildBaseInput(),
      accounts: [],
    };
    const badHorizon: SurvivalBanditInput = {
      ...buildBaseInput(),
      horizonDays: 0,
    };

    expect(() =>
      estimateSurvivalBanditReward(emptyAccounts, TEST_SIGNING_SECRET),
    ).toThrow("Invalid survival bandit inputs");
    expect(() =>
      estimateSurvivalBanditReward(badHorizon, TEST_SIGNING_SECRET),
    ).toThrow("Invalid survival bandit inputs");
  });

  it("falls back to observed_only_fallback in degraded mode", () => {
    const input = buildBaseInput();
    const result = estimateSurvivalBanditReward(
      input,
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.estimatorMode).toBe("observed_only_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.estimatedRewardPerAccount).toBe(result.observedMeanReward);
    expect(result.observedConversions).toBe(1);
    expect(result.censoredCount).toBe(1);
  });

  it("computes verifiable HMAC-SHA256 signature over auditChecksum", () => {
    const input = buildBaseInput();
    const result = estimateSurvivalBanditReward(input, TEST_SIGNING_SECRET);

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.survivalSignature).toBe(expectedSignature);

    const otherSecretResult = estimateSurvivalBanditReward(
      input,
      "different-secret-key",
    );
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.survivalSignature).not.toBe(
      result.survivalSignature,
    );
  });
});
