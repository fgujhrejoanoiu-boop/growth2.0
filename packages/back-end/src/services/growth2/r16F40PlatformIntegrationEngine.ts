import { createHash, createHmac } from "node:crypto";

export type PlatformBridgeMode =
  | "progressive_wave1_bridge"
  | "standalone_isolated_mode";

export interface PlatformIntegrationInput {
  readonly tenantId: string;
  readonly sdkVersion: string;
  readonly cloudEventsSpecVersion: string;
  readonly oidcIssuer: string;
  readonly requireHardCoupling: boolean;
  readonly mappedClaims: ReadonlyArray<string>;
}

export interface PlatformIntegrationOutput {
  readonly tenantId: string;
  readonly sdkVersion: string;
  readonly cloudEventsSpecVersion: string;
  readonly oidcIssuer: string;
  readonly mappedClaims: ReadonlyArray<string>;
  readonly bridgeMode: PlatformBridgeMode;
  readonly bridgeActive: boolean;
  readonly degradedFallback: boolean;
  readonly standaloneIndependenceVerified: boolean;
  readonly auditChecksum: string;
  readonly bridgeSignature: string;
}

export function evaluatePlatformIntegrationBridge(
  input: PlatformIntegrationInput,
  signingSecret: string,
  degraded?: boolean,
): PlatformIntegrationOutput {
  if (!input.sdkVersion.startsWith("5.2.")) {
    throw new Error(
      `Invalid sdkVersion: expected prefix "5.2.", received "${input.sdkVersion}"`,
    );
  }

  if (input.cloudEventsSpecVersion !== "1.0") {
    throw new Error(
      `Invalid cloudEventsSpecVersion: expected "1.0", received "${input.cloudEventsSpecVersion}"`,
    );
  }

  if (!input.oidcIssuer.startsWith("https://")) {
    throw new Error(
      `Invalid oidcIssuer: expected prefix "https://", received "${input.oidcIssuer}"`,
    );
  }

  if (input.requireHardCoupling) {
    throw new Error(
      "Invalid coupling policy: hard coupling is forbidden; standalone independence must be preserved",
    );
  }

  if (signingSecret.trim().length === 0) {
    throw new Error(
      "Invalid signingSecret: a non-empty signing secret is required",
    );
  }

  const normalizedClaims: ReadonlyArray<string> = Array.from(
    new Set(input.mappedClaims),
  ).sort((a, b) => a.localeCompare(b));

  const isDegraded = degraded === true;
  const bridgeMode: PlatformBridgeMode = isDegraded
    ? "standalone_isolated_mode"
    : "progressive_wave1_bridge";
  const bridgeActive = !isDegraded;
  const degradedFallback = isDegraded;
  const standaloneIndependenceVerified = true;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    sdkVersion: input.sdkVersion,
    cloudEventsSpecVersion: input.cloudEventsSpecVersion,
    oidcIssuer: input.oidcIssuer,
    mappedClaims: normalizedClaims,
    bridgeMode,
    bridgeActive,
    degradedFallback,
    standaloneIndependenceVerified,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const bridgeSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    tenantId: input.tenantId,
    sdkVersion: input.sdkVersion,
    cloudEventsSpecVersion: input.cloudEventsSpecVersion,
    oidcIssuer: input.oidcIssuer,
    mappedClaims: normalizedClaims,
    bridgeMode,
    bridgeActive,
    degradedFallback,
    standaloneIndependenceVerified,
    auditChecksum,
    bridgeSignature,
  };
}
