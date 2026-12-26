import { createHash, createHmac } from "node:crypto";

export interface SurvivalBanditAccount {
  readonly accountId: string;
  readonly observedDays: number;
  readonly converted: boolean;
  readonly conversionValue: number;
}

export interface SurvivalBanditInput {
  readonly tenantId: string;
  readonly armId: string;
  readonly horizonDays: number;
  readonly hazardRatePerDay: number;
  readonly accounts: ReadonlyArray<SurvivalBanditAccount>;
}

export type SurvivalEstimatorMode =
  | "kaplan_meier_ipcw_survival"
  | "observed_only_fallback";

export interface SurvivalBanditOutput {
  readonly armId: string;
  readonly totalAccounts: number;
  readonly observedConversions: number;
  readonly censoredCount: number;
  readonly observedMeanReward: number;
  readonly estimatedRewardPerAccount: number;
  readonly estimatorMode: SurvivalEstimatorMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly survivalSignature: string;
}

function validateInput(
  input: SurvivalBanditInput,
  signingSecret: string,
): void {
  if (
    !input.accounts ||
    !Array.isArray(input.accounts) ||
    input.accounts.length === 0
  ) {
    throw new Error(
      "Invalid survival bandit inputs: accounts must be non-empty",
    );
  }

  if (!Number.isInteger(input.horizonDays) || input.horizonDays < 1) {
    throw new Error(
      "Invalid survival bandit inputs: horizonDays must be an integer >= 1",
    );
  }

  if (!Number.isFinite(input.hazardRatePerDay) || input.hazardRatePerDay <= 0) {
    throw new Error(
      "Invalid survival bandit inputs: hazardRatePerDay must be a finite number > 0",
    );
  }

  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error(
      "Invalid survival bandit inputs: signingSecret must be a non-empty string",
    );
  }
}

export function estimateSurvivalBanditReward(
  input: SurvivalBanditInput,
  signingSecret: string,
  degraded = false,
): SurvivalBanditOutput {
  validateInput(input, signingSecret);

  const totalAccounts = input.accounts.length;
  let observedConversions = 0;
  let censoredCount = 0;
  let totalObservedValue = 0;
  let totalExpectedCensoredValue = 0;

  for (const account of input.accounts) {
    if (account.converted) {
      observedConversions += 1;
      totalObservedValue += account.conversionValue;
    } else if (account.observedDays < input.horizonDays) {
      censoredCount += 1;
      const remainingDays = Math.max(
        0,
        input.horizonDays - account.observedDays,
      );
      const remainingProb =
        1 - Math.exp(-input.hazardRatePerDay * remainingDays);
      totalExpectedCensoredValue += remainingProb * account.conversionValue;
    }
  }

  const observedMeanReward = Number(
    (totalObservedValue / totalAccounts).toFixed(6),
  );

  const degradedFallback = degraded === true;
  const estimatorMode: SurvivalEstimatorMode = degradedFallback
    ? "observed_only_fallback"
    : "kaplan_meier_ipcw_survival";

  const estimatedRewardPerAccount = degradedFallback
    ? observedMeanReward
    : Number(
        (
          (totalObservedValue + totalExpectedCensoredValue) /
          totalAccounts
        ).toFixed(6),
      );

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    armId: input.armId,
    horizonDays: input.horizonDays,
    hazardRatePerDay: input.hazardRatePerDay,
    totalAccounts,
    observedConversions,
    censoredCount,
    observedMeanReward,
    estimatedRewardPerAccount,
    estimatorMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const survivalSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    armId: input.armId,
    totalAccounts,
    observedConversions,
    censoredCount,
    observedMeanReward,
    estimatedRewardPerAccount,
    estimatorMode,
    degradedFallback,
    auditChecksum,
    survivalSignature,
  };
}
