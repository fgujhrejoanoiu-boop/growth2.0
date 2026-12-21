import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface ChaosFaultInjectionInput {
  readonly tenantId: string;
  readonly flagKey: string;
  readonly requestedTrafficPct: number;
  readonly internalCohortOnly: boolean;
  readonly delayMs: number;
  readonly http500Rate: number;
  readonly killSwitchTriggered: boolean;
}

export interface ChaosFaultInjectionOutput {
  readonly flagKey: string;
  readonly effectiveTrafficPct: number;
  readonly maxAllowedTrafficPct: number;
  readonly chaosActive: boolean;
  readonly killSwitchSlaSeconds: number;
  readonly chaosMode: "internal_cohort_fault_rule" | "kill_switch_off_fallback";
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly chaosSignature: string;
}

const MAX_CHAOS_TRAFFIC_PCT = 1;

/**
 * R16-F71 Synthetic Load & Chaos Fault-Injection Flag Mode.
 * Enforces mandatory 1% max blast-radius cap and strict internal-cohort guard,
 * with <5s kill-switch fallback to 0% chaos traffic.
 */
export function evaluateChaosFaultInjection(
  input: ChaosFaultInjectionInput,
  signingSecret: string,
  degraded = false,
): ChaosFaultInjectionOutput {
  if (!input.internalCohortOnly) {
    throw new Growth2DomainError(
      400,
      "CHAOS_INTERNAL_COHORT_REQUIRED",
      "Chaos fault injection must target internalCohortOnly=true",
    );
  }
  if (input.requestedTrafficPct > MAX_CHAOS_TRAFFIC_PCT) {
    throw new Growth2DomainError(
      400,
      "CHAOS_BLAST_RADIUS_EXCEEDED",
      `Chaos fault injection traffic cannot exceed mandatory ${MAX_CHAOS_TRAFFIC_PCT}% cap`,
    );
  }

  const halted = degraded || input.killSwitchTriggered;
  const effectiveTrafficPct = halted ? 0 : input.requestedTrafficPct;
  const chaosMode = halted
    ? "kill_switch_off_fallback"
    : "internal_cohort_fault_rule";

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    flagKey: input.flagKey,
    effectiveTrafficPct,
    delayMs: input.delayMs,
    http500Rate: input.http500Rate,
    chaosMode,
  });
  const chaosSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    flagKey: input.flagKey,
    effectiveTrafficPct,
    maxAllowedTrafficPct: MAX_CHAOS_TRAFFIC_PCT,
    chaosActive: !halted && effectiveTrafficPct > 0,
    killSwitchSlaSeconds: 5,
    chaosMode,
    degradedFallback: degraded,
    auditChecksum,
    chaosSignature,
  };
}
