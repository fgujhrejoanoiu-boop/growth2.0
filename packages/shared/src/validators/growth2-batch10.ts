import { z } from "zod";

export const growth2Batch10FeatureIdSchema = z.enum([
  "R16-F46",
  "R16-F47",
  "R16-F48",
  "R16-F49",
  "R16-F50",
]);

export const growth2F46ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  experimentKey: z.string().min(1).max(128),
  clusters: z
    .array(
      z.object({
        clusterId: z.string().min(1).max(64),
        nodeCount: z.number().int().min(1),
      }),
    )
    .min(2)
    .max(500),
  edges: z
    .array(
      z.object({
        fromClusterId: z.string().min(1).max(64),
        toClusterId: z.string().min(1).max(64),
        weight: z.number().positive(),
      }),
    )
    .min(1)
    .max(2000),
});

export const growth2F47ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  treatedRegion: z.string().min(2).max(64),
  prePeriodTreated: z.array(z.number().finite()).min(1).max(520),
  prePeriodSynthetic: z.array(z.number().finite()).min(1).max(520),
  postPeriodTreated: z.array(z.number().finite()).min(1).max(520),
  postPeriodSynthetic: z.array(z.number().finite()).min(1).max(520),
});

export const growth2F48ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  sessionKey: z.string().min(1).max(128),
  rankerA: z.array(z.string().min(1).max(64)).min(1).max(100),
  rankerB: z.array(z.string().min(1).max(64)).min(1).max(100),
  topK: z.number().int().min(1).max(100),
  clickedItemIds: z.array(z.string().min(1).max(64)).max(100),
});

export const growth2F49ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  experimentKey: z.string().min(1).max(128),
  ittLift: z.number().finite(),
  ittStandardError: z.number().positive(),
  complianceRate: z.number().gt(0).lte(1),
  firstStageFStat: z.number().nonnegative(),
});

export const growth2F50ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  metricKey: z.string().min(1).max(128),
  values: z.array(z.number().finite()).min(4).max(10_000),
  denominators: z.array(z.number().finite()).min(4).max(10_000),
  trimPct: z.number().min(0).max(0.25),
});
