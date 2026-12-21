import { createHash, createHmac } from "node:crypto";

export type ExperimentDecision = "SHIP" | "ROLLBACK" | "ITERATE";

export type DecisionRevenueLedgerMode =
  | "holdout_calibrated_pnl"
  | "uncalibrated_audit_fallback";

export interface ShippedExperimentEntry {
  readonly experimentKey: string;
  readonly decision: ExperimentDecision;
  readonly estimatedAnnualizedUsd: number;
}

export interface DecisionRevenueLedgerInput {
  readonly tenantId: string;
  readonly fiscalQuarter: string;
  readonly holdoutCalibrationFactor: number;
  readonly shippedExperiments: ReadonlyArray<ShippedExperimentEntry>;
}

export interface DecisionRevenueLedgerOutput {
  readonly fiscalQuarter: string;
  readonly loggedCount: number;
  readonly shippedCount: number;
  readonly rawAnnualizedUsd: number;
  readonly calibratedAnnualizedUsd: number;
  readonly effectiveHoldoutFactor: number;
  readonly ledgerMode: DecisionRevenueLedgerMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly ledgerSignature: string;
}

export function compileDecisionRevenueLedger(
  input: DecisionRevenueLedgerInput,
  signingSecret: string,
  degraded?: boolean,
): DecisionRevenueLedgerOutput {
  if (
    !input.fiscalQuarter ||
    input.fiscalQuarter.trim().length === 0 ||
    !Number.isFinite(input.holdoutCalibrationFactor) ||
    input.holdoutCalibrationFactor <= 0 ||
    input.holdoutCalibrationFactor > 1 ||
    !Array.isArray(input.shippedExperiments) ||
    input.shippedExperiments.length === 0
  ) {
    throw new Error("Invalid decision revenue ledger inputs");
  }

  const shippedOnly = input.shippedExperiments.filter(
    (entry) => entry.decision === "SHIP",
  );
  const shippedCount = shippedOnly.length;

  const rawAnnualizedUsd = Number(
    shippedOnly
      .reduce((sum, entry) => sum + entry.estimatedAnnualizedUsd, 0)
      .toFixed(2),
  );

  const degradedFallback = Boolean(degraded);
  const effectiveHoldoutFactor = degradedFallback
    ? 1
    : input.holdoutCalibrationFactor;
  const ledgerMode: DecisionRevenueLedgerMode = degradedFallback
    ? "uncalibrated_audit_fallback"
    : "holdout_calibrated_pnl";

  const calibratedAnnualizedUsd = Number(
    (rawAnnualizedUsd * effectiveHoldoutFactor).toFixed(2),
  );

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    fiscalQuarter: input.fiscalQuarter,
    loggedCount: input.shippedExperiments.length,
    shippedCount,
    rawAnnualizedUsd,
    calibratedAnnualizedUsd,
    effectiveHoldoutFactor,
    ledgerMode,
    degradedFallback,
    shippedExperiments: input.shippedExperiments.map((entry) => ({
      experimentKey: entry.experimentKey,
      decision: entry.decision,
      estimatedAnnualizedUsd: entry.estimatedAnnualizedUsd,
    })),
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const ledgerSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    fiscalQuarter: input.fiscalQuarter,
    loggedCount: input.shippedExperiments.length,
    shippedCount,
    rawAnnualizedUsd,
    calibratedAnnualizedUsd,
    effectiveHoldoutFactor,
    ledgerMode,
    degradedFallback,
    auditChecksum,
    ledgerSignature,
  };
}
