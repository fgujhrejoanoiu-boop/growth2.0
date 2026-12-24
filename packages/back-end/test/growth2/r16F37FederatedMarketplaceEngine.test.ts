import { createHash, createHmac } from "node:crypto";
import {
  FederatedShareInput,
  negotiateFederatedShare,
} from "../../src/services/growth2/r16F37FederatedMarketplaceEngine";

const TEST_SIGNING_SECRET = "test-ephemeral-federation-signing-key";

function buildExpectedCanonicalPayload(params: {
  tenantId: string;
  partnerTenantId: string;
  dataClassification: "public" | "partner" | "restricted";
  signedDpaVerified: boolean;
  negotiatedCapabilities: ReadonlyArray<string>;
  grantedCapabilities: ReadonlyArray<string>;
  handshakeStatus:
    | "federated_active"
    | "no_common_capabilities"
    | "read_only_catalog_fallback";
  degradedFallback: boolean;
  estimatedHandshakeMs: number;
  slaMet: boolean;
}): string {
  return JSON.stringify({
    tenantId: params.tenantId,
    partnerTenantId: params.partnerTenantId,
    dataClassification: params.dataClassification,
    signedDpaVerified: params.signedDpaVerified,
    negotiatedCapabilities: params.negotiatedCapabilities,
    grantedCapabilities: params.grantedCapabilities,
    handshakeStatus: params.handshakeStatus,
    degradedFallback: params.degradedFallback,
    estimatedHandshakeMs: params.estimatedHandshakeMs,
    slaMet: params.slaMet,
  });
}

describe("r16F37FederatedMarketplaceEngine", () => {
  it("intersects, deduplicates, and sorts capabilities with < 50ms SLA", () => {
    const input: FederatedShareInput = {
      tenantId: "org_alpha",
      partnerTenantId: "org_beta",
      dataClassification: "partner",
      signedDpaVerified: true,
      offeredCapabilities: [
        "metrics.read",
        "catalog.browse",
        "experiments.share",
        "metrics.read",
      ],
      requestedCapabilities: [
        "experiments.share",
        "billing.export",
        "metrics.read",
        "experiments.share",
      ],
    };

    const result = negotiateFederatedShare(input, TEST_SIGNING_SECRET);

    expect(result.negotiatedCapabilities).toEqual([
      "experiments.share",
      "metrics.read",
    ]);
    expect(result.grantedCapabilities).toEqual([
      "experiments.share",
      "metrics.read",
    ]);
    expect(result.handshakeStatus).toBe("federated_active");
    expect(result.degradedFallback).toBe(false);
    expect(result.estimatedHandshakeMs).toBe(18);
    expect(result.slaMet).toBe(true);
    expect(result.estimatedHandshakeMs).toBeLessThan(50);
  });

  it("returns no_common_capabilities when intersection is empty", () => {
    const input: FederatedShareInput = {
      tenantId: "org_alpha",
      partnerTenantId: "org_gamma",
      dataClassification: "public",
      signedDpaVerified: false,
      offeredCapabilities: ["catalog.browse"],
      requestedCapabilities: ["metrics.write"],
    };

    const result = negotiateFederatedShare(input, TEST_SIGNING_SECRET);

    expect(result.negotiatedCapabilities).toEqual([]);
    expect(result.grantedCapabilities).toEqual([]);
    expect(result.handshakeStatus).toBe("no_common_capabilities");
    expect(result.degradedFallback).toBe(false);
    expect(result.slaMet).toBe(true);
  });

  it("throws Invalid partnerTenantId on self-federation", () => {
    const input: FederatedShareInput = {
      tenantId: "org_same",
      partnerTenantId: "org_same",
      dataClassification: "public",
      signedDpaVerified: true,
      offeredCapabilities: ["catalog.browse"],
      requestedCapabilities: ["catalog.browse"],
    };

    expect(() => negotiateFederatedShare(input, TEST_SIGNING_SECRET)).toThrow(
      "Invalid partnerTenantId",
    );
  });

  it("throws Invalid DPA policy when restricted data lacks verified signed DPA", () => {
    const input: FederatedShareInput = {
      tenantId: "org_alpha",
      partnerTenantId: "org_beta",
      dataClassification: "restricted",
      signedDpaVerified: false,
      offeredCapabilities: ["experiments.share"],
      requestedCapabilities: ["experiments.share"],
    };

    expect(() => negotiateFederatedShare(input, TEST_SIGNING_SECRET)).toThrow(
      "Invalid DPA policy",
    );
  });

  it("clears granted capabilities and falls back to read_only_catalog_fallback in degraded mode", () => {
    const input: FederatedShareInput = {
      tenantId: "org_alpha",
      partnerTenantId: "org_beta",
      dataClassification: "restricted",
      signedDpaVerified: true,
      offeredCapabilities: ["experiments.share", "metrics.read"],
      requestedCapabilities: ["metrics.read", "experiments.share"],
    };

    const result = negotiateFederatedShare(input, TEST_SIGNING_SECRET, true);

    expect(result.negotiatedCapabilities).toEqual([
      "experiments.share",
      "metrics.read",
    ]);
    expect(result.grantedCapabilities).toEqual([]);
    expect(result.handshakeStatus).toBe("read_only_catalog_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.estimatedHandshakeMs).toBe(18);
    expect(result.slaMet).toBe(true);
  });

  it("computes valid SHA-256 auditChecksum and HMAC-SHA256 federationSignature", () => {
    const input: FederatedShareInput = {
      tenantId: "org_alpha",
      partnerTenantId: "org_delta",
      dataClassification: "partner",
      signedDpaVerified: true,
      offeredCapabilities: ["segments.read", "metrics.read"],
      requestedCapabilities: ["metrics.read"],
    };

    const result = negotiateFederatedShare(input, TEST_SIGNING_SECRET);

    const expectedPayload = buildExpectedCanonicalPayload({
      tenantId: input.tenantId,
      partnerTenantId: input.partnerTenantId,
      dataClassification: input.dataClassification,
      signedDpaVerified: input.signedDpaVerified,
      negotiatedCapabilities: ["metrics.read"],
      grantedCapabilities: ["metrics.read"],
      handshakeStatus: "federated_active",
      degradedFallback: false,
      estimatedHandshakeMs: 18,
      slaMet: true,
    });

    const expectedChecksum = createHash("sha256")
      .update(expectedPayload, "utf8")
      .digest("hex");
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(expectedPayload, "utf8")
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.federationSignature).toBe(expectedSignature);
    expect(result.federationSignature).toMatch(/^[a-f0-9]{64}$/);

    const otherResult = negotiateFederatedShare(
      input,
      "different-ephemeral-signing-key",
    );
    expect(otherResult.federationSignature).not.toBe(
      result.federationSignature,
    );
    expect(otherResult.auditChecksum).toBe(result.auditChecksum);
  });
});
