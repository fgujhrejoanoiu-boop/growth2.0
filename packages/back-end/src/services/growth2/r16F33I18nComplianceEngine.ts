import { createHash, createHmac } from "node:crypto";

export type RegionCode = "EU" | "US" | "IN" | "BR" | "APAC";

export type TextDirection = "rtl" | "ltr";

export type ComplianceFramework = "GDPR" | "CCPA" | "DPDP" | "LGPD" | "PDPA";

export interface I18nComplianceInput {
  readonly tenantId: string;
  readonly locale: string;
  readonly regionCode: RegionCode;
  readonly messages: Record<string, string>;
}

export interface I18nComplianceOutput {
  readonly tenantId: string;
  readonly requestedLocale: string;
  readonly effectiveLocale: string;
  readonly textDirection: TextDirection;
  readonly regionCode: RegionCode;
  readonly complianceFramework: ComplianceFramework;
  readonly degraded: boolean;
  readonly messageCount: number;
  readonly estimatedGzipBytes: number;
  readonly bundleSlaMet: boolean;
  readonly canonicalPayload: string;
  readonly auditChecksum: string;
  readonly bundleSignature: string;
}

const LOCALE_PATTERN = /^[a-z]{2}-[A-Z]{2}$/;
const RTL_PREFIXES: readonly string[] = ["ar-", "he-", "fa-", "ur-"];
const BUNDLE_SLA_LIMIT_BYTES = 15360;
const GZIP_ESTIMATE_RATIO = 0.45;
const FALLBACK_LOCALE = "en-US";

const REGION_COMPLIANCE_MAP: Readonly<Record<RegionCode, ComplianceFramework>> =
  {
    EU: "GDPR",
    US: "CCPA",
    IN: "DPDP",
    BR: "LGPD",
    APAC: "PDPA",
  };

function assertBalancedIcuBraces(key: string, message: string): void {
  let depth = 0;

  for (let i = 0; i < message.length; i += 1) {
    const ch = message[i];
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth < 0) {
        throw new Error(
          `Invalid ICU message for key "${key}": unexpected closing brace`,
        );
      }
    }
  }

  if (depth !== 0) {
    throw new Error(
      `Invalid ICU message for key "${key}": unclosed opening brace`,
    );
  }
}

function resolveTextDirection(locale: string): TextDirection {
  const isRtl = RTL_PREFIXES.some((prefix) => locale.startsWith(prefix));
  return isRtl ? "rtl" : "ltr";
}

function canonicalizeMessages(
  messages: Record<string, string>,
): Record<string, string> {
  const sortedEntries = Object.entries(messages).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const canonical: Record<string, string> = {};
  for (const [key, value] of sortedEntries) {
    canonical[key] = value;
  }
  return canonical;
}

export function compileI18nComplianceBundle(
  input: I18nComplianceInput,
  signingSecret: string,
  degraded = false,
): I18nComplianceOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("Signing secret is required");
  }

  if (!LOCALE_PATTERN.test(input.locale)) {
    throw new Error(
      `Invalid locale: "${input.locale}". Expected format xx-XX.`,
    );
  }

  const messageEntries = Object.entries(input.messages);
  for (const [key, value] of messageEntries) {
    assertBalancedIcuBraces(key, value);
  }

  const effectiveLocale = degraded ? FALLBACK_LOCALE : input.locale;
  const textDirection = resolveTextDirection(effectiveLocale);
  const complianceFramework = REGION_COMPLIANCE_MAP[input.regionCode];

  const serializedMessages = JSON.stringify(input.messages);
  const estimatedGzipBytes = Math.ceil(
    Buffer.byteLength(serializedMessages, "utf8") * GZIP_ESTIMATE_RATIO,
  );
  const bundleSlaMet = estimatedGzipBytes < BUNDLE_SLA_LIMIT_BYTES;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    requestedLocale: input.locale,
    effectiveLocale,
    textDirection,
    regionCode: input.regionCode,
    complianceFramework,
    degraded,
    messageCount: messageEntries.length,
    estimatedGzipBytes,
    bundleSlaMet,
    messages: canonicalizeMessages(input.messages),
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");
  const bundleSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    tenantId: input.tenantId,
    requestedLocale: input.locale,
    effectiveLocale,
    textDirection,
    regionCode: input.regionCode,
    complianceFramework,
    degraded,
    messageCount: messageEntries.length,
    estimatedGzipBytes,
    bundleSlaMet,
    canonicalPayload,
    auditChecksum,
    bundleSignature,
  };
}
