import { createHash, createHmac } from "node:crypto";

export type HypothesisAdvisorMode =
  | "explicit_mde_power_solver"
  | "conservative_power_fallback";

export interface HypothesisPowerInput {
  tenantId: string;
  hypothesisTitle: string;
  baselineRate: number;
  mdeRelPct: number;
  dailyTrafficPerVariant: number;
  plannedDurationDays: number;
  alpha?: number;
  power?: number;
}

export interface HypothesisPowerOutput {
  hypothesisTitle: string;
  requiredSamplePerVariant: number;
  estimatedDays: number;
  isUnderpowered: boolean;
  explicitFormula: string;
  advisorMode: HypothesisAdvisorMode;
  degradedFallback: boolean;
  auditChecksum: string;
  advisorSignature: string;
}

const EXPLICIT_FORMULA =
  "n = ceil((z_alpha + z_beta)^2 * (p0(1-p0) + p1(1-p1)) / (p1 - p0)^2)";

const DEGRADED_SAFETY_MARGIN = 1.25;

export function evaluateHypothesisPower(
  input: HypothesisPowerInput,
  signingSecret: string,
  degraded = false,
): HypothesisPowerOutput {
  const titleValid =
    typeof input.hypothesisTitle === "string" &&
    input.hypothesisTitle.trim().length > 0;
  const baselineValid =
    Number.isFinite(input.baselineRate) &&
    input.baselineRate > 0 &&
    input.baselineRate < 1;
  const mdeValid = Number.isFinite(input.mdeRelPct) && input.mdeRelPct > 0;
  const trafficValid =
    Number.isFinite(input.dailyTrafficPerVariant) &&
    input.dailyTrafficPerVariant > 0;
  const durationValid =
    Number.isFinite(input.plannedDurationDays) && input.plannedDurationDays > 0;

  if (
    !titleValid ||
    !baselineValid ||
    !mdeValid ||
    !trafficValid ||
    !durationValid
  ) {
    throw new Error("Invalid hypothesis power inputs");
  }

  const alpha = input.alpha ?? 0.05;
  const power = input.power ?? 0.8;

  const zAlpha = alpha <= 0.01 ? 2.5758 : 1.96;
  const zBeta = power >= 0.9 ? 1.2816 : 0.8416;

  const p0 = input.baselineRate;
  const p1 = Math.min(0.9999, p0 * (1 + input.mdeRelPct / 100));
  const delta = Math.abs(p1 - p0);

  if (delta === 0) {
    throw new Error("Invalid hypothesis power inputs");
  }

  const baseRequired = Math.ceil(
    (Math.pow(zAlpha + zBeta, 2) * (p0 * (1 - p0) + p1 * (1 - p1))) /
      (delta * delta),
  );

  const degradedFallback = Boolean(degraded);
  const requiredSamplePerVariant = degradedFallback
    ? Math.ceil(baseRequired * DEGRADED_SAFETY_MARGIN)
    : baseRequired;
  const advisorMode: HypothesisAdvisorMode = degradedFallback
    ? "conservative_power_fallback"
    : "explicit_mde_power_solver";

  const estimatedDays = Math.ceil(
    requiredSamplePerVariant / input.dailyTrafficPerVariant,
  );
  const isUnderpowered = input.plannedDurationDays < estimatedDays;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    hypothesisTitle: input.hypothesisTitle,
    baselineRate: p0,
    mdeRelPct: input.mdeRelPct,
    alpha,
    power,
    dailyTrafficPerVariant: input.dailyTrafficPerVariant,
    plannedDurationDays: input.plannedDurationDays,
    requiredSamplePerVariant,
    estimatedDays,
    isUnderpowered,
    explicitFormula: EXPLICIT_FORMULA,
    advisorMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");

  const advisorSignature = createHmac("sha256", signingSecret)
    .update(canonicalPayload, "utf8")
    .digest("hex");

  return {
    hypothesisTitle: input.hypothesisTitle,
    requiredSamplePerVariant,
    estimatedDays,
    isUnderpowered,
    explicitFormula: EXPLICIT_FORMULA,
    advisorMode,
    degradedFallback,
    auditChecksum,
    advisorSignature,
  };
}
