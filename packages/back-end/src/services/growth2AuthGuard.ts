import { getEnvironmentIdsFromOrg } from "back-end/src/util/organization.util";
import crypto from "node:crypto";
import type { Request, Response } from "express";
import { getCollection } from "back-end/src/util/mongo.util";
import type { ApiRequestLocals } from "back-end/types/api";
import {
  GROWTH2_SIGNING_SECRET,
  GROWTH2_PREVIOUS_SIGNING_SECRET,
} from "back-end/src/util/secrets";
import { logger } from "back-end/src/util/logger";

export type Growth2Role = "viewer" | "engineer" | "admin" | "owner";

const ROLE_WEIGHT: Record<Growth2Role, number> = {
  viewer: 1,
  engineer: 2,
  admin: 3,
  owner: 4,
};

export interface Growth2Principal {
  readonly tenantId: string;
  readonly actorId: string;
  readonly roles: readonly Growth2Role[];
  readonly authMethod: "api_key" | "session_token";
  readonly keyId?: string;
}

export class Growth2AuthError extends Error {
  public readonly statusCode: 401 | 403;
  public readonly code:
    | "UNAUTHENTICATED"
    | "TENANT_MISMATCH"
    | "TENANT_HEADER_MISMATCH"
    | "FORBIDDEN_ROLE";

  constructor(
    statusCode: 401 | 403,
    code:
      | "UNAUTHENTICATED"
      | "TENANT_MISMATCH"
      | "TENANT_HEADER_MISMATCH"
      | "FORBIDDEN_ROLE",
    message: string,
  ) {
    super(message);
    this.name = "Growth2AuthError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface Growth2ApiKeyRecord {
  readonly id?: string;
  readonly organization: string;
  readonly role?: string;
  readonly disabled?: boolean;
  readonly secret?: boolean;
  readonly expiresAt?: Date | null;
  readonly scoped?: boolean;
  readonly limitAccessByEnvironment?: boolean;
  readonly oauthClientId?: string;
  readonly project?: string;
  readonly userId?: string;
}

export interface Growth2OrgMemberRecord {
  readonly id: string;
  readonly role: string;
}

export interface Growth2AuthDependencies {
  readonly findApiKeyByHash: (
    keyHash: string,
  ) => Promise<Growth2ApiKeyRecord | null>;
  readonly findOrganizationMembers: (
    organizationId: string,
  ) => Promise<readonly Growth2OrgMemberRecord[] | null>;
  readonly getSigningSecret: () => string;
}

function normalizeGrowth2Role(raw: string | undefined): Growth2Role | null {
  if (!raw) {
    return null;
  }
  const lowered = raw.trim().toLowerCase();
  if (lowered === "owner" || lowered === "superadmin") {
    return "owner";
  }
  if (lowered === "admin") {
    return "admin";
  }
  if (
    lowered === "engineer" ||
    lowered === "experimenter" ||
    lowered === "editor" ||
    lowered === "analyst"
  ) {
    return "engineer";
  }
  if (lowered === "viewer" || lowered === "readonly") {
    return "viewer";
  }
  return null;
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function requireGrowth2Secret(value: string | undefined): string {
  if (!value || Buffer.byteLength(value.trim(), "utf8") < 32)
    throw new Growth2AuthError(
      401,
      "UNAUTHENTICATED",
      "Growth2 requires a configured key of at least 32 bytes.",
    );
  return value;
}
export function getValidatedGrowth2SigningSecret(): string {
  return requireGrowth2Secret(GROWTH2_SIGNING_SECRET);
}

// Use the app's already verified JWT or API identity. checkPermissions applies
// user, team, and credential restrictions, including scoped access tokens.
export function growth2Identity(
  req: Request & ApiRequestLocals,
  access: "read" | "write" | "admin",
) {
  const tenantId = req.context?.org?.id;
  const actorId =
    req.context?.actingUserId ||
    (req.apiKey ? "apikey:" + req.apiKey : req.user?.id);
  if (!tenantId || !actorId || req.organization?.id !== tenantId)
    throw new Growth2AuthError(
      401,
      "UNAUTHENTICATED",
      "A verified organization and actor are required.",
    );
  const claimed = req.get("x-tenant-id");
  if (claimed && claimed !== tenantId)
    throw new Growth2AuthError(
      403,
      "TENANT_HEADER_MISMATCH",
      "Organization mismatch.",
    );
  try {
    req.checkPermissions("readData");
    if (access !== "read")
      req.checkPermissions(
        "createFeatures",
        undefined,
        getEnvironmentIdsFromOrg(req.context.org),
      );
    if (access === "admin") req.checkPermissions("manageTeam");
  } catch {
    throw new Growth2AuthError(
      403,
      "FORBIDDEN_ROLE",
      "This action requires additional organization permissions.",
    );
  }
  return { tenantId, actorId };
}

export function signGrowth2SessionToken(
  payload: {
    readonly tenantId: string;
    readonly actorId: string;
    readonly expEpochSec: number;
  },
  secret: string = getValidatedGrowth2SigningSecret(),
): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload, "utf8")
    .digest("base64url");
  return `${encodedPayload}.${sig}`;
}

