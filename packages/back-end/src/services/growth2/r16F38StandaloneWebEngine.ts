import { createHash, createHmac } from "node:crypto";

export type BillingTier = "starter" | "pro" | "enterprise";

export type StandaloneRuntimeMode =
  | "standalone_saas_full"
  | "static_read_only_shell";

export interface StandaloneWebInput {
  readonly tenantId: string;
  readonly customDomain: string;
  readonly billingTier: BillingTier;
  readonly externalPlatformDeps: ReadonlyArray<string>;
  readonly ssoEnabled: boolean;
}

export interface StandaloneWebOutput {
  readonly tenantId: string;
  readonly customDomain: string;
  readonly billingTier: BillingTier;
  readonly ssoEnabled: boolean;
  readonly cspNonceDigest: string;
  readonly runtimeMode: StandaloneRuntimeMode;
  readonly mutationsEnabled: boolean;
  readonly degradedFallback: boolean;
  readonly standaloneVerified: true;
  readonly auditChecksum: string;
  readonly webSignature: string;
}

const CUSTOM_DOMAIN_REGEX = /^[a-z0-9.-]+\.[a-z]{2,}$/i;

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function hmacSha256Hex(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

export function provisionStandaloneWebWorkspace(
  input: StandaloneWebInput,
  signingSecret: string,
  degraded: boolean = false,
): StandaloneWebOutput {
  if (!input.tenantId || input.tenantId.trim().length === 0) {
    throw new Error("Invalid tenantId: must be a non-empty string");
  }

  if (!CUSTOM_DOMAIN_REGEX.test(input.customDomain)) {
    throw new Error(
      `Invalid customDomain: "${input.customDomain}" does not match required domain format`,
    );
  }

  if (input.externalPlatformDeps.length > 0) {
    throw new Error(
      `Invalid externalPlatformDeps: expected empty list for zero-StrataIQ standalone guarantee, received ${input.externalPlatformDeps.length} dependency(ies)`,
    );
  }

  if (!signingSecret || signingSecret.length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string");
  }

  const cspNonceDigest = sha256Hex(`${input.tenantId}:${input.customDomain}`);
  const isDegraded = degraded === true;
  const runtimeMode: StandaloneRuntimeMode = isDegraded
    ? "static_read_only_shell"
    : "standalone_saas_full";
  const mutationsEnabled = !isDegraded;
  const degradedFallback = isDegraded;
  const standaloneVerified = true as const;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    customDomain: input.customDomain,
    billingTier: input.billingTier,
    ssoEnabled: input.ssoEnabled,
    cspNonceDigest,
    runtimeMode,
    mutationsEnabled,
    degradedFallback,
    standaloneVerified,
  });

  const auditChecksum = sha256Hex(canonicalPayload);
  const webSignature = hmacSha256Hex(auditChecksum, signingSecret);

  return {
    tenantId: input.tenantId,
    customDomain: input.customDomain,
    billingTier: input.billingTier,
    ssoEnabled: input.ssoEnabled,
    cspNonceDigest,
    runtimeMode,
    mutationsEnabled,
    degradedFallback,
    standaloneVerified,
    auditChecksum,
    webSignature,
  };
}
