import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export type ZeroKnowledgeVaultOperation = "encrypt" | "decrypt";

export interface ZeroKnowledgeVaultInput {
  tenantId: string;
  vaultKey: string;
  operation: ZeroKnowledgeVaultOperation;
  plaintext?: string;
  ciphertextHex?: string;
  ivHex?: string;
  authTagHex?: string;
  keyVersion?: number;
}

export interface ZeroKnowledgeVaultOutput {
  tenantId: string;
  vaultKey: string;
  operation: ZeroKnowledgeVaultOperation;
  keyVersion: number;
  algorithm: "aes-256-gcm";
  ciphertextHex: string;
  ivHex: string;
  authTagHex: string;
  plaintext: null;
  decryptedPlaintext?: string;
  degradedFallback: boolean;
  keyFingerprint: string;
  auditChecksum: string;
  vaultSignature: string;
}

const ALGORITHM = "aes-256-gcm" as const;
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

function isValidHex(value: string): boolean {
  return value.length % 2 === 0 && /^[0-9a-fA-F]*$/.test(value);
}

function deriveVaultKey(
  signingSecret: string,
  tenantId: string,
  vaultKey: string,
  keyVersion: number,
): Buffer {
  return createHash("sha256")
    .update(`${signingSecret}:${tenantId}:${vaultKey}:v${keyVersion}`)
    .digest();
}

function buildAad(
  tenantId: string,
  vaultKey: string,
  keyVersion: number,
): Buffer {
  return Buffer.from(`${tenantId}:${vaultKey}:v${keyVersion}`, "utf8");
}

function computeAuditChecksum(metadata: {
  tenantId: string;
  vaultKey: string;
  operation: ZeroKnowledgeVaultOperation;
  keyVersion: number;
  algorithm: "aes-256-gcm";
  keyFingerprint: string;
  ivHex: string;
  authTagHex: string;
  ciphertextHex: string;
  degradedFallback: boolean;
}): string {
  return createHash("sha256")
    .update(JSON.stringify(metadata), "utf8")
    .digest("hex");
}

function computeVaultSignature(
  auditChecksum: string,
  signingSecret: string,
): string {
  return createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");
}

