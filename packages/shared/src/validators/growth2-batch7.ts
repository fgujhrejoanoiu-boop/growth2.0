import { z } from "zod";

export const growth2Batch7FeatureIdSchema = z.enum([
  "R16-F31",
  "R16-F32",
  "R16-F33",
  "R16-F34",
  "R16-F35",
]);

export const growth2F31ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  releaseTag: z.string().min(1).max(64),
  registryMirror: z.string().min(3).max(200),
  egressBlocked: z.boolean(),
  images: z
    .array(
      z.object({
        service: z.string().min(1).max(64),
        digest: z.string().min(10).max(128),
      }),
    )
    .min(1)
    .max(50),
});

export const growth2F32ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  pluginId: z.string().min(1).max(128),
  hookPoint: z.enum([
    "on_flag_eval",
    "on_experiment_assign",
    "on_metric_ingest",
  ]),
  requestedCapabilities: z.array(z.string().min(1).max(64)).max(30),
  memoryLimitMb: z.number().int().min(16).max(256).optional(),
  payloadKeys: z.array(z.string().min(1).max(64)).max(50),
});

export const growth2F33ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  locale: z.string().min(5).max(16),
  regionCode: z.enum(["EU", "US", "IN", "BR", "APAC"]),
  messages: z.record(z.string(), z.string().max(1024)),
});

export const growth2F34ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  deviceId: z.string().min(1).max(128),
  serverCursor: z.number().int().min(0),
  mutations: z
    .array(
      z.object({
        seq: z.number().int().positive(),
        entityId: z.string().min(1).max(128),
        op: z.enum(["upsert", "delete"]),
      }),
    )
    .max(500),
  pushSubscribed: z.boolean(),
});

export const growth2F35ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  goal: z.string().min(1).max(500),
  tokenBudget: z.number().int().positive().max(1_000_000),
  steps: z
    .array(
      z.object({
        stepId: z.string().min(1).max(64),
        action: z.string().min(1).max(200),
        dependsOn: z.array(z.string().min(1).max(64)).max(12),
        estimatedTokens: z.number().int().positive().max(100_000),
      }),
    )
    .min(1)
    .max(12),
});
