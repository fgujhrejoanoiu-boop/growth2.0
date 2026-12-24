import { z } from "zod";

export const growth2Batch15FeatureIdSchema = z.enum([
  "R16-F71",
  "R16-F72",
  "R16-F73",
  "R16-F74",
  "R16-F75",
]);

export const growth2F71ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  flagKey: z.string().min(1).max(128),
  requestedTrafficPct: z.number().min(0).max(100),
  internalCohortOnly: z.boolean(),
  delayMs: z.number().int().min(0).max(10000),
  http500Rate: z.number().min(0).max(1),
  killSwitchTriggered: z.boolean(),
});

export const growth2F72ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  surfaceKey: z.string().min(1).max(128),
  priorMean: z.number(),
  priorVariance: z.number().positive(),
  observedLift: z.number(),
  observedVariance: z.number().positive(),
});

export const growth2F73ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  fiscalQuarter: z.string().min(2).max(32),
  holdoutCalibrationFactor: z.number().gt(0).lte(1),
  shippedExperiments: z
    .array(
      z.object({
        experimentKey: z.string().min(1).max(128),
        decision: z.enum(["SHIP", "ROLLBACK", "ITERATE"]),
        estimatedAnnualizedUsd: z.number(),
      }),
    )
    .min(1)
    .max(200),
});

export const growth2F74ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  hypothesisTitle: z.string().min(1).max(200),
  baselineRate: z.number().gt(0).lt(1),
  mdeRelPct: z.number().positive(),
  dailyTrafficPerVariant: z.number().positive(),
  plannedDurationDays: z.number().int().positive(),
  alpha: z.number().gt(0).lt(0.5).optional(),
  power: z.number().gt(0.5).lt(1).optional(),
});

export const growth2F75ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  campaignKey: z.string().min(1).max(128),
  pairs: z
    .array(
      z.object({
        pairId: z.string().min(1).max(64),
        utmCreativeVariant: z.string().min(1).max(128),
        landingPageVariant: z.string().min(1).max(128),
        clusterDays: z.number().int().min(1),
        visits: z.number().int().positive(),
        dealsClosed: z.number().int().min(0),
        revenueUsd: z.number().min(0),
      }),
    )
    .min(1)
    .max(100),
});
