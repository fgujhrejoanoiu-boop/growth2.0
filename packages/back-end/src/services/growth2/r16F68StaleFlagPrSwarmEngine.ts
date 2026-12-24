import { createHash, createHmac } from "node:crypto";

export interface StaleFlagCandidate {
  readonly flagKey: string;
  readonly daysSinceLastChange: number;
  readonly rolloutPct: number;
  readonly isDynamicKeyRef: boolean;
  readonly fileCount: number;
}

export interface StaleFlagSwarmInput {
  readonly tenantId: string;
  readonly repoName: string;
  readonly staleThresholdDays: number;
  readonly flags: ReadonlyArray<StaleFlagCandidate>;
}

export type StaleFlagDispatchMode =
  | "autonomous_mcp_pr_swarm"
  | "report_only_fallback";

export interface StaleFlagSwarmOutput {
  readonly repoName: string;
  readonly staleCount: number;
  readonly autoPrKeys: ReadonlyArray<string>;
  readonly manualReviewKeys: ReadonlyArray<string>;
  readonly dispatchedPrCount: number;
  readonly autoPrRatePct: number;
  readonly dispatchMode: StaleFlagDispatchMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly swarmSignature: string;
}

export function planStaleFlagRemovalSwarm(
  input: StaleFlagSwarmInput,
  signingSecret: string,
  degraded?: boolean,
): StaleFlagSwarmOutput {
  if (
    !input.repoName ||
    input.repoName.trim().length === 0 ||
    !Number.isFinite(input.staleThresholdDays) ||
    input.staleThresholdDays <= 0 ||
    !Array.isArray(input.flags) ||
    input.flags.length === 0
  ) {
    throw new Error(
      "Invalid stale flag swarm inputs: repoName must be non-empty, staleThresholdDays must be > 0, and flags must be non-empty.",
    );
  }

  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error(
      "Invalid stale flag swarm inputs: signingSecret must be non-empty.",
    );
  }

  const autoPrKeys: string[] = [];
  const manualReviewKeys: string[] = [];

  for (const flag of input.flags) {
    const isStale =
      flag.daysSinceLastChange >= input.staleThresholdDays ||
      flag.rolloutPct === 100;

    if (!isStale) {
      continue;
    }

    if (flag.isDynamicKeyRef) {
      manualReviewKeys.push(flag.flagKey);
    } else {
      autoPrKeys.push(flag.flagKey);
    }
  }

  const staleCount = autoPrKeys.length + manualReviewKeys.length;
  const autoPrRatePct =
    staleCount === 0
      ? 100
      : Number(((autoPrKeys.length / staleCount) * 100).toFixed(2));

  const degradedFallback = degraded === true;
  const dispatchMode: StaleFlagDispatchMode = degradedFallback
    ? "report_only_fallback"
    : "autonomous_mcp_pr_swarm";
  const dispatchedPrCount = degradedFallback ? 0 : autoPrKeys.length;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    repoName: input.repoName,
    staleThresholdDays: input.staleThresholdDays,
    staleCount,
    autoPrKeys,
    manualReviewKeys,
    dispatchedPrCount,
    autoPrRatePct,
    dispatchMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const swarmSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    repoName: input.repoName,
    staleCount,
    autoPrKeys,
    manualReviewKeys,
    dispatchedPrCount,
    autoPrRatePct,
    dispatchMode,
    degradedFallback,
    auditChecksum,
    swarmSignature,
  };
}
