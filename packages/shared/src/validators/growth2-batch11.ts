import { z } from "zod";

export const growth2Batch11FeatureIdSchema = z.enum([
  "R16-F51",
  "R16-F52",
  "R16-F53",
  "R16-F54",
  "R16-F55",
]);

export const growth2F51ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  policyKey: z.string().min(1).max(128),
  propensityClip: z.number().gt(0).lte(0.5),
  samples: z
    .array(
      z.object({
        loggedPropensity: z.number().gt(0).lte(1),
        targetPropensity: z.number().min(0).lte(1),
        reward: z.number().finite(),
        predictedReward: z.number().finite(),
      }),
    )
    .min(2)
    .max(5000),
});

export const growth2F52ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  banditKey: z.string().min(1).max(128),
  minMarginFloor: z.number().finite(),
  currentLambda: z.number().min(0),
  dualStepSize: z.number().gt(0).lte(1),
  arms: z
    .array(
      z.object({
        armId: z.string().min(1).max(64),
        expectedLift: z.number().finite(),
        ucbBonus: z.number().min(0),
        expectedMargin: z.number().finite(),
      }),
    )
    .min(1)
    .max(100),
});

export const growth2F53ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  armId: z.string().min(1).max(64),
  horizonDays: z.number().int().min(1).max(365),
  hazardRatePerDay: z.number().positive(),
  accounts: z
    .array(
      z.object({
        accountId: z.string().min(1).max(64),
        observedDays: z.number().min(0),
        converted: z.boolean(),
        conversionValue: z.number().min(0),
      }),
    )
    .min(1)
    .max(2000),
});

export const growth2F54ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  workerId: z.string().min(1).max(128),
  weightAgeSec: z.number().min(0),
  contextVector: z.array(z.number().finite()).min(1).max(64),
  arms: z
    .array(
      z.object({
        armId: z.string().min(1).max(64),
        bias: z.number().finite(),
        weights: z.array(z.number().finite()).min(1).max(64),
      }),
    )
    .min(1)
    .max(64),
});

export const growth2F55ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  rubricKey: z.string().min(1).max(128),
  dlpScrubbed: z.boolean(),
  pairs: z
    .array(
      z.object({
        pairId: z.string().min(1).max(64),
        forwardWinner: z.enum(["A", "B", "TIE"]),
        swappedWinner: z.enum(["A", "B", "TIE"]),
      }),
    )
    .min(1)
    .max(2000),
});
