import { z } from "zod";

export const growth2Batch14FeatureIdSchema = z.enum([
  "R16-F66",
  "R16-F67",
  "R16-F68",
  "R16-F69",
  "R16-F70",
]);

export const growth2F66ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  releaseId: z.string().min(1).max(128),
  nodes: z
    .array(
      z.object({
        flagKey: z.string().min(1).max(128),
        serviceName: z.string().min(1).max(128),
        dependsOn: z.array(z.string().min(1).max(128)),
      }),
    )
    .min(1)
    .max(200),
});

export const growth2F67ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  flagKey: z.string().min(1).max(128),
  previousMerkleRoot: z.string().min(8).max(128),
  inFreezeWindow: z.boolean(),
  approvers: z.array(z.string().min(1).max(128)).max(20),
  breakGlassTicketId: z.string().max(128).optional(),
});

export const growth2F68ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  repoName: z.string().min(1).max(160),
  staleThresholdDays: z.number().int().positive(),
  flags: z
    .array(
      z.object({
        flagKey: z.string().min(1).max(128),
        daysSinceLastChange: z.number().int().min(0),
        rolloutPct: z.number().min(0).max(100),
        isDynamicKeyRef: z.boolean(),
        fileCount: z.number().int().min(0),
      }),
    )
    .min(1)
    .max(200),
});

export const growth2F69ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  gitCommitSha: z.string().min(7).max(64),
  desiredResources: z
    .array(
      z.object({
        key: z.string().min(1).max(128),
        kind: z.enum(["flag", "metric"]),
        schemaHash: z.string().min(1).max(128),
      }),
    )
    .min(1)
    .max(200),
  liveResources: z
    .array(
      z.object({
        key: z.string().min(1).max(128),
        kind: z.enum(["flag", "metric"]),
        schemaHash: z.string().min(1).max(128),
      }),
    )
    .max(200),
});

export const growth2F70ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  flagKey: z.string().min(1).max(128),
  environment: z.string().min(1).max(64),
  enabled: z.boolean(),
  rolloutPct: z.number().min(0).max(100),
  experimentLiftPct: z.number().optional(),
  experimentPValue: z.number().min(0).max(1).optional(),
  wsRevision: z.number().int().min(1),
});
