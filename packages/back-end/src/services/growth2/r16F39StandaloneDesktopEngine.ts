import { createHash, createHmac } from "node:crypto";

export type DesktopStorageEngine = "sqlite_encrypted" | "opfs_encrypted";

export type DesktopTargetPlatform = "darwin-arm64" | "win32-x64" | "linux-x64";

export type DesktopRuntimeMode = "native_offline_first" | "offline_local_only";

export interface DesktopTargetArtifact {
  readonly platform: DesktopTargetPlatform;
  readonly sha256: string;
}

export interface StandaloneDesktopInput {
  readonly tenantId: string;
  readonly appVersion: string;
  readonly isThinWebWrapper: boolean;
  readonly localStorageEngine: DesktopStorageEngine;
  readonly targets: ReadonlyArray<DesktopTargetArtifact>;
}

export interface StandaloneDesktopOutput {
  readonly tenantId: string;
  readonly appVersion: string;
  readonly localStorageEngine: DesktopStorageEngine;
  readonly runtimeMode: DesktopRuntimeMode;
  readonly autoUpdateEnabled: boolean;
  readonly degradedFallback: boolean;
  readonly targets: ReadonlyArray<DesktopTargetArtifact>;
  readonly auditChecksum: string;
  readonly desktopSignature: string;
}

const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;
const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/i;

function compareByPlatform(
  a: DesktopTargetArtifact,
  b: DesktopTargetArtifact,
): number {
  if (a.platform < b.platform) {
    return -1;
  }
  if (a.platform > b.platform) {
    return 1;
  }
  return 0;
}

export function planDesktopReleaseManifest(
  input: StandaloneDesktopInput,
  signingSecret: string,
  degraded = false,
): StandaloneDesktopOutput {
  if (typeof signingSecret !== "string" || signingSecret.trim().length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string");
  }

  if (
    typeof input.tenantId !== "string" ||
    input.tenantId.trim().length === 0
  ) {
    throw new Error("Invalid tenantId: must be a non-empty string");
  }

  if (!SEMVER_PATTERN.test(input.appVersion)) {
    throw new Error(
      `Invalid appVersion: "${input.appVersion}" must match semver X.Y.Z`,
    );
  }

  if (input.isThinWebWrapper) {
    throw new Error(
      "Invalid desktop architecture: thin web wrapper is not permitted for standalone desktop builds",
    );
  }

  if (!Array.isArray(input.targets) || input.targets.length === 0) {
    throw new Error(
      "Invalid target checksum: at least one target artifact is required",
    );
  }

  const normalizedTargets: DesktopTargetArtifact[] = input.targets.map(
    (target) => {
      if (!SHA256_HEX_PATTERN.test(target.sha256)) {
        throw new Error(
          `Invalid target checksum for platform "${target.platform}"`,
        );
      }
      return {
        platform: target.platform,
        sha256: target.sha256.toLowerCase(),
      };
    },
  );

  normalizedTargets.sort(compareByPlatform);

  const degradedFallback = degraded === true;
  const runtimeMode: DesktopRuntimeMode = degradedFallback
    ? "offline_local_only"
    : "native_offline_first";
  const autoUpdateEnabled = !degradedFallback;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    appVersion: input.appVersion,
    localStorageEngine: input.localStorageEngine,
    runtimeMode,
    autoUpdateEnabled,
    degradedFallback,
    targets: normalizedTargets,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");

  const desktopSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    tenantId: input.tenantId,
    appVersion: input.appVersion,
    localStorageEngine: input.localStorageEngine,
    runtimeMode,
    autoUpdateEnabled,
    degradedFallback,
    targets: normalizedTargets,
    auditChecksum,
    desktopSignature,
  };
}
