import { createHash, createHmac } from "node:crypto";
import {
  reconcileScimRebacSync,
  type SsoScimAuditInput,
} from "../../src/services/growth2/r16F27SsoScimAuditEngine";

const TEST_SIGNING_SECRET = "test-scim-signing-secret-v1";

function buildSampleInput(
  overrides: Partial<SsoScimAuditInput> = {},
): SsoScimAuditInput {
  return {
    tenantId: "acme-corp",
    protocol: "oidc",
    issuerUrl: "https://idp.acme.example.com/oauth2/default",
    prevAuditHash: "GENESIS",
    groups: [
      {
        groupId: "platform",
        role: "admin",
        memberIds: ["u-200", "u-100", "u-200"],
      },
      {
        groupId: "analytics",
        role: "viewer",
        memberIds: ["u-300", "u-100", "u-300"],
      },
    ],
    ...overrides,
  };
}

describe("r16F27SsoScimAuditEngine", () => {
  it("generates deduplicated, lexicographically sorted ReBAC tuples in atomic mode", () => {
    const input = buildSampleInput();
    const result = reconcileScimRebacSync(input, TEST_SIGNING_SECRET);

    const expectedTuples = [
      "user:u-100#admin@tenant:acme-corp:group:platform",
      "user:u-100#viewer@tenant:acme-corp:group:analytics",
      "user:u-200#admin@tenant:acme-corp:group:platform",
      "user:u-300#viewer@tenant:acme-corp:group:analytics",
    ];

    expect(result.syncMode).toBe("atomic_scim_rebac");
    expect(result.degradedFallback).toBe(false);
    expect(result.tuples).toEqual(expectedTuples);
    expect(result.tuplesApplied).toBe(expectedTuples.length);
  });

  it("changes hash-chained auditEntryHash when prevAuditHash changes", () => {
    const first = reconcileScimRebacSync(
      buildSampleInput({ prevAuditHash: "GENESIS" }),
      TEST_SIGNING_SECRET,
    );
    const second = reconcileScimRebacSync(
      buildSampleInput({ prevAuditHash: first.auditEntryHash }),
      TEST_SIGNING_SECRET,
    );

    const expectedFirstHash = createHash("sha256")
      .update(
        JSON.stringify({
          prevAuditHash: "GENESIS",
          tenantId: first.tenantId,
          protocol: first.protocol,
          issuerUrl: first.issuerUrl,
          tuplesApplied: first.tuplesApplied,
          tuples: first.tuples,
        }),
        "utf8",
      )
      .digest("hex");

    expect(first.auditEntryHash).toBe(expectedFirstHash);
    expect(first.auditEntryHash).toMatch(/^[0-9a-f]{64}$/);
    expect(second.auditEntryHash).toMatch(/^[0-9a-f]{64}$/);
    expect(second.auditEntryHash).not.toBe(first.auditEntryHash);
  });

  it("throws an error containing 'Invalid issuerUrl' for non-HTTPS issuer URLs", () => {
    const insecureInput = buildSampleInput({
      protocol: "saml2",
      issuerUrl: "http://idp.acme.example.com/saml/metadata",
    });

    expect(() =>
      reconcileScimRebacSync(insecureInput, TEST_SIGNING_SECRET),
    ).toThrow(/Invalid issuerUrl/);
  });

  it("sets tuplesApplied to 0 and syncMode to read_only_sso_fallback in degraded mode", () => {
    const input = buildSampleInput();
    const result = reconcileScimRebacSync(input, TEST_SIGNING_SECRET, true);

    expect(result.degradedFallback).toBe(true);
    expect(result.syncMode).toBe("read_only_sso_fallback");
    expect(result.tuplesApplied).toBe(0);
    expect(result.tuples.length).toBe(4);
  });

  it("produces verifiable SHA-256 auditChecksum and HMAC-SHA256 scimSignature", () => {
    const input = buildSampleInput();
    const result = reconcileScimRebacSync(input, TEST_SIGNING_SECRET);
    const otherSecretResult = reconcileScimRebacSync(
      input,
      "different-scim-signing-secret-v2",
    );

    const expectedChecksum = createHash("sha256")
      .update(
        JSON.stringify({
          auditEntryHash: result.auditEntryHash,
          tenantId: result.tenantId,
          protocol: result.protocol,
          issuerUrl: result.issuerUrl,
          prevAuditHash: result.prevAuditHash,
          syncMode: result.syncMode,
          degradedFallback: result.degradedFallback,
          tuplesApplied: result.tuplesApplied,
          tuples: result.tuples,
        }),
        "utf8",
      )
      .digest("hex");

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(expectedChecksum, "utf8")
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.scimSignature).toBe(expectedSignature);
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.scimSignature).not.toBe(result.scimSignature);
  });
});
