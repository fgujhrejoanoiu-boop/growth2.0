import { createHash, createHmac } from "node:crypto";
import {
  compileI18nComplianceBundle,
  type I18nComplianceInput,
} from "../../src/services/growth2/r16F33I18nComplianceEngine";

describe("r16F33I18nComplianceEngine", () => {
  const testSecret = "unit-test-hmac-secret-key-do-not-use-in-prod";

  const baseMessages: Record<string, string> = {
    greeting: "Hello, {name}!",
    items: "{count, plural, one {# item} other {# items}}",
  };

  it("resolves ar-SA to rtl direction", () => {
    const input: I18nComplianceInput = {
      tenantId: "tenant-rtl",
      locale: "ar-SA",
      regionCode: "APAC",
      messages: baseMessages,
    };

    const result = compileI18nComplianceBundle(input, testSecret);
    expect(result.effectiveLocale).toBe("ar-SA");
    expect(result.textDirection).toBe("rtl");
  });

  it("resolves en-US to ltr direction", () => {
    const input: I18nComplianceInput = {
      tenantId: "tenant-ltr",
      locale: "en-US",
      regionCode: "US",
      messages: baseMessages,
    };

    const result = compileI18nComplianceBundle(input, testSecret);
    expect(result.effectiveLocale).toBe("en-US");
    expect(result.textDirection).toBe("ltr");
    expect(result.complianceFramework).toBe("CCPA");
  });

  it("maps region codes to compliance frameworks (EU -> GDPR, IN -> DPDP)", () => {
    const euResult = compileI18nComplianceBundle(
      {
        tenantId: "tenant-eu",
        locale: "en-GB",
        regionCode: "EU",
        messages: baseMessages,
      },
      testSecret,
    );
    expect(euResult.complianceFramework).toBe("GDPR");

    const inResult = compileI18nComplianceBundle(
      {
        tenantId: "tenant-in",
        locale: "hi-IN",
        regionCode: "IN",
        messages: baseMessages,
      },
      testSecret,
    );
    expect(inResult.complianceFramework).toBe("DPDP");

    const brResult = compileI18nComplianceBundle(
      {
        tenantId: "tenant-br",
        locale: "pt-BR",
        regionCode: "BR",
        messages: baseMessages,
      },
      testSecret,
    );
    expect(brResult.complianceFramework).toBe("LGPD");

    const apacResult = compileI18nComplianceBundle(
      {
        tenantId: "tenant-apac",
        locale: "ja-JP",
        regionCode: "APAC",
        messages: baseMessages,
      },
      testSecret,
    );
    expect(apacResult.complianceFramework).toBe("PDPA");
  });

  it("throws on invalid locale format", () => {
    expect(() =>
      compileI18nComplianceBundle(
        {
          tenantId: "tenant-bad-locale",
          locale: "en_us",
          regionCode: "US",
          messages: baseMessages,
        },
        testSecret,
      ),
    ).toThrow("Invalid locale");
  });

  it("throws on unbalanced ICU braces", () => {
    expect(() =>
      compileI18nComplianceBundle(
        {
          tenantId: "tenant-bad-icu-open",
          locale: "en-US",
          regionCode: "US",
          messages: {
            broken: "Hello, {name!",
          },
        },
        testSecret,
      ),
    ).toThrow("Invalid ICU message");

    expect(() =>
      compileI18nComplianceBundle(
        {
          tenantId: "tenant-bad-icu-close",
          locale: "en-US",
          regionCode: "US",
          messages: {
            broken: "Hello, name}!",
          },
        },
        testSecret,
      ),
    ).toThrow("Invalid ICU message");
  });

  it("falls back to en-US and ltr when degraded mode is enabled", () => {
    const result = compileI18nComplianceBundle(
      {
        tenantId: "tenant-degraded",
        locale: "ar-SA",
        regionCode: "EU",
        messages: baseMessages,
      },
      testSecret,
      true,
    );

    expect(result.requestedLocale).toBe("ar-SA");
    expect(result.effectiveLocale).toBe("en-US");
    expect(result.textDirection).toBe("ltr");
    expect(result.degraded).toBe(true);
    expect(result.complianceFramework).toBe("GDPR");
  });

  it("evaluates bundle SLA threshold at estimatedGzipBytes < 15360", () => {
    const smallResult = compileI18nComplianceBundle(
      {
        tenantId: "tenant-small",
        locale: "en-US",
        regionCode: "US",
        messages: baseMessages,
      },
      testSecret,
    );
    expect(smallResult.estimatedGzipBytes).toBeLessThan(15360);
    expect(smallResult.bundleSlaMet).toBe(true);

    const largeMessages: Record<string, string> = {};
    for (let i = 0; i < 400; i += 1) {
      largeMessages[`key_${i}`] = "X".repeat(90);
    }

    const largeResult = compileI18nComplianceBundle(
      {
        tenantId: "tenant-large",
        locale: "en-US",
        regionCode: "US",
        messages: largeMessages,
      },
      testSecret,
    );
    expect(largeResult.estimatedGzipBytes).toBeGreaterThanOrEqual(15360);
    expect(largeResult.bundleSlaMet).toBe(false);
  });

  it("computes verifiable SHA-256 auditChecksum and HMAC-SHA256 bundleSignature", () => {
    const result = compileI18nComplianceBundle(
      {
        tenantId: "tenant-crypto",
        locale: "he-IL",
        regionCode: "EU",
        messages: baseMessages,
      },
      testSecret,
    );

    const expectedChecksum = createHash("sha256")
      .update(result.canonicalPayload, "utf8")
      .digest("hex");
    const expectedSignature = createHmac("sha256", testSecret)
      .update(expectedChecksum, "utf8")
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.bundleSignature).toBe(expectedSignature);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.bundleSignature).toMatch(/^[a-f0-9]{64}$/);

    const otherSecretResult = compileI18nComplianceBundle(
      {
        tenantId: "tenant-crypto",
        locale: "he-IL",
        regionCode: "EU",
        messages: baseMessages,
      },
      "different-secret",
    );
    expect(otherSecretResult.bundleSignature).not.toBe(result.bundleSignature);
  });
});
