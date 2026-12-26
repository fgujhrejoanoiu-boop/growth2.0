import {
  ENCRYPTION_KEY,
  GROWTH2_PREVIOUS_ENCRYPTION_KEY,
  GROWTH2_PREVIOUS_SIGNING_SECRET,
} from "back-end/src/util/secrets";
import {
  getValidatedGrowth2SigningSecret,
  requireGrowth2Secret,
} from "./growth2AuthGuard";
import {
  computeHmacSha256Hex,
  computeSha256Hex,
  encryptAes256Gcm,
  decryptAes256Gcm,
  verifyHmacSha256Hex,
  canonicalJson,
  Growth2DomainError,
} from "./growth2ProdRuntime";

export function sealConfiguration(
  data: Record<string, unknown>,
  tenant: string,
  feature: string,
  secret = ENCRYPTION_KEY,
) {
  const key = requireGrowth2Secret(secret);
  return {
    keyId: computeSha256Hex(key).slice(0, 16),
    ciphertext: encryptAes256Gcm(canonicalJson({ tenant, feature, data }), key),
  };
}

export function openConfiguration(
  payload: Record<string, unknown>,
  tenant: string,
  feature: string,
  keys = [ENCRYPTION_KEY, GROWTH2_PREVIOUS_ENCRYPTION_KEY],
) {
  const key = keys.find(
    (k) => k && computeSha256Hex(k).slice(0, 16) === payload.keyId,
  );
  if (!key || typeof payload.ciphertext !== "string")
    throw new Growth2DomainError(
      503,
      "KEY_UNAVAILABLE",
      "Configuration key unavailable.",
    );
  const value = JSON.parse(
    decryptAes256Gcm(payload.ciphertext, requireGrowth2Secret(key)),
  );
  if (value.tenant !== tenant || value.feature !== feature)
    throw new Growth2DomainError(
      403,
      "TENANT_MISMATCH",
      "Incorrect configuration scope.",
    );
  return value.data as Record<string, unknown>;
}

type SignedState = {
  tenantId: string;
  featureId: string;
  id: string;
  name: string;
  version: number;
  status: string;
  payload: Record<string, unknown>;
};
export function signState(
  { tenantId, featureId, id, name, version, status, payload }: SignedState,
  secret = getValidatedGrowth2SigningSecret(),
) {
  const auditChecksum = computeSha256Hex({
    tenantId,
    featureId,
    id,
    name,
    version,
    status,
    payload,
  });
  return {
    auditChecksum,
    decisionHmac: computeHmacSha256Hex(
      auditChecksum,
      requireGrowth2Secret(secret),
    ),
  };
}

export function verifyState(
  record: SignedState & { auditChecksum: string; decisionHmac: string },
  keys = [getValidatedGrowth2SigningSecret(), GROWTH2_PREVIOUS_SIGNING_SECRET],
) {
  const valid = keys.some(
    (key) =>
      key &&
      signState(record, key).auditChecksum === record.auditChecksum &&
      verifyHmacSha256Hex(record.auditChecksum, record.decisionHmac, key),
  );
  if (!valid)
    throw new Growth2DomainError(
      503,
      "INTEGRITY_CHECK_FAILED",
      "Configuration verification failed.",
    );
}
