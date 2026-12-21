import crypto from "node:crypto";
import { getValidatedGrowth2SigningSecret } from "back-end/src/services/growth2AuthGuard";

export class Growth2DomainError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "Growth2DomainError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(",")}}`;
}

export function computeSha256Hex(payload: unknown): string {
  const serialized =
    typeof payload === "string" ? payload : canonicalJson(payload);
  return crypto.createHash("sha256").update(serialized, "utf8").digest("hex");
}

export function computeHmacSha256Hex(
  payload: unknown,
  secret: string = getValidatedGrowth2SigningSecret(),
): string {
  const serialized =
    typeof payload === "string" ? payload : canonicalJson(payload);
  return crypto
    .createHmac("sha256", secret)
    .update(serialized, "utf8")
    .digest("hex");
}

export function verifyHmacSha256Hex(
  payload: unknown,
  providedHex: string,
  secret: string = getValidatedGrowth2SigningSecret(),
): boolean {
  const expected = computeHmacSha256Hex(payload, secret);
  const a = Buffer.from(providedHex, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function encryptAes256Gcm(
  plaintext: string,
  secret: string = getValidatedGrowth2SigningSecret(),
): string {
  const key = crypto.createHash("sha256").update(secret, "utf8").digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${authTag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptAes256Gcm(
  encoded: string,
  secret: string = getValidatedGrowth2SigningSecret(),
): string {
  const parts = encoded.split(".");
  if (parts.length !== 3) {
    throw new Growth2DomainError(
      400,
      "INVALID_CIPHERTEXT",
      "Malformed AES-256-GCM ciphertext envelope",
    );
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = crypto.createHash("sha256").update(secret, "utf8").digest();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export interface CloudEventEnvelope {
  readonly specversion: "1.0";
  readonly id: string;
  readonly source: string;
  readonly type: string;
  readonly subject: string;
  readonly time: string;
  readonly tenantid: string;
  readonly datacontenttype: "application/json";
  readonly data: Record<string, unknown>;
}

export function buildCloudEventEnvelope(params: {
  readonly tenantId: string;
  readonly featureId: string;
  readonly eventType: string;
  readonly subject: string;
  readonly data: Record<string, unknown>;
}): CloudEventEnvelope {
  return {
    specversion: "1.0",
    id: `ce_${crypto.randomUUID()}`,
    source: `/growth2_0/${params.featureId.toLowerCase()}`,
    type: params.eventType,
    subject: params.subject,
    time: new Date().toISOString(),
    tenantid: params.tenantId,
    datacontenttype: "application/json",
    data: params.data,
  };
}

/**
 * Per-tenant resilience controller: isolated degraded-mode sets,
 * sliding-window circuit breakers (5 failures / 30s), and adaptive token-bucket rate limiters.
 */
export class TenantResilienceController {
  private readonly degradedTenants = new Set<string>();
  private readonly failureWindows = new Map<string, number[]>();
  private readonly rateBuckets = new Map<
    string,
    { tokens: number; lastRefillMs: number }
  >();
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly bucketCapacity: number;
  private readonly refillPerSec: number;

  constructor(options?: {
    maxFailures?: number;
    windowMs?: number;
    bucketCapacity?: number;
    refillPerSec?: number;
  }) {
    this.maxFailures = options?.maxFailures ?? 5;
    this.windowMs = options?.windowMs ?? 30_000;
    this.bucketCapacity = options?.bucketCapacity ?? 60;
    this.refillPerSec = options?.refillPerSec ?? 10;
  }

  public setTenantDegraded(tenantId: string, degraded: boolean): void {
    if (degraded) {
      this.degradedTenants.add(tenantId);
    } else {
      this.degradedTenants.delete(tenantId);
    }
  }

  public isTenantDegraded(
    tenantId: string,
    nowMs: number = Date.now(),
  ): boolean {
    if (this.degradedTenants.has(tenantId)) {
      return true;
    }
    const failures = this.pruneFailures(tenantId, nowMs);
    return failures.length >= this.maxFailures;
  }

  public recordFailure(tenantId: string, nowMs: number = Date.now()): number {
    const failures = this.pruneFailures(tenantId, nowMs);
    failures.push(nowMs);
    this.failureWindows.set(tenantId, failures);
    return failures.length;
  }

  public consumeRateLimitToken(
    tenantId: string,
    nowMs: number = Date.now(),
  ): void {
    const existing = this.rateBuckets.get(tenantId) ?? {
      tokens: this.bucketCapacity,
      lastRefillMs: nowMs,
    };
    const elapsedSec = Math.max(0, (nowMs - existing.lastRefillMs) / 1000);
    const refilled = Math.min(
      this.bucketCapacity,
      existing.tokens + elapsedSec * this.refillPerSec,
    );
    if (refilled < 1) {
      this.rateBuckets.set(tenantId, {
        tokens: refilled,
        lastRefillMs: nowMs,
      });
      throw new Growth2DomainError(
        429,
        "RATE_LIMIT_EXCEEDED",
        `Tenant '${tenantId}' exceeded adaptive token-bucket rate limit`,
      );
    }
    this.rateBuckets.set(tenantId, {
      tokens: refilled - 1,
      lastRefillMs: nowMs,
    });
  }

  private pruneFailures(tenantId: string, nowMs: number): number[] {
    const cutoff = nowMs - this.windowMs;
    const existing = this.failureWindows.get(tenantId) ?? [];
    const pruned = existing.filter((ts) => ts >= cutoff);
    this.failureWindows.set(tenantId, pruned);
    return pruned;
  }
}
