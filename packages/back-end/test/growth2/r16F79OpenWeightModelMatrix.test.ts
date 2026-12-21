import {
  COMMERCIAL_SAFE_MODELS,
  QUARANTINED_MODEL_TRAPS,
  auditOpenWeightModelMatrix,
} from "back-end/src/services/growth2/r16F79OpenWeightModelMatrixEngine";
import { Growth2DomainError } from "back-end/src/services/growth2ProdRuntime";

describe("r16F79OpenWeightModelMatrixEngine", () => {
  it("approves commercial-safe stack and meets 95% gross margin target at >= $16/1K evals", () => {
    const result = auditOpenWeightModelMatrix({
      tenantId: "tenant_alpha",
      workloadName: "experimentation-copilot",
      requestedModels: [
        "Chronos-2",
        "Toto 2.0",
        "TabPFN-2",
        "LightGBM",
        "Qwen3-Coder-30B-A3B",
      ],
      hardwareTier: "enterprise-h100",
      monthlyEvals: 500_000,
      revenuePerThousandEvalsUsd: 16,
    });

    expect(COMMERCIAL_SAFE_MODELS).toHaveLength(6);
    expect(result.allowed).toBe(true);
    expect(result.quarantinedModels).toEqual([]);
    expect(result.unknownModels).toEqual([]);
    expect(result.approvedModels).toEqual([
      "Chronos-2",
      "Toto 2.0",
      "TabPFN-2",
      "LightGBM",
      "Qwen3-Coder-30B-A3B",
    ]);
    expect(result.estimatedCostPerThousandEvalsUsd).toBe(0.8);
    expect(result.estimatedMonthlyCostUsd).toBe(400);
    expect(result.grossMarginPct).toBe(95);
    expect(result.meetsMarginTarget95Pct).toBe(true);
    expect(result.policyChecksum).toMatch(/^[0-9a-f]{64}$/);
  });

  it("blocks quarantined non-commercial trap models case-insensitively", () => {
    const result = auditOpenWeightModelMatrix({
      tenantId: "tenant_beta",
      workloadName: "forecasting-pipeline",
      requestedModels: [
        "tabpfn-2.5",
        "TabPFN-3.5",
        "timesfm  3.0",
        "Moirai 2.0",
      ],
      hardwareTier: "budget-cpu-light",
      monthlyEvals: 100_000,
      revenuePerThousandEvalsUsd: 16,
    });

    expect(QUARANTINED_MODEL_TRAPS).toContain("TabPFN-2.6");
    expect(QUARANTINED_MODEL_TRAPS).toContain("TabPFN-3.0");
    expect(result.allowed).toBe(false);
    expect(result.approvedModels).toEqual([]);
    expect(result.unknownModels).toEqual([]);
    expect(result.quarantinedModels).toEqual([
      "TabPFN-2.5",
      "TabPFN-3.5",
      "TimesFM 3.0",
      "Moirai 2.0",
    ]);
    expect(
      result.entries.every((e) => e.status === "QUARANTINED_NON_COMMERCIAL"),
    ).toBe(true);
    expect(result.estimatedCostPerThousandEvalsUsd).toBe(0.35);
    expect(result.estimatedMonthlyCostUsd).toBe(35);
    expect(result.grossMarginPct).toBe(97.81);
    expect(result.meetsMarginTarget95Pct).toBe(true);
  });

  it("blocks unknown unaudited models", () => {
    const result = auditOpenWeightModelMatrix({
      tenantId: "tenant_gamma",
      workloadName: "bandit-experiment",
      requestedModels: ["TimesFM 2.5", "MysteryForecast-99B"],
      hardwareTier: "balanced-a40-l40s",
      monthlyEvals: 250_000,
      revenuePerThousandEvalsUsd: 10,
    });

    expect(result.allowed).toBe(false);
    expect(result.approvedModels).toEqual(["TimesFM 2.5"]);
    expect(result.unknownModels).toEqual(["MysteryForecast-99B"]);
    expect(result.quarantinedModels).toEqual([]);
    expect(result.entries[1]).toEqual(
      expect.objectContaining({
        modelName: "MysteryForecast-99B",
        status: "UNKNOWN_UNAUDITED",
        license: "UNAUDITED",
      }),
    );
    expect(result.estimatedCostPerThousandEvalsUsd).toBe(0.55);
    expect(result.estimatedMonthlyCostUsd).toBe(137.5);
    expect(result.grossMarginPct).toBe(94.5);
    expect(result.meetsMarginTarget95Pct).toBe(false);
  });

  it("throws Growth2DomainError(400) for invalid inputs", () => {
    expect(() =>
      auditOpenWeightModelMatrix({
        tenantId: "tenant_err",
        workloadName: "empty-models",
        requestedModels: [],
        hardwareTier: "budget-cpu-light",
        monthlyEvals: 10_000,
        revenuePerThousandEvalsUsd: 20,
      }),
    ).toThrow(Growth2DomainError);

    expect(() =>
      auditOpenWeightModelMatrix({
        tenantId: "tenant_err",
        workloadName: "bad-evals",
        requestedModels: ["LightGBM"],
        hardwareTier: "budget-cpu-light",
        monthlyEvals: 0,
        revenuePerThousandEvalsUsd: 20,
      }),
    ).toThrow(Growth2DomainError);

    expect(() =>
      auditOpenWeightModelMatrix({
        tenantId: "tenant_err",
        workloadName: "bad-revenue",
        requestedModels: ["LightGBM"],
        hardwareTier: "budget-cpu-light",
        monthlyEvals: 10_000,
        revenuePerThousandEvalsUsd: -5,
      }),
    ).toThrow(Growth2DomainError);
  });
});
