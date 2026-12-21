import crypto from "node:crypto";
import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface BrandedEmailEdgeInput {
  readonly tenantId: string;
  readonly fromAddress: string;
  readonly toAddress: string;
  readonly replyDomain: string;
  readonly subject: string;
  readonly bodyText: string;
  readonly mtaStsEnforced?: boolean;
}

export interface BrandedEmailEdgeOutput {
  readonly deliveryStatus: "enqueued_dkim_signed" | "queued_retry_degraded";
  readonly mtaStsMode: "enforce" | "testing";
  readonly dkimBodyHashBase64: string;
  readonly signedReplyToAddress: string;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly emailSignature: string;
}

const DOMAIN_REGEX = /^[a-z0-9.-]+\.[a-z]{2,}$/i;

/**
 * R16-F26 R25 Branded Email Edge & Inbound Reply Pipe.
 * Produces deterministic DKIM body hashes (SHA-256 base64), signed inbound
 * reply-to routing addresses bound to the tenant, and MTA-STS enforcement status.
 */
export function buildBrandedEmailDispatch(
  input: BrandedEmailEdgeInput,
  signingSecret: string,
  degraded = false,
): BrandedEmailEdgeOutput {
  if (!DOMAIN_REGEX.test(input.replyDomain.trim())) {
    throw new Growth2DomainError(
      400,
      "INVALID_REPLY_DOMAIN",
      "replyDomain must be a valid DNS domain name",
    );
  }

  const dkimBodyHashBase64 = crypto
    .createHash("sha256")
    .update(input.bodyText, "utf8")
    .digest("base64");

  const tenantTag = computeSha256Hex(input.tenantId).slice(0, 12);
  const replySig = computeHmacSha256Hex(
    {
      tenantId: input.tenantId,
      toAddress: input.toAddress.toLowerCase(),
      subject: input.subject,
    },
    signingSecret,
  ).slice(0, 16);
  const signedReplyToAddress = `reply+${tenantTag}.${replySig}@${input.replyDomain.trim().toLowerCase()}`;

  const deliveryStatus = degraded
    ? "queued_retry_degraded"
    : "enqueued_dkim_signed";
  const mtaStsMode = input.mtaStsEnforced === false ? "testing" : "enforce";

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    fromAddress: input.fromAddress,
    toAddress: input.toAddress,
    dkimBodyHashBase64,
    signedReplyToAddress,
    deliveryStatus,
    mtaStsMode,
  });
  const emailSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    deliveryStatus,
    mtaStsMode,
    dkimBodyHashBase64,
    signedReplyToAddress,
    degradedFallback: degraded,
    auditChecksum,
    emailSignature,
  };
}