export function verifyGrowth2SessionToken(
  token: string,
  secret: string,
  nowEpochSec: number = Math.floor(Date.now() / 1000),
): { readonly tenantId: string; readonly actorId: string } | null {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    return null;
  }

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload, "utf8")
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    ) as {
      tenantId?: unknown;
      actorId?: unknown;
      expEpochSec?: unknown;
    };
    if (
      typeof parsed.tenantId !== "string" ||
      parsed.tenantId.trim().length === 0 ||
      typeof parsed.actorId !== "string" ||
      parsed.actorId.trim().length === 0 ||
      typeof parsed.expEpochSec !== "number" ||
      parsed.expEpochSec <= nowEpochSec
    ) {
      return null;
    }
    return {
      tenantId: parsed.tenantId.trim(),
      actorId: parsed.actorId.trim(),
    };
  } catch {
    return null;
  }
}

export const defaultGrowth2AuthDependencies: Growth2AuthDependencies = {
  findApiKeyByHash: async (keyHash: string) => {
    const doc = await getCollection<Growth2ApiKeyRecord & { key?: string }>(
      "apikeys",
    ).findOne({ key: keyHash });
    if (!doc) {
      return null;
    }
    return {
      id: doc.id,
      organization: doc.organization,
      role: doc.role,
      disabled: doc.disabled,
      secret: doc.secret,
      expiresAt: doc.expiresAt,
      scoped: doc.scoped,
      limitAccessByEnvironment: doc.limitAccessByEnvironment,
      oauthClientId: doc.oauthClientId,
      project: doc.project,
      userId: doc.userId,
    };
  },
  findOrganizationMembers: async (organizationId: string) => {
    const org = await getCollection<{
      id: string;
      members?: readonly Growth2OrgMemberRecord[];
    }>("organizations").findOne({ id: organizationId });
    if (!org || !Array.isArray(org.members)) {
      return null;
    }
    return org.members.map((m) => ({
      id: m.id,
      role: m.role,
    }));
  },
  getSigningSecret: getValidatedGrowth2SigningSecret,
};

function readHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string,
): string | undefined {
  if (!headers) {
    return undefined;
  }
  const raw = headers[name.toLowerCase()] ?? headers[name];
  if (typeof raw === "string" && raw.trim().length > 0) {
    return raw.trim();
  }
  if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === "string") {
    const trimmed = raw[0].trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

function readCookieValue(
  cookieHeader: string | undefined,
  cookieName: string,
): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx <= 0) {
      continue;
    }
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    if (k === cookieName && v.length > 0) {
      try {
        return decodeURIComponent(v);
      } catch {
        throw new Growth2AuthError(
          401,
          "UNAUTHENTICATED",
          "Invalid session cookie.",
        );
      }
    }
  }
  return undefined;
}

