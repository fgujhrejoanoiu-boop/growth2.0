import { z } from "zod";

export const growth2Batch13FeatureIdSchema = z.enum([
  "R16-F61",
  "R16-F62",
  "R16-F63",
  "R16-F64",
  "R16-F65",
]);

export const growth2F61ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  environmentKey: z.string().min(1).max(128),
  regions: z
    .array(
      z.object({
        regionId: z.string().min(1).max(64),
        revisionId: z.number().int().min(1),
        healthy: z.boolean(),
        flagCount: z.number().int().min(0),
      }),
    )
    .min(1)
    .max(50),
});

export const growth2F62ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  seed: z.string().min(1).max(128),
  vectors: z
    .array(
      z.object({
        vectorId: z.string().min(1).max(64),
        hashKey: z.string().min(1).max(128),
        sdkBuckets: z
          .array(
            z.object({
              sdkName: z.string().min(1).max(64),
              reportedBucket: z.number().min(0).max(1),
            }),
          )
          .min(1)
          .max(32),
      }),
    )
    .min(1)
    .max(200),
});

export const growth2F63ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  experimentKey: z.string().min(1).max(128),
  variationKey: z.string().min(1).max(64),
  overrides: z
    .array(
      z.object({
        selector: z.string().min(1).max(256),
        textContent: z.string().max(1000).optional(),
        cssRule: z.string().max(1000).optional(),
      }),
    )
    .min(1)
    .max(100),
});

export const growth2F64ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  rolloutKey: z.string().min(1).max(128),
  currentPct: z.number().min(0).max(100),
  rampSchedulePct: z.array(z.number().min(1).max(100)).min(1).max(20),
  sampleSize: z.number().int().min(0),
  minSampleSize: z.number().int().positive(),
  baseline5xxPct: z.number().min(0).max(100),
  observed5xxPct: z.number().min(0).max(100),
  max5xxDeltaPct: z.number().positive(),
});

export const growth2F65ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  streamKey: z.string().min(1).max(128),
  seasonalBaselineRate: z.number().positive(),
  observedRates: z.array(z.number().min(0)).min(1).max(500),
  ewmaAlpha: z.number().gt(0).lte(1),
  dropThresholdPct: z.number().gt(0).lte(100),
});
