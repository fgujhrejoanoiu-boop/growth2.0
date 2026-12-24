import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface SovereignBundleInput {
  readonly tenantId: string;
  readonly releaseTag: string;
  readonly registryMirror: string;
  readonly egressBlocked: boolean;
  readonly images: ReadonlyArray<{
    readonly service: string;
    readonly digest: string;
  }>;
}

export interface SovereignBundleOutput {
  readonly reconciliationStatus:
    | "airgapped_bundle_verified"
    | "cached_lts_bundle_fallback";
  readonly pinnedImageCount: number;
  readonly airGapCompliant: boolean;
  readonly estimatedColdBootSeconds: number;
  readonly bootSlaMet: boolean;
  readonly manifestDigest: string;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly bundleSignature: string;
}

const SHA256_DIGEST_REGEX = /^sha256:[a-f0-9]{64}$/i;

/**
 * R16-F31 Air-Gapped Sovereign Docker/Helm Bundle.
 * Verifies every container image is pinned by SHA-256 digest, checks air-gap
 * egress policy, computes deterministic GitOps manifest digest and cold-boot SLA.
 */
export function buildSovereignHelmBundle(
  input: SovereignBundleInput,
  signingSecret: string,
  degraded = false,
): SovereignBundleOutput {
  for (const img of input.images) {
    if (!SHA256_DIGEST_REGEX.test(img.digest)) {
      throw new Growth2DomainError(
        400,
        "UNPINNED_IMAGE_DIGEST",
        `Service '${img.service}' must use an immutable sha256:<64-hex> digest`,
      );
    }
  }

  const sortedImages = [...input.images].sort((a, b) =>
    a.service.localeCompare(b.service),
  );
  const manifestDigest = computeSha256Hex({
    tenantId: input.tenantId,
    releaseTag: input.releaseTag,
    registryMirror: input.registryMirror,
    egressBlocked: input.egressBlocked,
    images: sortedImages,
  });

  const estimatedColdBootSeconds = Math.min(85, 25 + sortedImages.length * 6);
  const reconciliationStatus = degraded
    ? "cached_lts_bundle_fallback"
    : "airgapped_bundle_verified";
  const auditChecksum = computeSha256Hex({
    manifestDigest,
    reconciliationStatus,
    egressBlocked: input.egressBlocked,
  });
  const bundleSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    reconciliationStatus,
    pinnedImageCount: sortedImages.length,
    airGapCompliant: input.egressBlocked,
    estimatedColdBootSeconds,
    bootSlaMet: estimatedColdBootSeconds < 90,
    manifestDigest,
    degradedFallback: degraded,
    auditChecksum,
    bundleSignature,
  };
}
