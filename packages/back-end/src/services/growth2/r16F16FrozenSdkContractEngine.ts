import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface SdkOperationSpec {
  readonly operationId: string;
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly path: string;
  readonly requestSchemaHash: string;
  readonly responseSchemaHash: string;
}

export interface FrozenSdkContractInput {
  readonly tenantId: string;
  readonly contractVersion: string;
  readonly frozenFingerprint?: string;
  readonly targetLanguages: ReadonlyArray<
    "typescript" | "python" | "go" | "java"
  >;
  readonly operations: ReadonlyArray<SdkOperationSpec>;
}

export interface SdkArtifactManifest {
  readonly language: "typescript" | "python" | "go" | "java";
  readonly packageName: string;
  readonly artifactChecksum: string;
  readonly operationCount: number;
}

export interface FrozenSdkContractOutput {
  readonly contractVersion: string;
  readonly contractFingerprint: string;
  readonly freezeVerified: boolean;
  readonly driftDetected: boolean;
  readonly manifests: readonly SdkArtifactManifest[];
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly contractSignature: string;
}

/**
 * R16-F16 Frozen v1.0 OpenAPI/gRPC & Typed Client SDKs.
 * Canonicalizes operation specs, computes deterministic SHA-256 contract
 * fingerprints, detects breaking freeze drift, and generates per-language SDK
 * manifests signed with real node:crypto HMAC-SHA256.
 */
export function evaluateFrozenSdkContract(
  input: FrozenSdkContractInput,
  signingSecret: string,
  degraded = false,
): FrozenSdkContractOutput {
  if (!input.operations || input.operations.length === 0) {
    throw new Growth2DomainError(
      400,
      "EMPTY_OPERATIONS",
      "At least one API operation is required for SDK contract freeze",
    );
  }

  const seenOpIds = new Set<string>();
  const sortedOps = [...input.operations].sort((a, b) =>
    a.operationId.localeCompare(b.operationId),
  );
  for (const op of sortedOps) {
    if (seenOpIds.has(op.operationId)) {
      throw new Growth2DomainError(
        400,
        "DUPLICATE_OPERATION_ID",
        `Duplicate operationId '${op.operationId}' in SDK contract`,
      );
    }
    seenOpIds.add(op.operationId);
  }

  const contractFingerprint = computeSha256Hex({
    contractVersion: input.contractVersion,
    operations: sortedOps,
  });

  const driftDetected =
    Boolean(input.frozenFingerprint) &&
    input.frozenFingerprint !== contractFingerprint;
  const freezeVerified = !driftDetected;

  const languages = degraded
    ? input.targetLanguages.slice(0, 1)
    : input.targetLanguages;

  const manifests: SdkArtifactManifest[] = languages.map((lang) => ({
    language: lang,
    packageName: `@growth2/sdk-${lang}-v${input.contractVersion.split(".")[0]}`,
    artifactChecksum: computeSha256Hex({
      lang,
      contractVersion: input.contractVersion,
      contractFingerprint,
    }),
    operationCount: sortedOps.length,
  }));

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    contractVersion: input.contractVersion,
    contractFingerprint,
    freezeVerified,
    degraded,
  });
  const contractSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    contractVersion: input.contractVersion,
    contractFingerprint,
    freezeVerified,
    driftDetected,
    manifests,
    degradedFallback: degraded,
    auditChecksum,
    contractSignature,
  };
}
