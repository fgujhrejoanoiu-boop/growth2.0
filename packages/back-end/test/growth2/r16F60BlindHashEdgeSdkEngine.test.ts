import { createHash, createHmac } from "node:crypto";
import {
  evaluateBlindHashEdgeTargeting,
  type BlindHashEdgeInput,
} from "../../src/services/growth2/r16F60BlindHashEdgeSdkEngine";

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

describe("r16F60BlindHashEdgeSdkEngine", () => {
  const secret = "test-edge-sdk-signing-secret";
  const salt = "tenant-salt-2026";
  const candidateEmail = "sensitive.user@example.com";

  it("matches salted SHA-256 rule using timingSafeEqual without exposing candidateAttributeValue", () => {
    const input: BlindHashEdgeInput = {
      tenantId: "tenant_01",
      flagKey: "edge_checkout_banner",
      ruleSalt: salt,
      candidateAttributeValue: candidateEmail,
      blindRules: [
        {
          ruleId: "rule_other",
          expectedSaltedSha256Hex: sha256Hex(`${salt}:other@example.com`),
          variationKey: "variant_b",
        },
        {
          ruleId: "rule_vip",
          expectedSaltedSha256Hex: sha256Hex(`${salt}:${candidateEmail}`),
          variationKey: "variant_a",
        },
      ],
    };

    const result = evaluateBlindHashEdgeTargeting(input, secret);

    expect(result.flagKey).toBe("edge_checkout_banner");
    expect(result.matchedRuleId).toBe("rule_vip");
    expect(result.assignedVariation).toBe("variant_a");
    expect(result.evalMode).toBe("blind_sha256_timing_safe");
    expect(result.degradedFallback).toBe(false);
    expect(result.piiExposed).toBe(false);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.edgeSdkSignature).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(result)).not.toContain(candidateEmail);
  });

  it("falls back to control when no blind rule matches", () => {
    const input: BlindHashEdgeInput = {
      tenantId: "tenant_01",
      flagKey: "edge_checkout_banner",
      ruleSalt: salt,
      candidateAttributeValue: candidateEmail,
      blindRules: [
        {
          ruleId: "rule_non_matching",
          expectedSaltedSha256Hex: sha256Hex(`${salt}:nobody@example.com`),
          variationKey: "variant_a",
        },
      ],
    };

    const result = evaluateBlindHashEdgeTargeting(input, secret);

    expect(result.matchedRuleId).toBeNull();
    expect(result.assignedVariation).toBe("control");
    expect(result.evalMode).toBe("blind_sha256_timing_safe");
    expect(result.degradedFallback).toBe(false);
    expect(result.piiExposed).toBe(false);
    expect(JSON.stringify(result)).not.toContain(candidateEmail);
  });

  it("throws on invalid hex digest or empty inputs", () => {
    const invalidHexInput: BlindHashEdgeInput = {
      tenantId: "tenant_01",
      flagKey: "edge_checkout_banner",
      ruleSalt: salt,
      candidateAttributeValue: candidateEmail,
      blindRules: [
        {
          ruleId: "rule_bad",
          expectedSaltedSha256Hex: "not-a-valid-sha256-hex",
          variationKey: "variant_a",
        },
      ],
    };

    expect(() =>
      evaluateBlindHashEdgeTargeting(invalidHexInput, secret),
    ).toThrow("Invalid blind-hash rule inputs");

    const emptySaltInput: BlindHashEdgeInput = {
      ...invalidHexInput,
      ruleSalt: "",
      blindRules: [
        {
          ruleId: "rule_valid",
          expectedSaltedSha256Hex: sha256Hex(`${salt}:${candidateEmail}`),
          variationKey: "variant_a",
        },
      ],
    };

    expect(() =>
      evaluateBlindHashEdgeTargeting(emptySaltInput, secret),
    ).toThrow("Invalid blind-hash rule inputs");
  });

  it("uses control_fallback in degraded mode without exposing PII", () => {
    const input: BlindHashEdgeInput = {
      tenantId: "tenant_01",
      flagKey: "edge_checkout_banner",
      ruleSalt: salt,
      candidateAttributeValue: candidateEmail,
      blindRules: [
        {
          ruleId: "rule_vip",
          expectedSaltedSha256Hex: sha256Hex(`${salt}:${candidateEmail}`),
          variationKey: "variant_a",
        },
      ],
    };

    const result = evaluateBlindHashEdgeTargeting(input, secret, true);

    expect(result.matchedRuleId).toBeNull();
    expect(result.assignedVariation).toBe("control");
    expect(result.evalMode).toBe("control_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.piiExposed).toBe(false);
    expect(JSON.stringify(result)).not.toContain(candidateEmail);
  });

  it("produces a verifiable HMAC-SHA256 edgeSdkSignature", () => {
    const input: BlindHashEdgeInput = {
      tenantId: "tenant_01",
      flagKey: "edge_checkout_banner",
      ruleSalt: salt,
      candidateAttributeValue: candidateEmail,
      blindRules: [
        {
          ruleId: "rule_vip",
          expectedSaltedSha256Hex: sha256Hex(`${salt}:${candidateEmail}`),
          variationKey: "variant_a",
        },
      ],
    };

    const result = evaluateBlindHashEdgeTargeting(input, secret);
    const expectedPayload = JSON.stringify({
      flagKey: result.flagKey,
      matchedRuleId: result.matchedRuleId,
      assignedVariation: result.assignedVariation,
      piiExposed: result.piiExposed,
      evalMode: result.evalMode,
      degradedFallback: result.degradedFallback,
      auditChecksum: result.auditChecksum,
    });
    const expectedSignature = createHmac("sha256", secret)
      .update(expectedPayload)
      .digest("hex");

    expect(result.edgeSdkSignature).toBe(expectedSignature);
  });
});
