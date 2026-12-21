import { z } from "zod";

export const growth2Batch4FeatureIdSchema = z.enum([
  "R16-F16",
  "R16-F17",
  "R16-F18",
  "R16-F19",
  "R16-F20",
]);

export const growth2F16OperationSchema = z.object({
  operationId: z.string().min(1).max(128),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: z.string().min(1).max(256),
  requestSchemaHash: z.string().min(8).max(128),
  responseSchemaHash: z.string().min(8).max(128),
});

export const growth2F16ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  contractVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  frozenFingerprint: z.string().min(8).max(128).optional(),
  targetLanguages: z
    .array(z.enum(["typescript", "python", "go", "java"]))
    .min(1)
    .max(4),
  operations: z.array(growth2F16OperationSchema).min(1).max(200),
});

export const growth2F17ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  tableName: z.string().min(1).max(64),
  shardCount: z.number().int().min(1).max(1024),
  rangeStartIso: z.string().min(10).max(64),
  rangeEndIso: z.string().min(10).max(64),
  estimatedRowCount: z.number().nonnegative().finite(),
  rpoTargetMinutes: z.number().positive().finite(),
  lastSnapshotAgeMinutes: z.number().nonnegative().finite(),
});

export const growth2F18ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  vaultKey: z.string().min(1).max(128),
  operation: z.enum(["encrypt", "decrypt"]),
  plaintext: z.string().max(16384).optional(),
  ciphertextHex: z.string().max(65536).optional(),
  ivHex: z.string().max(64).optional(),
  authTagHex: z.string().max(64).optional(),
  keyVersion: z.number().int().min(1).max(1000).optional(),
});

export const growth2F19ImportItemSchema = z.object({
  key: z.string().max(128),
  rolloutPct: z.number().finite(),
  enabled: z.boolean(),
  environment: z.string().max(64),
});

export const growth2F19ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  sourcePlatform: z.enum(["launchdarkly", "optimizely", "split", "csv"]),
  templateId: z.string().min(1).max(64),
  dryRun: z.boolean().optional(),
  items: z.array(growth2F19ImportItemSchema).min(1).max(500),
});

export const growth2F20UsageEventSchema = z.object({
  eventId: z.string().min(1).max(128),
  units: z.number().finite(),
});

export const growth2F20ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  planTier: z.enum(["free", "pro", "enterprise"]),
  billingWindowKey: z.string().min(1).max(64),
  includedUnits: z.number().nonnegative().finite(),
  hardCapUnits: z.number().nonnegative().finite(),
  unitPriceCents: z.number().int().nonnegative(),
  baseFeeCents: z.number().int().nonnegative(),
  usageEvents: z.array(growth2F20UsageEventSchema).max(1000),
});
