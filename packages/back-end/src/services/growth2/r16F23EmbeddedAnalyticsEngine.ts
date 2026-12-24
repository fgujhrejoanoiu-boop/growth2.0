import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const MIN_EMBED_TTL_SECONDS = 60;
export const MAX_EMBED_TTL_SECONDS = 900;
export const DEFAULT_EMBED_TTL_SECONDS = 300;
export const DEGRADED_EMBED_TTL_SECONDS = 60;

export interface EmbeddedAnalyticsInput {
  tenantId: string;
  dashboardId: string;
  viewerId: string;
  ttlSeconds?: number;
  nowEpochSec?: number;
  rlsFilters: Record<string, string>;
}

export interface EmbeddedJwtHeader {
  alg: "HS256";
  typ: "JWT";
}

export interface EmbeddedJwtClaims {
  sub: string;
  tenantId: string;
  dashboardId: string;
  viewerId: string;
  iat: number;
  exp: number;
  rlsFilters: Record<string, string>;
  liveQueryAllowed: boolean;
  degradedFallback: boolean;
}

export interface EmbeddedAnalyticsOutput {
  token: string;
  claims: EmbeddedJwtClaims;
  ttlSeconds: number;
  liveQueryAllowed: boolean;
  degradedFallback: boolean;
  enforcedRlsFilters: Record<string, string>;
  auditChecksum: string;
  embedSignature: string;
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(
      `INVALID_EMBED_INPUT: ${fieldName} must be a non-empty string`,
    );
  }
}

function clampTtlSeconds(rawTtl?: number): number {
  const candidate =
    typeof rawTtl === "number" && Number.isFinite(rawTtl)
      ? Math.floor(rawTtl)
      : DEFAULT_EMBED_TTL_SECONDS;
  if (candidate < MIN_EMBED_TTL_SECONDS) {
    return MIN_EMBED_TTL_SECONDS;
  }
  if (candidate > MAX_EMBED_TTL_SECONDS) {
    return MAX_EMBED_TTL_SECONDS;
  }
  return candidate;
}

function enforceTenantRlsFilters(
  tenantId: string,
  rlsFilters: Record<string, string>,
): Record<string, string> {
  const normalized: Record<string, string> = {};
  const sortedKeys = Object.keys(rlsFilters).sort();
  for (const key of sortedKeys) {
    if (key === "tenant_id") {
      continue;
    }
    normalized[key] = String(rlsFilters[key]);
  }
  normalized.tenant_id = tenantId;
  return normalized;
}

