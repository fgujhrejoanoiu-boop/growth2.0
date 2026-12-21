import { z } from "zod";

export const growth2FeatureIdSchema = z.enum([
  "R16-F01",
  "R16-F02",
  "R16-F03",
  "R16-F04",
  "R16-F05",
]);

export const growth2RecordStatusSchema = z.enum([
  "ACTIVE",
  "DEGRADED_FALLBACK",
  "ARCHIVED",
]);

export const growth2CreateRecordBodySchema = z.object({
  id: z.string().min(1).max(128).optional(),
  name: z.string().min(1).max(200),
  payload: z.record(z.string(), z.unknown()),
  tokenCost: z.number().int().min(0).max(1_000_000).optional(),
  degradedOverride: z.boolean().optional(),
});

export const growth2UpdateRecordBodySchema = z.object({
  name: z.string().min(1).max(200).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  status: growth2RecordStatusSchema.optional(),
  expectedVersion: z.number().int().min(1),
});

export const growth2ListRecordsQuerySchema = z.object({
  status: growth2RecordStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const growth2RecordIdParamsSchema = z.object({
  id: z.string().min(1).max(128),
});

export const growth2F01EvalArmSchema = z.object({
  armId: z.string().min(1).max(64),
  promptTemplate: z.string().min(1).max(4000),
  modelName: z.string().min(1).max(128),
  scores: z.array(z.number().min(0).max(1)).min(1),
  tokenUsage: z.number().int().min(0),
  latencyMs: z.number().min(0).optional(),
});

export const growth2F01ExecuteBodySchema = z.object({
  name: z.string().min(1).max(200),
  experimentKey: z.string().min(1).max(128),
  arms: z.array(growth2F01EvalArmSchema).min(2).max(20),
  tokenBudgetLimit: z.number().int().min(1).max(10_000_000).optional(),
});

export const growth2F02RuleSchema = z.object({
  attribute: z.string().min(1).max(64),
  operator: z.enum(["eq", "in", "contains", "gt", "lt"]),
  value: z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.array(z.union([z.string(), z.number()])),
  ]),
});

export const growth2F02ExecuteBodySchema = z.object({
  name: z.string().min(1).max(200),
  flagKey: z.string().min(1).max(128),
  subjectId: z.string().min(1).max(128),
  attributes: z.record(z.string(), z.unknown()),
  rules: z.array(growth2F02RuleSchema).max(50),
  rolloutPercentage: z.number().min(0).max(100),
  enabledValue: z.unknown(),
  defaultValue: z.unknown(),
});

export const growth2F03ObservationSchema = z.object({
  unitId: z.string().min(1).max(128),
  preMetricX: z.number().finite(),
  postMetricY: z.number().finite(),
});

export const growth2F03ExecuteBodySchema = z.object({
  name: z.string().min(1).max(200),
  metricKey: z.string().min(1).max(128),
  observations: z.array(growth2F03ObservationSchema).min(2).max(5000),
  ridgeLambda: z.number().min(0).max(1000).optional(),
});

export const growth2F04ExecuteBodySchema = z.object({
  name: z.string().min(1).max(200),
  experimentKey: z.string().min(1).max(128),
  controlN: z.number().int().min(1),
  treatmentN: z.number().int().min(1),
  controlMean: z.number().finite(),
  treatmentMean: z.number().finite(),
  controlVariance: z.number().positive(),
  treatmentVariance: z.number().positive(),
  alpha: z.number().gt(0).lt(1),
  tauSq: z.number().positive(),
});

export const growth2F05ExecuteBodySchema = z.object({
  name: z.string().min(1).max(200),
  policyKey: z.string().min(1).max(128),
  contextVector: z.array(z.number().finite()).min(1).max(64),
  explorationAlpha: z.number().min(0).max(20),
  slateSize: z.number().int().min(1).max(20),
  arms: z
    .array(
      z.object({
        armId: z.string().min(1).max(64),
        weights: z.array(z.number().finite()).min(1).max(64),
        bias: z.number().finite(),
        uncertaintyVariance: z.number().min(0),
      }),
    )
    .min(1)
    .max(50),
  policyNodes: z
    .array(
      z.object({ id: z.string().min(1).max(64), ruleType: z.string().min(1) }),
    )
    .optional(),
  policyEdges: z
    .array(
      z.object({
        from: z.string().min(1).max(64),
        to: z.string().min(1).max(64),
      }),
    )
    .optional(),
});

export const growth2DegradedModeBodySchema = z.object({
  degraded: z.boolean(),
});
