import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type BlindHashEvalMode = "blind_sha256_timing_safe" | "control_fallback";

export interface BlindHashRule {
  readonly ruleId: string;
  readonly expectedSaltedSha256Hex: string;
  readonly variationKey: string;
}

export interface BlindHashEdgeInput {
  readonly tenantId: string;
  readonly flagKey: string;
  readonly ruleSalt: string;
  readonly candidateAttributeValue: string;
  readonly blindRules: ReadonlyArray<BlindHashRule>;
}

export interface BlindHashEdgeOutput {
  readonly flagKey: string;
  readonly matchedRuleId: string | null;
  readonly assignedVariation: string;
  readonly piiExposed: false;
  readonly evalMode: BlindHashEvalMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly edgeSdkSignature: string;
}

const SHA256_HEX_PATTERN = /^[0-9a-fA-F]{64}$/;
const CONTROL_VARIATION = "control";
const DIGEST_PREFIX_LENGTH = 16;

function validateInputs(
  input: BlindHashEdgeInput,
  signingSecret: string,
): void {
  if (
    typeof input.ruleSalt !== "string" ||
    input.ruleSalt.trim().length === 0 ||
    typeof input.candidateAttributeValue !== "string" ||
    input.candidateAttributeValue.trim().length === 0 ||
    !Array.isArray(input.blindRules) ||
    input.blindRules.length === 0
  ) {
    throw new Error(
      "Invalid blind-hash rule inputs: ruleSalt, candidateAttributeValue, and blindRules must be non-empty",
    );
  }

  for (const rule of input.blindRules) {
    if (
      typeof rule.expectedSaltedSha256Hex !== "string" ||
      !SHA256_HEX_PATTERN.test(rule.expectedSaltedSha256Hex)
    ) {
      throw new Error(
        `Invalid blind-hash rule inputs: rule "${rule.ruleId}" expectedSaltedSha256Hex must be a 64-character hex string`,
      );
    }
  }

  if (typeof signingSecret !== "string" || signingSecret.trim().length === 0) {
    throw new Error(
      "Invalid blind-hash signing secret: signingSecret must be a non-empty string",
    );
  }
}

export function evaluateBlindHashEdgeTargeting(
  input: BlindHashEdgeInput,
  signingSecret: string,
  degraded?: boolean,
): BlindHashEdgeOutput {
  validateInputs(input, signingSecret);

  const isDegraded = degraded === true;
  let matchedRuleId: string | null = null;
  let assignedVariation = CONTROL_VARIATION;
  let evalMode: BlindHashEvalMode = "control_fallback";
  let digestPrefix = "degraded";

  if (!isDegraded) {
    evalMode = "blind_sha256_timing_safe";
    const candidateDigest = createHash("sha256")
      .update(`${input.ruleSalt}:${input.candidateAttributeValue}`)
      .digest();
    digestPrefix = candidateDigest
      .toString("hex")
      .slice(0, DIGEST_PREFIX_LENGTH);

    for (const rule of input.blindRules) {
      const expectedDigest = Buffer.from(rule.expectedSaltedSha256Hex, "hex");
      if (
        expectedDigest.length === candidateDigest.length &&
        timingSafeEqual(candidateDigest, expectedDigest)
      ) {
        matchedRuleId = rule.ruleId;
        assignedVariation = rule.variationKey;
        break;
      }
    }
  }

  const auditPayload = JSON.stringify({
    tenantId: input.tenantId,
    flagKey: input.flagKey,
    matchedRuleId,
    assignedVariation,
    evalMode,
    degradedFallback: isDegraded,
    digestPrefix,
  });
  const auditChecksum = createHash("sha256").update(auditPayload).digest("hex");

  const signaturePayload = JSON.stringify({
    flagKey: input.flagKey,
    matchedRuleId,
    assignedVariation,
    piiExposed: false,
    evalMode,
    degradedFallback: isDegraded,
    auditChecksum,
  });
  const edgeSdkSignature = createHmac("sha256", signingSecret)
    .update(signaturePayload)
    .digest("hex");

  return {
    flagKey: input.flagKey,
    matchedRuleId,
    assignedVariation,
    piiExposed: false,
    evalMode,
    degradedFallback: isDegraded,
    auditChecksum,
    edgeSdkSignature,
  };
}