function encodeBase64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function signJwtSegment(signingInput: string, signingSecret: string): Buffer {
  return createHmac("sha256", signingSecret)
    .update(signingInput, "utf8")
    .digest();
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonObject(
  base64UrlSegment: string,
): Record<string, unknown> | null {
  try {
    const raw = Buffer.from(base64UrlSegment, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(raw);
    return isPlainRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function mintEmbeddedDashboardToken(
  input: EmbeddedAnalyticsInput,
  signingSecret: string,
  degraded = false,
): EmbeddedAnalyticsOutput {
  assertNonEmptyString(input.tenantId, "tenantId");
  assertNonEmptyString(input.dashboardId, "dashboardId");
  assertNonEmptyString(input.viewerId, "viewerId");
  assertNonEmptyString(signingSecret, "signingSecret");

  const isDegraded = degraded === true;
  const effectiveTtlSeconds = isDegraded
    ? DEGRADED_EMBED_TTL_SECONDS
    : clampTtlSeconds(input.ttlSeconds);
  const liveQueryAllowed = !isDegraded;
  const degradedFallback = isDegraded;

  const nowEpochSec =
    typeof input.nowEpochSec === "number" && Number.isFinite(input.nowEpochSec)
      ? Math.floor(input.nowEpochSec)
      : Math.floor(Date.now() / 1000);

  const enforcedRlsFilters = enforceTenantRlsFilters(
    input.tenantId,
    input.rlsFilters,
  );

  const header: EmbeddedJwtHeader = {
    alg: "HS256",
    typ: "JWT",
  };

  const claims: EmbeddedJwtClaims = {
    sub: input.viewerId,
    tenantId: input.tenantId,
    dashboardId: input.dashboardId,
    viewerId: input.viewerId,
    iat: nowEpochSec,
    exp: nowEpochSec + effectiveTtlSeconds,
    rlsFilters: enforcedRlsFilters,
    liveQueryAllowed,
    degradedFallback,
  };

  const headerSegment = encodeBase64UrlJson(header);
  const payloadSegment = encodeBase64UrlJson(claims);
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signatureSegment = signJwtSegment(signingInput, signingSecret).toString(
    "base64url",
  );
  const token = `${signingInput}.${signatureSegment}`;

  const auditPayload = JSON.stringify({
    token,
    claims,
    liveQueryAllowed,
    degradedFallback,
  });
  const auditChecksum = createHash("sha256")
    .update(auditPayload, "utf8")
    .digest("hex");

  const embedSignature = createHmac("sha256", signingSecret)
    .update(`${token}:${auditChecksum}`, "utf8")
    .digest("hex");

  return {
    token,
    claims,
    ttlSeconds: effectiveTtlSeconds,
    liveQueryAllowed,
    degradedFallback,
    enforcedRlsFilters,
    auditChecksum,
    embedSignature,
  };
}

export function verifyEmbeddedDashboardToken(
  token: string,
  signingSecret: string,
  nowEpochSec: number,
): EmbeddedJwtClaims {
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("INVALID_EMBED_TOKEN: token must be a non-empty string");
  }
  assertNonEmptyString(signingSecret, "signingSecret");

  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("INVALID_EMBED_TOKEN: expected 3-part JWT");
  }

  const [headerSegment, payloadSegment, signatureSegment] = parts;
  if (!headerSegment || !payloadSegment || !signatureSegment) {
    throw new Error("INVALID_EMBED_TOKEN: empty JWT segment");
  }

  const signingInput = `${headerSegment}.${payloadSegment}`;
  const expectedSignature = signJwtSegment(signingInput, signingSecret);
  const providedSignature = Buffer.from(signatureSegment, "base64url");

  if (
    providedSignature.length !== expectedSignature.length ||
    providedSignature.toString("base64url") !== signatureSegment ||
    !timingSafeEqual(expectedSignature, providedSignature)
  ) {
    throw new Error("INVALID_EMBED_TOKEN: signature mismatch");
  }

  const headerObj = parseJsonObject(headerSegment);
  if (
    headerObj === null ||
    headerObj.alg !== "HS256" ||
    headerObj.typ !== "JWT"
  ) {
    throw new Error("INVALID_EMBED_TOKEN: invalid JWT header");
  }

  const payloadObj = parseJsonObject(payloadSegment);
  if (payloadObj === null) {
    throw new Error("INVALID_EMBED_TOKEN: malformed JWT payload");
  }

  const {
    sub,
    tenantId,
    dashboardId,
    viewerId,
    iat,
    exp,
    rlsFilters,
    liveQueryAllowed,
    degradedFallback,
  } = payloadObj;

  if (
    typeof sub !== "string" ||
    typeof tenantId !== "string" ||
    tenantId.trim().length === 0 ||
    typeof dashboardId !== "string" ||
    dashboardId.trim().length === 0 ||
    typeof viewerId !== "string" ||
    viewerId.trim().length === 0 ||
    typeof iat !== "number" ||
    !Number.isFinite(iat) ||
    typeof exp !== "number" ||
    !Number.isFinite(exp) ||
    typeof liveQueryAllowed !== "boolean" ||
    typeof degradedFallback !== "boolean" ||
    !isPlainRecord(rlsFilters)
  ) {
    throw new Error("INVALID_EMBED_TOKEN: missing or invalid claim fields");
  }

  const validatedRlsFilters: Record<string, string> = {};
  for (const [key, value] of Object.entries(rlsFilters)) {
    if (typeof value !== "string") {
      throw new Error("INVALID_EMBED_TOKEN: RLS filter values must be strings");
    }
    validatedRlsFilters[key] = value;
  }

  if (validatedRlsFilters.tenant_id !== tenantId) {
    throw new Error("INVALID_EMBED_TOKEN: tenant_id RLS filter mismatch");
  }

  if (exp <= nowEpochSec) {
    throw new Error("EXPIRED_EMBED_TOKEN: embedded dashboard token expired");
  }

  return {
    sub,
    tenantId,
    dashboardId,
    viewerId,
    iat,
    exp,
    rlsFilters: validatedRlsFilters,
    liveQueryAllowed,
    degradedFallback,
  };
}
