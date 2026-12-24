import { createHash } from "node:crypto";
import { Growth2DomainError } from "back-end/src/services/growth2ProdRuntime";

export type OpenWeightHardwareTier =
  | "budget-cpu-light"
  | "balanced-a40-l40s"
  | "enterprise-h100";

export interface CommercialSafeModelSpec {
  readonly modelName: string;
  readonly license: string;
  readonly parameterSize: string;
  readonly footprint: string;
  readonly useCase: string;
}

export const COMMERCIAL_SAFE_MODELS: readonly CommercialSafeModelSpec[] = [
  {
    modelName: "Chronos-2",
    license: "Apache-2.0",
    parameterSize: "120M",
    footprint: "CPU/<2GB",
    useCase: "CUPED baseline & holdout counterfactual forecasting",
  },
  {
    modelName: "Toto 2.0",
    license: "Apache-2.0",
    parameterSize: "22M-2.5B",
    footprint: "1-10GB/CPU",
    useCase: "Real-time SRM & guardrail-metric circuit breaking",
  },
  {
    modelName: "TimesFM 2.5",
    license: "Apache-2.0",
    parameterSize: "200M",
    footprint: "CPU/2GB",
    useCase: "Multi-quarter revenue/LTV experiment projection",
  },
  {
    modelName: "TabPFN-2",
    license: "Prior Labs Apache-2.0+attr",
    parameterSize: "Compact",
    footprint: "CPU/4GB",
    useCase: "Zero-shot CATE <=10K rows",
  },
  {
    modelName: "LightGBM",
    license: "MIT",
    parameterSize: "GBDT",
    footprint: "CPU/4GB",
    useCase: "Large-scale CATE & bandits",
  },
  {
    modelName: "Qwen3-Coder-30B-A3B",
    license: "Apache-2.0",
    parameterSize: "30.5B/3.3B active",
    footprint: "20-36GB",
    useCase: "NL-to-metric SQL & automated experiment summaries",
  },
];

export const QUARANTINED_MODEL_TRAPS: readonly string[] = [
  "TabPFN-2.5",
  "TabPFN-2.6",
  "TabPFN-3.0",
  "TabPFN-3.5",
  "TimesFM 3.0",
  "Moirai 2.0",
];

const COST_PER_THOUSAND_EVALS_USD: Readonly<
  Record<OpenWeightHardwareTier, number>
> = {
  "budget-cpu-light": 0.35,
  "balanced-a40-l40s": 0.55,
  "enterprise-h100": 0.8,
};

const RECOMMENDED_COMBO_BY_TIER: Readonly<
  Record<OpenWeightHardwareTier, readonly string[]>
> = {
  "budget-cpu-light": ["Chronos-2", "Toto 2.0", "TabPFN-2", "LightGBM"],
  "balanced-a40-l40s": [
    "Chronos-2",
    "Toto 2.0",
    "TimesFM 2.5",
    "TabPFN-2",
    "LightGBM",
  ],
  "enterprise-h100": [
    "Chronos-2",
    "Toto 2.0",
    "TimesFM 2.5",
    "TabPFN-2",
    "LightGBM",
    "Qwen3-Coder-30B-A3B",
  ],
};

export interface OpenWeightModelAuditInput {
  readonly tenantId: string;
  readonly workloadName: string;
  readonly requestedModels: readonly string[];
  readonly hardwareTier: OpenWeightHardwareTier;
  readonly monthlyEvals: number;
  readonly revenuePerThousandEvalsUsd: number;
}

export interface ModelAuditEntry {
  readonly modelName: string;
  readonly status:
    | "APPROVED_COMMERCIAL"
    | "QUARANTINED_NON_COMMERCIAL"
    | "UNKNOWN_UNAUDITED";
  readonly license: string;
  readonly reason: string;
}

export interface OpenWeightModelAuditResult {
  readonly workloadName: string;
  readonly hardwareTier: OpenWeightHardwareTier;
  readonly allowed: boolean;
  readonly quarantinedModels: readonly string[];
  readonly approvedModels: readonly string[];
  readonly unknownModels: readonly string[];
  readonly entries: readonly ModelAuditEntry[];
  readonly recommendedCombo: readonly string[];
  readonly estimatedCostPerThousandEvalsUsd: number;
  readonly estimatedMonthlyCostUsd: number;
  readonly grossMarginPct: number;
  readonly meetsMarginTarget95Pct: boolean;
  readonly policyChecksum: string;
}

