import { z } from "zod";

export const growth2Batch12FeatureIdSchema = z.enum([
  "R16-F56",
  "R16-F57",
  "R16-F58",
  "R16-F59",
  "R16-F60",
]);

export const growth2F56ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  pipelineKey: z.string().min(1).max(128),
  baselineNdcgAt10: z.number().gt(0).lte(1),
  evalSampleRatePct: z.number().gt(0).lte(5),
  candidates: z
    .array(
      z.object({
        configId: z.string().min(1).max(64),
        chunkSize: z.number().int().min(64).max(8192),
        topK: z.number().int().min(1).max(100),
        hybridAlpha: z.number().min(0).max(1),
        ndcgAt10: z.number().min(0).max(1),
        citationPrecision: z.number().min(0).max(1),
      }),
    )
    .min(1)
    .max(100),
});

export const growth2F57ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  taskClass: z.string().min(1).max(128),
  arms: z
    .array(
      z.object({
        armId: z.string().min(1).max(64),
        taskSuccessRate: z.number().min(0).max(1),
        costPerTaskUsd: z.number().min(0),
        avgToolCalls: z.number().min(0),
      }),
    )
    .min(1)
    .max(100),
});

export const growth2F58ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  primaryModelId: z.string().min(1).max(128),
  shadowModelId: z.string().min(1).max(128),
  sampleRatePct: z.number().min(0.01).max(5),
  requestIds: z.array(z.string().min(1).max(128)).min(1).max(2000),
});

export const growth2F59ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  promptVersionId: z.string().min(1).max(128),
  dwellMinutes: z.number().min(0),
  hallucinationRate: z.number().min(0).max(1),
  maxHallucinationRate: z.number().min(0).max(1),
  costPer1kTokensUsd: z.number().min(0),
  maxCostPer1kTokensUsd: z.number().positive(),
});

export const growth2F60ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  flagKey: z.string().min(1).max(128),
  ruleSalt: z.string().min(1).max(128),
  candidateAttributeValue: z.string().min(1).max(256),
  blindRules: z
    .array(
      z.object({
        ruleId: z.string().min(1).max(64),
        expectedSaltedSha256Hex: z.string().regex(/^[0-9a-f]{64}$/i),
        variationKey: z.string().min(1).max(64),
      }),
    )
    .min(1)
    .max(100),
});
