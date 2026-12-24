import { createHash, createHmac } from "node:crypto";

export type SsoProtocol = "saml2" | "oidc";

export type ScimGroupRole = "admin" | "engineer" | "viewer";

export type ScimSyncMode = "atomic_scim_rebac" | "read_only_sso_fallback";

export interface ScimGroupInput {
  readonly groupId: string;
  readonly role: ScimGroupRole;
  readonly memberIds: ReadonlyArray<string>;
}

export interface SsoScimAuditInput {
  readonly tenantId: string;
  readonly protocol: SsoProtocol;
  readonly issuerUrl: string;
  readonly prevAuditHash: string;
  readonly groups: ReadonlyArray<ScimGroupInput>;
}

export interface SsoScimAuditOutput {
  readonly tenantId: string;
  readonly protocol: SsoProtocol;
  readonly issuerUrl: string;
  readonly prevAuditHash: string;
  readonly syncMode: ScimSyncMode;
  readonly degradedFallback: boolean;
  readonly tuples: ReadonlyArray<string>;
  readonly tuplesApplied: number;
  readonly auditEntryHash: string;
  readonly auditChecksum: string;
  readonly scimSignature: string;
}

const HEX_SHA256_REGEX = /^[0-9a-f]{64}$/i;

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function hmacSha256Hex(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

function compareLexicographically(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function assertValidIssuerUrl(issuerUrl: string): void {
  if (!issuerUrl.startsWith("https://")) {
    throw new Error(
      `Invalid issuerUrl: expected https:// scheme, received "${issuerUrl}"`,
    );
  }
}

function assertValidPrevAuditHash(prevAuditHash: string): void {
  if (prevAuditHash !== "GENESIS" && !HEX_SHA256_REGEX.test(prevAuditHash)) {
    throw new Error(
      "Invalid prevAuditHash: expected 'GENESIS' or a 64-character hex SHA-256 string",
    );
  }
}

function assertValidSigningSecret(signingSecret: string): void {
  if (signingSecret.trim().length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string");
  }
}

function buildDeterministicRebacTuples(
  tenantId: string,
  groups: ReadonlyArray<ScimGroupInput>,
): string[] {
  const uniqueTuples = new Set<string>();

  for (const group of groups) {
    const uniqueMemberIds = new Set<string>(group.memberIds);
    for (const memberId of uniqueMemberIds) {
      uniqueTuples.add(
        `user:${memberId}#${group.role}@tenant:${tenantId}:group:${group.groupId}`,
      );
    }
  }

  return Array.from(uniqueTuples).sort(compareLexicographically);
}

export function reconcileScimRebacSync(
  input: SsoScimAuditInput,
  signingSecret: string,
  degraded?: boolean,
): SsoScimAuditOutput {
  assertValidIssuerUrl(input.issuerUrl);
  assertValidPrevAuditHash(input.prevAuditHash);
  assertValidSigningSecret(signingSecret);

  const tuples = buildDeterministicRebacTuples(input.tenantId, input.groups);
  const degradedFallback = degraded === true;
  const syncMode: ScimSyncMode = degradedFallback
    ? "read_only_sso_fallback"
    : "atomic_scim_rebac";
  const tuplesApplied = degradedFallback ? 0 : tuples.length;

  const auditEntryHash = sha256Hex(
    JSON.stringify({
      prevAuditHash: input.prevAuditHash,
      tenantId: input.tenantId,
      protocol: input.protocol,
      issuerUrl: input.issuerUrl,
      tuplesApplied,
      tuples,
    }),
  );

  const auditChecksum = sha256Hex(
    JSON.stringify({
      auditEntryHash,
      tenantId: input.tenantId,
      protocol: input.protocol,
      issuerUrl: input.issuerUrl,
      prevAuditHash: input.prevAuditHash,
      syncMode,
      degradedFallback,
      tuplesApplied,
      tuples,
    }),
  );

  const scimSignature = hmacSha256Hex(signingSecret, auditChecksum);

  return {
    tenantId: input.tenantId,
    protocol: input.protocol,
    issuerUrl: input.issuerUrl,
    prevAuditHash: input.prevAuditHash,
    syncMode,
    degradedFallback,
    tuples,
    tuplesApplied,
    auditEntryHash,
    auditChecksum,
    scimSignature,
  };
}
