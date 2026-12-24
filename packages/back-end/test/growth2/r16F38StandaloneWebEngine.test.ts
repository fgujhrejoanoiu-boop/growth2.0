import { createHash, createHmac } from "node:crypto";
import {
  provisionStandaloneWebWorkspace,
  StandaloneWebInput,
} from "../../src/services/growth2/r16F38StandaloneWebEngine";

describe("r16F38StandaloneWebEngine", () => {
  const testSecret = "unit-test-ephemeral-signing-key-r16f38";
  const baseInput: StandaloneWebInput = {
    tenantId: "tenant-acme-001",
    customDomain: "analytics.acme.example.com",
    billingTier: "enterprise",
    externalPlatformDeps: [],
    ssoEnabled: true,
  };

  it("provisions a valid standalone workspace with standaloneVerified true", () => {
    const result = provisionStandaloneWebWorkspace(baseInput, testSecret);

    expect(result.tenantId).toBe(baseInput.tenantId);
    expect(result.customDomain).toBe(baseInput.customDomain);
    expect(result.billingTier).toBe("enterprise");
    expect(result.ssoEnabled).toBe(true);
    expect(result.runtimeMode).toBe("standalone_saas_full");
    expect(result.mutationsEnabled).toBe(true);
    expect(result.degradedFallback).toBe(false);
    expect(result.standaloneVerified).toBe(true);

    const expectedNonceDigest = createHash("sha256")
      .update(`${baseInput.tenantId}:${baseInput.customDomain}`, "utf8")
      .digest("hex");
    expect(result.cspNonceDigest).toBe(expectedNonceDigest);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.webSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("throws when externalPlatformDeps is non-empty", () => {
    const invalidInput: StandaloneWebInput = {
      ...baseInput,
      externalPlatformDeps: ["strataiq-core"],
    };

    expect(() =>
      provisionStandaloneWebWorkspace(invalidInput, testSecret),
    ).toThrow("Invalid externalPlatformDeps");
  });

  it("throws when customDomain is invalid", () => {
    const invalidInput: StandaloneWebInput = {
      ...baseInput,
      customDomain: "https://bad domain/path",
    };

    expect(() =>
      provisionStandaloneWebWorkspace(invalidInput, testSecret),
    ).toThrow("Invalid customDomain");
  });

  it("switches to static_read_only_shell in degraded mode", () => {
    const result = provisionStandaloneWebWorkspace(baseInput, testSecret, true);

    expect(result.runtimeMode).toBe("static_read_only_shell");
    expect(result.mutationsEnabled).toBe(false);
    expect(result.degradedFallback).toBe(true);
    expect(result.standaloneVerified).toBe(true);
  });

  it("produces a verifiable HMAC-SHA256 webSignature", () => {
    const result = provisionStandaloneWebWorkspace(baseInput, testSecret);
    const expectedSignature = createHmac("sha256", testSecret)
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.webSignature).toBe(expectedSignature);

    const wrongKeySignature = createHmac("sha256", "different-test-key")
      .update(result.auditChecksum, "utf8")
      .digest("hex");
    expect(result.webSignature).not.toBe(wrongKeySignature);
  });
});