function normalizeModelName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

const COMMERCIAL_SAFE_INDEX: ReadonlyMap<string, CommercialSafeModelSpec> =
  new Map(
    COMMERCIAL_SAFE_MODELS.map((spec) => [
      normalizeModelName(spec.modelName),
      spec,
    ]),
  );

const QUARANTINED_INDEX: ReadonlyMap<string, string> = new Map(
  QUARANTINED_MODEL_TRAPS.map((name) => [normalizeModelName(name), name]),
);

export function auditOpenWeightModelMatrix(
  input: OpenWeightModelAuditInput,
): OpenWeightModelAuditResult {
  if (input.requestedModels.length === 0) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "requestedModels must contain at least one model",
    );
  }
  if (!Number.isFinite(input.monthlyEvals) || input.monthlyEvals <= 0) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "monthlyEvals must be greater than 0",
    );
  }
  if (
    !Number.isFinite(input.revenuePerThousandEvalsUsd) ||
    input.revenuePerThousandEvalsUsd <= 0
  ) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "revenuePerThousandEvalsUsd must be greater than 0",
    );
  }

  const approvedModels: string[] = [];
  const quarantinedModels: string[] = [];
  const unknownModels: string[] = [];
  const entries: ModelAuditEntry[] = [];

  for (const rawModelName of input.requestedModels) {
    const normalized = normalizeModelName(rawModelName);
    const quarantinedCanonical = QUARANTINED_INDEX.get(normalized);
    if (quarantinedCanonical) {
      quarantinedModels.push(quarantinedCanonical);
      entries.push({
        modelName: quarantinedCanonical,
        status: "QUARANTINED_NON_COMMERCIAL",
        license: "Non-commercial / restricted",
        reason: `Model '${quarantinedCanonical}' is quarantined due to non-commercial licensing restrictions.`,
      });
      continue;
    }

    const approvedSpec = COMMERCIAL_SAFE_INDEX.get(normalized);
    if (approvedSpec) {
      approvedModels.push(approvedSpec.modelName);
      entries.push({
        modelName: approvedSpec.modelName,
        status: "APPROVED_COMMERCIAL",
        license: approvedSpec.license,
        reason: `Approved for commercial deployment (${approvedSpec.useCase}).`,
      });
      continue;
    }

    unknownModels.push(rawModelName);
    entries.push({
      modelName: rawModelName,
      status: "UNKNOWN_UNAUDITED",
      license: "UNAUDITED",
      reason: `Model '${rawModelName}' is not in the audited commercial-safe catalog.`,
    });
  }

  const estimatedCostPerThousandEvalsUsd =
    COST_PER_THOUSAND_EVALS_USD[input.hardwareTier];
  const estimatedMonthlyCostUsd = Number(
    ((input.monthlyEvals / 1000) * estimatedCostPerThousandEvalsUsd).toFixed(4),
  );
  const grossMarginPct = Number(
    (
      ((input.revenuePerThousandEvalsUsd - estimatedCostPerThousandEvalsUsd) /
        input.revenuePerThousandEvalsUsd) *
      100
    ).toFixed(2),
  );
  const meetsMarginTarget95Pct = grossMarginPct >= 95;
  const allowed = quarantinedModels.length === 0 && unknownModels.length === 0;

  const checksumPayload = JSON.stringify({
    workloadName: input.workloadName,
    hardwareTier: input.hardwareTier,
    allowed,
    approvedModels,
    quarantinedModels,
  });
  const policyChecksum = createHash("sha256")
    .update(checksumPayload)
    .digest("hex");

  return {
    workloadName: input.workloadName,
    hardwareTier: input.hardwareTier,
    allowed,
    quarantinedModels,
    approvedModels,
    unknownModels,
    entries,
    recommendedCombo: RECOMMENDED_COMBO_BY_TIER[input.hardwareTier],
    estimatedCostPerThousandEvalsUsd,
    estimatedMonthlyCostUsd,
    grossMarginPct,
    meetsMarginTarget95Pct,
    policyChecksum,
  };
}
