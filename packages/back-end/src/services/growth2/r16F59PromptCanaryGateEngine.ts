import { createHash, createHmac } from "node:crypto";

export type PromptCanaryGateDecision =
  | "PROMOTE"
  | "HOLD_DWELL"
  | "ROLLBACK_HALT";

export interface PromptCanaryGateInput {
  tenantId: string;
  promptVersionId: string;
  dwellMinutes: number;
  hallucinationRate: number;
  maxHallucinationRate: number;
  costPer1kTokensUsd: number;
  maxCostPer1kTokensUsd: number;
}

export interface PromptCanaryGateOutput {
  promptVersionId: string;
  decision: PromptCanaryGateDecision;
  reason: string;
  dwellGuardMet: boolean;
  hallucinationBreach: boolean;
  costBreach: boolean;
  degradedFallback: boolean;
  auditChecksum: string;
  gateSignature: string;
}

const MINIMUM_DWELL_MINUTES = 15;

function validateInputs(
  input: PromptCanaryGateInput,
  signingSecret: string,
): void {
  const numericChecks = [
    Number.isFinite(input.dwellMinutes) && input.dwellMinutes >= 0,
    Number.isFinite(input.hallucinationRate) &&
      input.hallucinationRate >= 0 &&
      input.hallucinationRate <= 1,
    Number.isFinite(input.maxHallucinationRate) &&
      input.maxHallucinationRate >= 0 &&
      input.maxHallucinationRate <= 1,
    Number.isFinite(input.costPer1kTokensUsd) && input.costPer1kTokensUsd >= 0,
    Number.isFinite(input.maxCostPer1kTokensUsd) &&
      input.maxCostPer1kTokensUsd > 0,
  ];

  if (
    numericChecks.some((valid) => !valid) ||
    !input.tenantId.trim() ||
    !input.promptVersionId.trim() ||
    !signingSecret.trim()
  ) {
    throw new Error("Invalid prompt canary gate inputs");
  }
}

export function evaluatePromptCanaryGate(
  input: PromptCanaryGateInput,
  signingSecret: string,
  degraded?: boolean,
): PromptCanaryGateOutput {
  validateInputs(input, signingSecret);

  const degradedFallback = Boolean(degraded);
  const dwellGuardMet = input.dwellMinutes >= MINIMUM_DWELL_MINUTES;
  const hallucinationBreach =
    input.hallucinationRate > input.maxHallucinationRate;
  const costBreach = input.costPer1kTokensUsd > input.maxCostPer1kTokensUsd;

  let decision: PromptCanaryGateDecision;
  let reason: string;

  if (hallucinationBreach || costBreach) {
    decision = "ROLLBACK_HALT";
    reason = "Guardrail breached";
  } else if (degraded === true) {
    decision = "HOLD_DWELL";
    reason = "Degraded mode safe hold";
  } else if (!dwellGuardMet) {
    decision = "HOLD_DWELL";
    reason = "Minimum 15-minute dwell guard not met";
  } else {
    decision = "PROMOTE";
    reason = "All guardrails and 15m dwell satisfied";
  }

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    promptVersionId: input.promptVersionId,
    dwellMinutes: input.dwellMinutes,
    hallucinationRate: input.hallucinationRate,
    maxHallucinationRate: input.maxHallucinationRate,
    costPer1kTokensUsd: input.costPer1kTokensUsd,
    maxCostPer1kTokensUsd: input.maxCostPer1kTokensUsd,
    decision,
    reason,
    dwellGuardMet,
    hallucinationBreach,
    costBreach,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const gateSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    promptVersionId: input.promptVersionId,
    decision,
    reason,
    dwellGuardMet,
    hallucinationBreach,
    costBreach,
    degradedFallback,
    auditChecksum,
    gateSignature,
  };
}
