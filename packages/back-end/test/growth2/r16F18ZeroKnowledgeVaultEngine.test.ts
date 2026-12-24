import { createHmac } from "node:crypto";
import {
  executeZeroKnowledgeVaultOperation,
  verifyVaultSignature,
} from "../../src/services/growth2/r16F18ZeroKnowledgeVaultEngine";

describe("r16F18ZeroKnowledgeVaultEngine", () => {
  const signingSecret = "test-signing-secret-key-for-unit-tests-only";
  const tenantId = "tenant_alpha_01";
  const vaultKey = "payments_webhook_secret";
  const sensitivePlaintext = "whsec_live_super_secret_payload_987654321";

  it("encrypts with AES-256-GCM without echoing plaintext and round-trip decrypts cleanly", () => {
    const encrypted = executeZeroKnowledgeVaultOperation(
      {
        tenantId,
        vaultKey,
        operation: "encrypt",
        plaintext: sensitivePlaintext,
        keyVersion: 2,
      },
      signingSecret,
    );

    expect(encrypted.algorithm).toBe("aes-256-gcm");
    expect(encrypted.keyVersion).toBe(2);
    expect(encrypted.plaintext).toBeNull();
    expect(encrypted.decryptedPlaintext).toBeUndefined();
    expect(encrypted.degradedFallback).toBe(false);
    expect(encrypted.ciphertextHex.length).toBeGreaterThan(0);
    expect(encrypted.ivHex).toHaveLength(24);
    expect(encrypted.authTagHex).toHaveLength(32);
    expect(encrypted.keyFingerprint).toHaveLength(64);
    expect(encrypted.auditChecksum).toHaveLength(64);
    expect(encrypted.vaultSignature).toHaveLength(64);
    expect(JSON.stringify(encrypted)).not.toContain(sensitivePlaintext);

    const decrypted = executeZeroKnowledgeVaultOperation(
      {
        tenantId,
        vaultKey,
        operation: "decrypt",
        ciphertextHex: encrypted.ciphertextHex,
        ivHex: encrypted.ivHex,
        authTagHex: encrypted.authTagHex,
        keyVersion: 2,
      },
      signingSecret,
    );

    expect(decrypted.plaintext).toBeNull();
    expect(decrypted.decryptedPlaintext).toBe(sensitivePlaintext);
    expect(decrypted.degradedFallback).toBe(false);
    expect(decrypted.keyFingerprint).toBe(encrypted.keyFingerprint);
  });

  it("fails cross-tenant decryption with DECRYPTION_AUTH_FAILED", () => {
    const encrypted = executeZeroKnowledgeVaultOperation(
      {
        tenantId: "tenant_alpha_01",
        vaultKey,
        operation: "encrypt",
        plaintext: sensitivePlaintext,
      },
      signingSecret,
    );

    expect(() =>
      executeZeroKnowledgeVaultOperation(
        {
          tenantId: "tenant_beta_02",
          vaultKey,
          operation: "decrypt",
          ciphertextHex: encrypted.ciphertextHex,
          ivHex: encrypted.ivHex,
          authTagHex: encrypted.authTagHex,
        },
        signingSecret,
      ),
    ).toThrow("DECRYPTION_AUTH_FAILED");
  });

  it("fails decryption with DECRYPTION_AUTH_FAILED when ciphertext or authTag is tampered", () => {
    const encrypted = executeZeroKnowledgeVaultOperation(
      {
        tenantId,
        vaultKey,
        operation: "encrypt",
        plaintext: sensitivePlaintext,
      },
      signingSecret,
    );

    const tamperedCiphertext =
      encrypted.ciphertextHex.slice(0, -2) +
      (encrypted.ciphertextHex.endsWith("00") ? "ff" : "00");

    expect(() =>
      executeZeroKnowledgeVaultOperation(
        {
          tenantId,
          vaultKey,
          operation: "decrypt",
          ciphertextHex: tamperedCiphertext,
          ivHex: encrypted.ivHex,
          authTagHex: encrypted.authTagHex,
        },
        signingSecret,
      ),
    ).toThrow("DECRYPTION_AUTH_FAILED");

    const tamperedAuthTag =
      encrypted.authTagHex.slice(0, -2) +
      (encrypted.authTagHex.endsWith("00") ? "ff" : "00");

    expect(() =>
      executeZeroKnowledgeVaultOperation(
        {
          tenantId,
          vaultKey,
          operation: "decrypt",
          ciphertextHex: encrypted.ciphertextHex,
          ivHex: encrypted.ivHex,
          authTagHex: tamperedAuthTag,
        },
        signingSecret,
      ),
    ).toThrow("DECRYPTION_AUTH_FAILED");
  });

  it("blocks encrypt with VAULT_DEGRADED_READ_ONLY in degraded mode while allowing decrypt", () => {
    const encrypted = executeZeroKnowledgeVaultOperation(
      {
        tenantId,
        vaultKey,
        operation: "encrypt",
        plaintext: sensitivePlaintext,
      },
      signingSecret,
      false,
    );

    expect(() =>
      executeZeroKnowledgeVaultOperation(
        {
          tenantId,
          vaultKey,
          operation: "encrypt",
          plaintext: sensitivePlaintext,
        },
        signingSecret,
        true,
      ),
    ).toThrow("VAULT_DEGRADED_READ_ONLY");

    const decrypted = executeZeroKnowledgeVaultOperation(
      {
        tenantId,
        vaultKey,
        operation: "decrypt",
        ciphertextHex: encrypted.ciphertextHex,
        ivHex: encrypted.ivHex,
        authTagHex: encrypted.authTagHex,
      },
      signingSecret,
      true,
    );

    expect(decrypted.decryptedPlaintext).toBe(sensitivePlaintext);
    expect(decrypted.degradedFallback).toBe(true);
  });

  it("produces and verifies HMAC-SHA256 vaultSignature using signingSecret", () => {
    const encrypted = executeZeroKnowledgeVaultOperation(
      {
        tenantId,
        vaultKey,
        operation: "encrypt",
        plaintext: sensitivePlaintext,
      },
      signingSecret,
    );

    const expectedSignature = createHmac("sha256", signingSecret)
      .update(encrypted.auditChecksum, "utf8")
      .digest("hex");

    expect(encrypted.vaultSignature).toBe(expectedSignature);
    expect(verifyVaultSignature(encrypted, signingSecret)).toBe(true);
    expect(verifyVaultSignature(encrypted, "wrong-signing-secret")).toBe(false);
    expect(
      verifyVaultSignature(
        {
          auditChecksum: encrypted.auditChecksum,
          vaultSignature:
            encrypted.vaultSignature.slice(0, -2) +
            (encrypted.vaultSignature.endsWith("00") ? "ff" : "00"),
        },
        signingSecret,
      ),
    ).toBe(false);
  });
});
