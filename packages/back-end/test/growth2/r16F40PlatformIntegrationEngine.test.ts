import { createHash, createHmac } from "node:crypto";
import {
  PlatformIntegrationInput,
  evaluatePlatformIntegrationBridge,
} from "../../src/services/growth2/r16F40PlatformIntegrationEngine";

describe("r16F40PlatformIntegrationEngine", () => {
  const testSecret = "unit-test-hmac-secret-not-for-prod";

  const baseInput: PlatformIntegrationInput = {
    tenantId: "tenant-wave1-001",
    sdkVersion: "5.2.4",
    cloudEventsSpecVersion: "1.0",
    oidcIssuer: "https://idp.example.com/oidc",
    requireHardCoupling: false,
    mappedClaims: ["sub", "email", "groups", "email", "sub"],
  };

  it("evaluates a valid Wave-1 progressive integration with standalone independence verified", () => {
    const result = evaluatePlatformIntegrationBridge(baseInput, testSecret);

    expect(result.tenantId).toBe(baseInput.tenantId);
    expect(result.sdkVersion).toBe("5.2.4");
    expect(result.cloudEventsSpecVersion).toBe("1.0");
    expect(result.oidcIssuer).toBe("https://idp.example.com/oidc");
    expect(result.mappedClaims).toEqual(["email", "groups", "sub"]);
    expect(result.bridgeMode).toBe("progressive_wave1_bridge");
    expect(result.bridgeActive).toBe(true);
    expect(result.degradedFallback).toBe(false);
    expect(result.standaloneIndependenceVerified).toBe(true);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.bridgeSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("throws when requireHardCoupling is true", () => {
    expect(() =>
      evaluatePlatformIntegrationBridge(
        { ...baseInput, requireHardCoupling: true },
        testSecret,
      ),
    ).toThrow("Invalid coupling policy");
  });

  it("throws for non-5.2 SDK versions", () => {
    expect(() =>
      evaluatePlatformIntegrationBridge(
        { ...baseInput, sdkVersion: "5.1.9" },
        testSecret,
      ),
    ).toThrow("Invalid sdkVersion");
  });

  it("throws for invalid cloudEventsSpecVersion", () => {
    expect(() =>
      evaluatePlatformIntegrationBridge(
        { ...baseInput, cloudEventsSpecVersion: "0.3" },
        testSecret,
      ),
    ).toThrow("Invalid cloudEventsSpecVersion");
  });

  it("throws for non-HTTPS oidcIssuer", () => {
    expect(() =>
      evaluatePlatformIntegrationBridge(
        { ...baseInput, oidcIssuer: "http://idp.example.com/oidc" },
        testSecret,
      ),
    ).toThrow("Invalid oidcIssuer");
  });

  it("isolates the bridge when degraded mode is enabled", () => {
    const result = evaluatePlatformIntegrationBridge(
      baseInput,
      testSecret,
      true,
    );

    expect(result.bridgeMode).toBe("standalone_isolated_mode");
    expect(result.bridgeActive).toBe(false);
    expect(result.degradedFallback).toBe(true);
    expect(result.standaloneIndependenceVerified).toBe(true);
  });

  it("produces verifiable SHA-256 auditChecksum and HMAC-SHA256 bridgeSignature", () => {
    const result = evaluatePlatformIntegrationBridge(baseInput, testSecret);

    const expectedPayload = JSON.stringify({
      tenantId: baseInput.tenantId,
      sdkVersion: baseInput.sdkVersion,
      cloudEventsSpecVersion: baseInput.cloudEventsSpecVersion,
      oidcIssuer: baseInput.oidcIssuer,
      mappedClaims: ["email", "groups", "sub"],
      bridgeMode: "progressive_wave1_bridge",
      bridgeActive: true,
      degradedFallback: false,
      standaloneIndependenceVerified: true,
    });

    const expectedChecksum = createHash("sha256")
      .update(expectedPayload)
      .digest("hex");
    const expectedSignature = createHmac("sha256", testSecret)
      .update(expectedChecksum)
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.bridgeSignature).toBe(expectedSignature);

    const differentSecretResult = evaluatePlatformIntegrationBridge(
      baseInput,
      "another-secret-value",
    );
    expect(differentSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(differentSecretResult.bridgeSignature).not.toBe(
      result.bridgeSignature,
    );
  });
});
