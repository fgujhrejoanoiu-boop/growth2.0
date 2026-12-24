import { z } from "zod";

export const growth2Batch16FeatureIdSchema = z.enum([
  "R16-F76",
  "R16-F77",
  "R16-F78",
  "R16-F79",
  "R16-F80",
]);

export const growth2F76ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  experimentKey: z.string().min(1).max(128),
  accountId: z.string().min(1).max(128),
  cohortId: z.string().min(1).max(128),
  cohortOnlyRollout: z.boolean(),
  legalSignOffActor: z.string().min(1).max(128).optional(),
  usesDemographicProxyTargeting: z.boolean(),
  priceArms: z
    .array(
      z.object({
        armKey: z.string().min(1).max(64),
        stripePriceId: z.string().min(1).max(128),
        monthlyPriceUsd: z.number().positive(),
        bookingCadenceDays: z.number().int().positive(),
        weightPct: z.number().gt(0).lte(100),
      }),
    )
    .min(2)
    .max(10),
});

export const growth2F77ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  deploymentName: z.string().min(1).max(128),
  adapterEngine: z.enum(["prisma", "drizzle"]),
  rlsEnabled: z.boolean(),
  mongoDisabled: z.boolean(),
  samples: z
    .array(
      z.object({
        collectionName: z.string().min(1).max(128),
        mongoRowCount: z.number().int().min(0),
        postgresRowCount: z.number().int().min(0),
        mongoDigestHex: z.string().min(8).max(128),
        postgresDigestHex: z.string().min(8).max(128),
      }),
    )
    .min(1)
    .max(100),
});

export const growth2F78ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  benchmarkName: z.string().min(1).max(160),
  industryVertical: z.string().min(1).max(128),
  optInOrgCount: z.number().int().min(0),
  rawMeanWinRate: z.number().min(0).max(1),
  rawMedianMdePct: z.number().min(0).max(100),
  epsilon: z.number().positive(),
  sensitivity: z.number().positive(),
  deterministicSeed: z.string().min(1).max(128).optional(),
});

export const growth2F79ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  workloadName: z.string().min(1).max(160),
  requestedModels: z.array(z.string().min(1).max(128)).min(1).max(32),
  hardwareTier: z.enum([
    "budget-cpu-light",
    "balanced-a40-l40s",
    "enterprise-h100",
  ]),
  monthlyEvals: z.number().int().positive(),
  revenuePerThousandEvalsUsd: z.number().positive(),
});

export const growth2F80ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  planTitle: z.string().min(1).max(160),
  naturalLanguagePrompt: z.string().min(1).max(2000),
  mcpTool: z.enum([
    "design_experiment_spec",
    "compile_warehouse_sql_metric",
    "configure_bandit_policy",
    "generate_visual_dom_variant",
    "evaluate_cuped_results",
  ]),
  generatedSql: z.string().max(4000).optional(),
  allocatesLiveTraffic: z.boolean(),
  hitlApprovedBy: z.string().min(1).max(128).optional(),
  killSwitchTriggered: z.boolean(),
  srmPValue: z.number().min(0).max(1).optional(),
  guardrailRegressionPct: z.number().min(0).max(100).optional(),
  maxGuardrailRegressionPct: z.number().positive().max(100).optional(),
});
