import { createHmac } from "node:crypto";
import {
  compileDecisionRevenueLedger,
  type DecisionRevenueLedgerInput,
} from "../../src/services/growth2/r16F73DecisionRevenueLedgerEngine";

const TEST_SIGNING_SECRET = "test-ledger-signing-key-r16-f73";

function buildBaseInput(
  overrides: Partial<DecisionRevenueLedgerInput> = {},
): DecisionRevenueLedgerInput {
  return {
    tenantId: "tenant_acme",
    fiscalQuarter: "FY26-Q4",
    holdoutCalibrationFactor: 0.75,
    shippedExperiments: [
      {
        experimentKey: "exp-checkout-one-click",
        decision: "SHIP",
        estimatedAnnualizedUsd: 120000.4,
      },
      {
        experimentKey: "exp-pricing-banner",
        decision: "ROLLBACK",
        estimatedAnnualizedUsd: 50000,
      },
      {
        experimentKey: "exp-search-ranking",
        decision: "SHIP",
        estimatedAnnualizedUsd: 80000.2,
      },
      {
        experimentKey: "exp-onboarding-copy",
        decision: "ITERATE",
        estimatedAnnualizedUsd: 15000,
      },
    ],
    ...overrides,
  };
}

describe("compileDecisionRevenueLedger", () => {
  it("aggregates only SHIP experiments and calibrates by holdout factor", () => {
    const input = buildBaseInput();
    const result = compileDecisionRevenueLedger(input, TEST_SIGNING_SECRET);

    expect(result.fiscalQuarter).toBe("FY26-Q4");
    expect(result.loggedCount).toBe(4);
    expect(result.shippedCount).toBe(2);
    expect(result.rawAnnualizedUsd).toBe(200000.6);
    expect(result.effectiveHoldoutFactor).toBe(0.75);
    expect(result.calibratedAnnualizedUsd).toBe(150000.45);
    expect(result.ledgerMode).toBe("holdout_calibrated_pnl");
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.ledgerSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("uses uncalibrated_audit_fallback when degraded mode is enabled", () => {
    const input = buildBaseInput();
    const result = compileDecisionRevenueLedger(
      input,
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.effectiveHoldoutFactor).toBe(1);
    expect(result.rawAnnualizedUsd).toBe(200000.6);
    expect(result.calibratedAnnualizedUsd).toBe(200000.6);
    expect(result.ledgerMode).toBe("uncalibrated_audit_fallback");
    expect(result.degradedFallback).toBe(true);
  });

  it("rejects invalid calibration factors and invalid required inputs", () => {
    expect(() =>
      compileDecisionRevenueLedger(
        buildBaseInput({ holdoutCalibrationFactor: 0 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid decision revenue ledger inputs");

    expect(() =>
      compileDecisionRevenueLedger(
        buildBaseInput({ holdoutCalibrationFactor: -0.25 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid decision revenue ledger inputs");

    expect(() =>
      compileDecisionRevenueLedger(
        buildBaseInput({ holdoutCalibrationFactor: 1.01 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid decision revenue ledger inputs");

    expect(() =>
      compileDecisionRevenueLedger(
        buildBaseInput({ fiscalQuarter: "   " }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid decision revenue ledger inputs");

    expect(() =>
      compileDecisionRevenueLedger(
        buildBaseInput({ shippedExperiments: [] }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid decision revenue ledger inputs");
  });

  it("produces verifiable and secret-dependent HMAC-SHA256 signatures", () => {
    const input = buildBaseInput();
    const first = compileDecisionRevenueLedger(input, TEST_SIGNING_SECRET);
    const second = compileDecisionRevenueLedger(input, TEST_SIGNING_SECRET);
    const otherSecret = compileDecisionRevenueLedger(
      input,
      "different-signing-key-r16-f73",
    );

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(first.auditChecksum)
      .digest("hex");

    expect(first.auditChecksum).toBe(second.auditChecksum);
    expect(first.ledgerSignature).toBe(second.ledgerSignature);
    expect(first.ledgerSignature).toBe(expectedSignature);

    expect(otherSecret.auditChecksum).toBe(first.auditChecksum);
    expect(otherSecret.ledgerSignature).not.toBe(first.ledgerSignature);
  });
});
