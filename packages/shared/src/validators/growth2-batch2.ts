import { z } from "zod";

export const growth2Batch2FeatureIdSchema = z.enum([
  "R16-F06",
  "R16-F07",
  "R16-F08",
  "R16-F09",
  "R16-F10",
]);

export const growth2F06SwitchbackPeriodSchema = z.object({
  periodId: z.string().min(1).max(64),
  regionId: z.string().min(1).max(64),
  treatment: z.boolean(),
  outcome: z.number().finite(),
  prePeriodBaseline: z.number().finite(),
  weight: z.number().positive().finite().optional(),
});

export const growth2F06ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  experimentKey: z.string().min(1).max(128),
  periods: z.array(growth2F06SwitchbackPeriodSchema).min(4).max(500),
  alpha: z.number().gt(0).lt(0.5).optional(),
  queryCostLimitMb: z.number().positive().max(512).optional(),
});

export const growth2F07GuardrailMetricSchema = z.object({
  metricKey: z.string().min(1).max(128),
  baselineMean: z.number().finite(),
  treatmentMean: z.number().finite(),
  stdError: z.number().positive().finite(),
  maxRegressionPct: z.number().nonnegative().max(100),
  direction: z.enum(["lower_is_worse", "higher_is_worse"]),
});

export const growth2F07ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  experimentKey: z.string().min(1).max(128),
  targetService: z.string().min(1).max(128),
  guardrails: z.array(growth2F07GuardrailMetricSchema).min(1).max(50),
  retryAttempt: z.number().int().min(0).max(10).optional(),
  baseBackoffMs: z.number().int().min(10).max(10000).optional(),
  recentTargetFailures: z.number().int().min(0).max(1000).optional(),
});

export const growth2F08LineageNodeSchema = z.object({
  id: z.string().min(1).max(64),
  table: z.string().min(1).max(128),
});

export const growth2F08LineageEdgeSchema = z.object({
  from: z.string().min(1).max(64),
  to: z.string().min(1).max(64),
});

export const growth2F08ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  queryKey: z.string().min(1).max(128),
  sql: z.string().min(6).max(20000),
  partitionColumn: z.string().min(1).max(64),
  watermarkIso: z.string().min(8).max(64),
  estimatedFullScanBytes: z.number().nonnegative().finite(),
  maxMemoryMb: z.number().positive().max(512).optional(),
  lineageNodes: z.array(growth2F08LineageNodeSchema).max(200).optional(),
  lineageEdges: z.array(growth2F08LineageEdgeSchema).max(500).optional(),
});

export const growth2F09TupleSchema = z.object({
  tenantId: z.string().min(1).max(128),
  subject: z.string().min(1).max(160),
  relation: z.string().min(1).max(64),
  object: z.string().min(1).max(160),
});

export const growth2F09ImpliedRelationSchema = z.object({
  from: z.string().min(1).max(64),
  to: z.string().min(1).max(64),
});

export const growth2F09ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  subject: z.string().min(1).max(160),
  relation: z.string().min(1).max(64),
  object: z.string().min(1).max(160),
  tuples: z.array(growth2F09TupleSchema).max(1000),
  impliedRelations: z
    .array(growth2F09ImpliedRelationSchema)
    .max(200)
    .optional(),
});

export const growth2F10CandidateSchema = z.object({
  provider: z.string().min(1).max(64),
  model: z.string().min(1).max(128),
  costPer1kTokens: z.number().nonnegative().finite(),
  p99LatencyMs: z.number().positive().finite(),
  qualityScore: z.number().min(0).max(1),
  healthy: z.boolean(),
});

export const growth2F10ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  routeKey: z.string().min(1).max(128),
  prompt: z.string().min(1).max(20000),
  dlpMode: z.enum(["redact", "block", "audit"]),
  maxCostPer1kTokens: z.number().positive().finite(),
  maxLatencyMs: z.number().positive().finite(),
  candidates: z.array(growth2F10CandidateSchema).min(1).max(50),
});
