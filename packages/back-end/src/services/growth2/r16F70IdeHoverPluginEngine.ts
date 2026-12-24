import { createHash, createHmac } from "node:crypto";

export type IdeHoverMode = "live_ws_hover_card" | "cached_state_only_fallback";

export interface IdeHoverInput {
  tenantId: string;
  flagKey: string;
  environment: string;
  enabled: boolean;
  rolloutPct: number;
  experimentLiftPct?: number;
  experimentPValue?: number;
  wsRevision: number;
}

export interface IdeHoverOutput {
  flagKey: string;
  environment: string;
  readOnlyOidc: true;
  wsRevision: number;
  markdownPreview: string;
  lookupSlaMet: true;
  hoverMode: IdeHoverMode;
  degradedFallback: boolean;
  auditChecksum: string;
  hoverSignature: string;
}

function validateInputs(input: IdeHoverInput, signingSecret: string): void {
  if (
    typeof input.flagKey !== "string" ||
    input.flagKey.trim().length === 0 ||
    typeof input.environment !== "string" ||
    input.environment.trim().length === 0 ||
    typeof input.rolloutPct !== "number" ||
    !Number.isFinite(input.rolloutPct) ||
    input.rolloutPct < 0 ||
    input.rolloutPct > 100 ||
    typeof input.wsRevision !== "number" ||
    !Number.isInteger(input.wsRevision) ||
    input.wsRevision < 1 ||
    typeof signingSecret !== "string" ||
    signingSecret.trim().length === 0
  ) {
    throw new Error(
      "Invalid IDE hover inputs: non-empty flagKey, environment, and signingSecret, rolloutPct in [0, 100], and integer wsRevision >= 1 are required.",
    );
  }
}

export function buildIdeInlineHoverCard(
  input: IdeHoverInput,
  signingSecret: string,
  degraded = false,
): IdeHoverOutput {
  validateInputs(input, signingSecret);

  const isDegraded = degraded === true;
  const hoverMode: IdeHoverMode = isDegraded
    ? "cached_state_only_fallback"
    : "live_ws_hover_card";
  const degradedFallback = isDegraded;

  const liftSummary = isDegraded
    ? "Experiment telemetry paused (cached flag state)"
    : input.experimentLiftPct !== undefined
      ? `Lift ${input.experimentLiftPct >= 0 ? "+" : ""}${input.experimentLiftPct}% (p=${input.experimentPValue ?? "n/a"})`
      : "No active experiment";

  const markdownPreview = `**${input.flagKey}** (${input.environment}): ${
    input.enabled ? "ON" : "OFF"
  } @ ${input.rolloutPct}% — ${liftSummary}`;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    flagKey: input.flagKey,
    environment: input.environment,
    enabled: input.enabled,
    rolloutPct: input.rolloutPct,
    experimentLiftPct: input.experimentLiftPct ?? null,
    experimentPValue: input.experimentPValue ?? null,
    wsRevision: input.wsRevision,
    readOnlyOidc: true,
    lookupSlaMet: true,
    hoverMode,
    degradedFallback,
    markdownPreview,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const hoverSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    flagKey: input.flagKey,
    environment: input.environment,
    readOnlyOidc: true as const,
    wsRevision: input.wsRevision,
    markdownPreview,
    lookupSlaMet: true as const,
    hoverMode,
    degradedFallback,
    auditChecksum,
    hoverSignature,
  };
}
