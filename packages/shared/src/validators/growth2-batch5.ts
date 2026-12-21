import { z } from "zod";

export const growth2Batch5FeatureIdSchema = z.enum([
  "R16-F21",
  "R16-F22",
  "R16-F23",
  "R16-F24",
  "R16-F25",
]);

export const growth2F21ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  routeKey: z.string().min(1).max(128),
  baselineP95Ms: z.number().positive().finite(),
  originP95Ms: z.number().positive().finite(),
  edgeCacheHitP95Ms: z.number().nonnegative().finite(),
  totalRequests: z.number().int().positive(),
  cacheHits: z.number().int().nonnegative(),
  coalescedRequests: z.number().int().nonnegative(),
  targetReductionPct: z.number().min(0).max(100).optional(),
});

export const growth2F22CrdtCellSchema = z.object({
  value: z.string().max(4096),
  lamport: z.number().int().nonnegative(),
  actorId: z.string().min(1).max(128),
});

export const growth2F22ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  documentId: z.string().min(1).max(128),
  presenceTtlSec: z.number().int().min(1).max(3600).optional(),
  nowEpochSec: z.number().int().positive(),
  baseState: z.record(z.string(), growth2F22CrdtCellSchema),
  incomingOps: z
    .array(
      z.object({
        field: z.string().min(1).max(128),
        value: z.string().max(4096),
        lamport: z.number().int().nonnegative(),
        actorId: z.string().min(1).max(128),
      }),
    )
    .max(500),
  editors: z
    .array(
      z.object({
        actorId: z.string().min(1).max(128),
        lastHeartbeatEpochSec: z.number().int().positive(),
        cursorField: z.string().max(128),
      }),
    )
    .max(200),
});

export const growth2F23ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  dashboardId: z.string().min(1).max(128),
  viewerId: z.string().min(1).max(128),
  ttlSeconds: z.number().int().min(1).max(86400).optional(),
  nowEpochSec: z.number().int().positive().optional(),
  rlsFilters: z.record(z.string(), z.string()),
});

export const growth2F24ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  reportTitle: z.string().min(1).max(200),
  brandName: z.string().min(1).max(120),
  brandColorHex: z.string().min(4).max(16),
  pdfStandard: z.enum(["PDF/A-2b", "PDF-1.7"]).optional(),
  sections: z
    .array(
      z.object({
        heading: z.string().min(1).max(200),
        body: z.string().max(8192),
        metricCount: z.number().int().nonnegative().optional(),
      }),
    )
    .min(1)
    .max(100),
});

export const growth2F25ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  flagKey: z.string().min(1).max(128),
  salt: z.string().min(1).max(128),
  subjectKey: z.string().min(1).max(256),
  killSwitchActive: z.boolean().optional(),
  defaultVariation: z.string().min(1).max(64),
  rolloutPct: z.number().min(0).max(100),
  allowlist: z.array(z.string().min(1).max(256)).max(500).optional(),
  blocklist: z.array(z.string().min(1).max(256)).max(500).optional(),
  variations: z
    .array(
      z.object({
        key: z.string().min(1).max(64),
        weightPct: z.number().min(0).max(100),
      }),
    )
    .min(1)
    .max(20),
});
