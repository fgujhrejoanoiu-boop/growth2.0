import { z } from "zod";

export const growth2Batch8FeatureIdSchema = z.enum([
  "R16-F36",
  "R16-F37",
  "R16-F38",
  "R16-F39",
  "R16-F40",
]);

export const growth2F36ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  homeRegion: z.string().min(2).max(32),
  clientRegion: z.string().min(2).max(32),
  shards: z
    .array(
      z.object({
        region: z.string().min(2).max(32),
        healthy: z.boolean(),
        rttMs: z.number().nonnegative().max(5000),
        replicationLagMs: z.number().nonnegative().max(60_000),
      }),
    )
    .min(1)
    .max(30),
});

export const growth2F37ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  partnerTenantId: z.string().min(1).max(128),
  dataClassification: z.enum(["public", "partner", "restricted"]),
  signedDpaVerified: z.boolean(),
  offeredCapabilities: z.array(z.string().min(1).max(64)).max(50),
  requestedCapabilities: z.array(z.string().min(1).max(64)).max(50),
});

export const growth2F38ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  customDomain: z.string().min(3).max(200),
  billingTier: z.enum(["starter", "pro", "enterprise"]),
  externalPlatformDeps: z.array(z.string().min(1).max(64)).max(20),
  ssoEnabled: z.boolean(),
});

export const growth2F39ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  appVersion: z.string().min(5).max(32),
  isThinWebWrapper: z.boolean(),
  localStorageEngine: z.enum(["sqlite_encrypted", "opfs_encrypted"]),
  targets: z
    .array(
      z.object({
        platform: z.enum(["darwin-arm64", "win32-x64", "linux-x64"]),
        sha256: z.string().min(10).max(128),
      }),
    )
    .min(1)
    .max(10),
});

export const growth2F40ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  sdkVersion: z.string().min(5).max(32),
  cloudEventsSpecVersion: z.string().min(1).max(16),
  oidcIssuer: z.string().min(8).max(512),
  requireHardCoupling: z.boolean(),
  mappedClaims: z.array(z.string().min(1).max(64)).max(50),
});
