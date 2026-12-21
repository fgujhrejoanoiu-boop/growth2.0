import { createHash, createHmac } from "node:crypto";

export type FederatedDataClassification = "public" | "partner" | "restricted";

export type FederatedHandshakeStatus =
  | "federated_active"
  | "no_common_capabilities"
  | "read_only_catalog_fallback";

export interface FederatedShareInput {
  readonly tenantId: string;
  readonly partnerTenantId: string;
  readonly dataClassification: FederatedDataClassification;
  readonly signedDpaVerified: boolean;
  readonly offeredCapabilities: ReadonlyArray<string>;
  readonly requestedCapabilities: ReadonlyArray<string>;
}

export interface FederatedShareOutput {
  readonly tenantId: string;
  readonly partnerTenantId: string;
  readonly dataClassification: FederatedDataClassification;
  readonly signedDpaVerified: boolean;
  readonly negotiatedCapabilities: ReadonlyArray<string>;
  readonly grantedCapabilities: ReadonlyArray<string>;
  readonly handshakeStatus: FederatedHandshakeStatus;
  readonly degradedFallback: boolean;
  readonly estimatedHandshakeMs: number;
  readonly slaMet: boolean;
  readonly auditChecksum: string;
  readonly federationSignature: string;
}

const HANDSHAKE_SLA_MS = 50;
const ESTIMATED_HANDSHAKE_MS = 18;

function compareLexicographically(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function intersectCapabilities(
  offered: ReadonlyArray<string>,
  requested: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const offeredSet = new Set<string>(offered);
  const commonSet = new Set<string>();

  for (const capability of requested) {
    if (offeredSet.has(capability)) {
      commonSet.add(capability);
    }
  }

  return Array.from(commonSet).sort(compareLexicographically);
}

export function negotiateFederatedShare(
  input: FederatedShareInput,
  signingSecret: string,
  degraded = false,
): FederatedShareOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error(
      "Invalid signingSecret: non-empty signing secret is required",
    );
  }

  if (input.tenantId.trim().length === 0) {
    throw new Error("Invalid tenantId: tenantId must be non-empty");
  }

  if (
    input.partnerTenantId.trim().length === 0 ||
    input.partnerTenantId.trim() === input.tenantId.trim()
  ) {
    throw new Error(
      "Invalid partnerTenantId: partnerTenantId must be non-empty and must not equal tenantId",
    );
  }

  if (input.dataClassification === "restricted" && !input.signedDpaVerified) {
    throw new Error(
      "Invalid DPA policy: restricted data classification requires a verified signed DPA",
    );
  }

  const negotiatedCapabilities = intersectCapabilities(
    input.offeredCapabilities,
    input.requestedCapabilities,
  );

  const degradedFallback = degraded === true;
  const grantedCapabilities: ReadonlyArray<string> = degradedFallback
    ? []
    : negotiatedCapabilities;

  const handshakeStatus: FederatedHandshakeStatus = degradedFallback
    ? "read_only_catalog_fallback"
    : negotiatedCapabilities.length > 0
      ? "federated_active"
      : "no_common_capabilities";

  const estimatedHandshakeMs = ESTIMATED_HANDSHAKE_MS;
  const slaMet = estimatedHandshakeMs < HANDSHAKE_SLA_MS;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    partnerTenantId: input.partnerTenantId,
    dataClassification: input.dataClassification,
    signedDpaVerified: input.signedDpaVerified,
    negotiatedCapabilities,
    grantedCapabilities,
    handshakeStatus,
    degradedFallback,
    estimatedHandshakeMs,
    slaMet,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");

  const federationSignature = createHmac("sha256", signingSecret)
    .update(canonicalPayload, "utf8")
    .digest("hex");

  return {
    tenantId: input.tenantId,
    partnerTenantId: input.partnerTenantId,
    dataClassification: input.dataClassification,
    signedDpaVerified: input.signedDpaVerified,
    negotiatedCapabilities,
    grantedCapabilities,
    handshakeStatus,
    degradedFallback,
    estimatedHandshakeMs,
    slaMet,
    auditChecksum,
    federationSignature,
  };
}