export function verifyVaultSignature(
  output: Pick<ZeroKnowledgeVaultOutput, "auditChecksum" | "vaultSignature">,
  signingSecret: string,
): boolean {
  if (!signingSecret || !isValidHex(output.vaultSignature)) {
    return false;
  }
  const expectedHex = computeVaultSignature(
    output.auditChecksum,
    signingSecret,
  );
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = Buffer.from(output.vaultSignature, "hex");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

export function executeZeroKnowledgeVaultOperation(
  input: ZeroKnowledgeVaultInput,
  signingSecret: string,
  degraded = false,
): ZeroKnowledgeVaultOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("INVALID_SIGNING_SECRET: signingSecret is required.");
  }
  if (!input.tenantId || input.tenantId.trim().length === 0) {
    throw new Error("INVALID_TENANT_ID: tenantId is required.");
  }
  if (!input.vaultKey || input.vaultKey.trim().length === 0) {
    throw new Error("INVALID_VAULT_KEY: vaultKey is required.");
  }

  const keyVersion = input.keyVersion ?? 1;
  if (!Number.isInteger(keyVersion) || keyVersion < 1) {
    throw new Error(
      "INVALID_KEY_VERSION: keyVersion must be a positive integer.",
    );
  }

  const derivedKey = deriveVaultKey(
    signingSecret,
    input.tenantId,
    input.vaultKey,
    keyVersion,
  );
  const aad = buildAad(input.tenantId, input.vaultKey, keyVersion);
  const keyFingerprint = createHash("sha256").update(derivedKey).digest("hex");

  if (input.operation === "encrypt") {
    if (degraded) {
      throw new Error(
        "VAULT_DEGRADED_READ_ONLY: Encryption is blocked while vault is in degraded mode.",
      );
    }
    if (typeof input.plaintext !== "string") {
      throw new Error(
        "INVALID_PLAINTEXT: plaintext is required for encrypt operation.",
      );
    }

    const iv = randomBytes(IV_LENGTH_BYTES);
    const cipher = createCipheriv(ALGORITHM, derivedKey, iv);
    cipher.setAAD(aad);
    const encrypted = Buffer.concat([
      cipher.update(input.plaintext, "utf8"),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();

    const ciphertextHex = encrypted.toString("hex");
    const ivHex = iv.toString("hex");
    const authTagHex = authTag.toString("hex");
    const degradedFallback = false;

    const auditChecksum = computeAuditChecksum({
      tenantId: input.tenantId,
      vaultKey: input.vaultKey,
      operation: "encrypt",
      keyVersion,
      algorithm: ALGORITHM,
      keyFingerprint,
      ivHex,
      authTagHex,
      ciphertextHex,
      degradedFallback,
    });
    const vaultSignature = computeVaultSignature(auditChecksum, signingSecret);

    return {
      tenantId: input.tenantId,
      vaultKey: input.vaultKey,
      operation: "encrypt",
      keyVersion,
      algorithm: ALGORITHM,
      ciphertextHex,
      ivHex,
      authTagHex,
      plaintext: null,
      degradedFallback,
      keyFingerprint,
      auditChecksum,
      vaultSignature,
    };
  }

  if (input.operation === "decrypt") {
    if (
      typeof input.ciphertextHex !== "string" ||
      typeof input.ivHex !== "string" ||
      typeof input.authTagHex !== "string"
    ) {
      throw new Error(
        "INVALID_DECRYPT_INPUT: ciphertextHex, ivHex, and authTagHex are required for decrypt operation.",
      );
    }

    if (
      !isValidHex(input.ciphertextHex) ||
      !isValidHex(input.ivHex) ||
      !isValidHex(input.authTagHex)
    ) {
      throw new Error(
        "DECRYPTION_AUTH_FAILED: Malformed hex encoding in encrypted payload.",
      );
    }

    const iv = Buffer.from(input.ivHex, "hex");
    const authTag = Buffer.from(input.authTagHex, "hex");
    const ciphertext = Buffer.from(input.ciphertextHex, "hex");

    if (
      iv.length !== IV_LENGTH_BYTES ||
      authTag.length !== AUTH_TAG_LENGTH_BYTES
    ) {
      throw new Error(
        "DECRYPTION_AUTH_FAILED: Invalid IV or authentication tag length.",
      );
    }

    let decryptedPlaintext: string;
    try {
      const decipher = createDecipheriv(ALGORITHM, derivedKey, iv);
      decipher.setAAD(aad);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]);
      decryptedPlaintext = decrypted.toString("utf8");
    } catch {
      throw new Error(
        "DECRYPTION_AUTH_FAILED: Authentication tag, AAD, or tenant key verification failed.",
      );
    }

    const degradedFallback = degraded;
    const auditChecksum = computeAuditChecksum({
      tenantId: input.tenantId,
      vaultKey: input.vaultKey,
      operation: "decrypt",
      keyVersion,
      algorithm: ALGORITHM,
      keyFingerprint,
      ivHex: input.ivHex,
      authTagHex: input.authTagHex,
      ciphertextHex: input.ciphertextHex,
      degradedFallback,
    });
    const vaultSignature = computeVaultSignature(auditChecksum, signingSecret);

    return {
      tenantId: input.tenantId,
      vaultKey: input.vaultKey,
      operation: "decrypt",
      keyVersion,
      algorithm: ALGORITHM,
      ciphertextHex: input.ciphertextHex,
      ivHex: input.ivHex,
      authTagHex: input.authTagHex,
      plaintext: null,
      decryptedPlaintext,
      degradedFallback,
      keyFingerprint,
      auditChecksum,
      vaultSignature,
    };
  }

  const exhaustiveCheck: never = input.operation;
  throw new Error(`UNSUPPORTED_OPERATION: ${String(exhaustiveCheck)}`);
}