export interface AuthenticateGrowth2Options {
  readonly requiredRole?: Growth2Role;
  readonly targetTenantId?: string;
  readonly deps?: Growth2AuthDependencies;
}

/**
 * Fail-closed server-side authentication, tenant isolation & RBAC guard.
 * Resolves identity exclusively from DB-backed API keys (SHA-256 lookup)
 * or HMAC-SHA256 verified session tokens + DB org membership.
 * Never trusts raw x-tenant-id, x-actor-id, x-actor-roles, or x-actor-permissions headers.
 */
export async function authenticateGrowth2Request(
  req: {
    readonly headers?: Record<string, string | string[] | undefined>;
    readonly organization?: { readonly id?: string };
  },
  options: AuthenticateGrowth2Options = {},
): Promise<Growth2Principal> {
  const deps = options.deps ?? defaultGrowth2AuthDependencies;
  const authHeader = readHeader(req.headers, "authorization");
  const apiKeyHeader = readHeader(req.headers, "x-api-key");
  if (
    (authHeader && (!/^Bearer [^\s]+$/.test(authHeader) || apiKeyHeader)) ||
    Array.isArray(req.headers?.authorization) ||
    Array.isArray(req.headers?.["x-api-key"])
  )
    throw new Growth2AuthError(
      401,
      "UNAUTHENTICATED",
      "Supply a single credential.",
    );
  const sessionCookie = readCookieValue(
    readHeader(req.headers, "cookie"),
    "gb_growth2_session",
  );

  let bearerSecret: string | undefined;
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token.length > 0) {
      bearerSecret = token;
    }
  }

  let principal: Growth2Principal | null = null;

  // 1. Try DB-backed API key (x-api-key or Bearer non-dotted secret)
  const rawApiKey =
    apiKeyHeader ??
    (bearerSecret && !bearerSecret.includes(".") ? bearerSecret : undefined);
  if (rawApiKey) {
    const keyHash = sha256Hex(rawApiKey);
    const keyRecord = await deps.findApiKeyByHash(keyHash);
    if (
      !keyRecord ||
      keyRecord.disabled ||
      !keyRecord.secret ||
      !keyRecord.organization ||
      keyRecord.scoped ||
      keyRecord.oauthClientId ||
      keyRecord.project ||
      keyRecord.limitAccessByEnvironment ||
      (keyRecord.expiresAt !== null &&
        keyRecord.expiresAt !== undefined &&
        !(new Date(keyRecord.expiresAt).getTime() > Date.now()))
    ) {
      throw new Growth2AuthError(
        401,
        "UNAUTHENTICATED",
        "Invalid or disabled API key",
      );
    }
    const members = await deps.findOrganizationMembers(keyRecord.organization);
    const member = keyRecord.userId
      ? members?.find((m) => m.id === keyRecord.userId)
      : null;
    if (!members || (keyRecord.userId && !member))
      throw new Growth2AuthError(
        403,
        "TENANT_MISMATCH",
        "Organization membership is required.",
      );
    const keyRole = normalizeGrowth2Role(keyRecord.role);
    const memberRole = normalizeGrowth2Role(member?.role);
    const normalizedRole =
      member &&
      (!memberRole ||
        (keyRole && ROLE_WEIGHT[memberRole] < ROLE_WEIGHT[keyRole]))
        ? memberRole
        : keyRole;
    const roles: Growth2Role[] = normalizedRole ? [normalizedRole] : [];
    principal = {
      tenantId: keyRecord.organization,
      actorId:
        keyRecord.userId ?? `apikey:${keyRecord.id ?? keyHash.slice(0, 12)}`,
      roles,
      authMethod: "api_key",
      keyId: keyRecord.id,
    };
  }

  // 2. Try HMAC-SHA256 signed session token (Bearer <payload>.<sig> or session cookie)
  if (!principal) {
    const rawSession =
      (bearerSecret && bearerSecret.includes(".") ? bearerSecret : undefined) ??
      sessionCookie;
    if (rawSession) {
      const secret = deps.getSigningSecret();
      const verified =
        verifyGrowth2SessionToken(rawSession, secret) ??
        (deps === defaultGrowth2AuthDependencies &&
        GROWTH2_PREVIOUS_SIGNING_SECRET
          ? verifyGrowth2SessionToken(
              rawSession,
              requireGrowth2Secret(GROWTH2_PREVIOUS_SIGNING_SECRET),
            )
          : null);
      if (!verified) {
        throw new Growth2AuthError(
          401,
          "UNAUTHENTICATED",
          "Invalid or expired session token",
        );
      }
      const members = await deps.findOrganizationMembers(verified.tenantId);
      const membership = members?.find((m) => m.id === verified.actorId);
      if (!membership) {
        throw new Growth2AuthError(
          403,
          "TENANT_MISMATCH",
          "Authenticated actor is not a member of the target organization",
        );
      }
      const normalizedRole = normalizeGrowth2Role(membership.role);
      const roles: Growth2Role[] = normalizedRole ? [normalizedRole] : [];
      principal = {
        tenantId: verified.tenantId,
        actorId: verified.actorId,
        roles,
        authMethod: "session_token",
      };
    }
  }

  // 3. Fail-closed if no verified credential was supplied (reject spoofed-only headers!)
  if (!principal) {
    throw new Growth2AuthError(
      401,
      "UNAUTHENTICATED",
      "Valid API key or signed session credential is required",
    );
  }

  // 4. Reject spoofed x-tenant-id header mismatch
  const claimedTenantHeader = readHeader(req.headers, "x-tenant-id");
  if (claimedTenantHeader && claimedTenantHeader !== principal.tenantId) {
    logger.warn(
      {
        authenticatedTenant: principal.tenantId,
        claimedTenantHeader,
      },
      "Blocked x-tenant-id header mismatch",
    );
    throw new Growth2AuthError(
      403,
      "TENANT_HEADER_MISMATCH",
      "x-tenant-id header does not match authenticated tenant",
    );
  }

  // 5. Enforce target tenant isolation
  if (
    options.targetTenantId &&
    options.targetTenantId.trim().length > 0 &&
    options.targetTenantId !== principal.tenantId
  ) {
    throw new Growth2AuthError(
      403,
      "TENANT_MISMATCH",
      "Cross-tenant resource access is forbidden",
    );
  }

  // 6. Enforce RBAC (empty roles always fail closed)
  if (principal.roles.length === 0) {
    throw new Growth2AuthError(
      403,
      "FORBIDDEN_ROLE",
      "Principal has no assigned roles",
    );
  }

  if (options.requiredRole) {
    const requiredWeight = ROLE_WEIGHT[options.requiredRole];
    const maxWeight = Math.max(...principal.roles.map((r) => ROLE_WEIGHT[r]));
    if (maxWeight < requiredWeight) {
      throw new Growth2AuthError(
        403,
        "FORBIDDEN_ROLE",
        `Role '${options.requiredRole}' or higher is required`,
      );
    }
  }

  return principal;
}

export function sendGrowth2Json(
  res: Response,
  statusCode: number,
  body: Record<string, unknown>,
): void {
  res.setHeader("Cache-Control", "no-store");
  res.status(statusCode).json(body);
}

export function handleGrowth2AuthError(error: unknown, res: Response): boolean {
  if (error instanceof Growth2AuthError) {
    sendGrowth2Json(res, error.statusCode, {
      error: {
        code: error.code,
        message: error.message,
      },
    });
    return true;
  }
  return false;
}

export function extractExpressTenantId(req: Request): string | undefined {
  const withOrg = req as Request & { organization?: { id?: string } };
  return withOrg.organization?.id;
}
