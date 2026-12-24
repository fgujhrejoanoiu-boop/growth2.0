import { createHmac } from "node:crypto";
import {
  evaluateOnboardingImportPlan,
  ImporterTemplateInput,
} from "../../src/services/growth2/r16F19ImporterTemplateEngine";

const TEST_SIGNING_SECRET = "test-r16-f19-hmac-secret-value";

function makeBaseInput(
  overrides: Partial<ImporterTemplateInput> = {},
): ImporterTemplateInput {
  return {
    tenantId: "tenant-acme",
    sourcePlatform: "launchdarkly",
    templateId: "tpl-growth-onboarding-v1",
    dryRun: false,
    items: [
      {
        key: "checkout-v2",
        rolloutPct: 25,
        enabled: true,
        environment: "production",
      },
      {
        key: "pricing-banner",
        rolloutPct: 100,
        enabled: false,
        environment: "staging",
      },
    ],
    ...overrides,
  };
}

describe("R16-F19 Importer & Interactive Template Engine", () => {
  it("returns ready_to_import for a clean non-dryRun import", () => {
    const result = evaluateOnboardingImportPlan(
      makeBaseInput(),
      TEST_SIGNING_SECRET,
    );

    expect(result.onboardingState).toBe("ready_to_import");
    expect(result.validItemCount).toBe(2);
    expect(result.invalidItemCount).toBe(0);
    expect(result.duplicateKeys).toEqual([]);
    expect(result.validationErrors).toEqual([]);
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.importSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("returns validated_dry_run when dryRun is true and all items are valid", () => {
    const result = evaluateOnboardingImportPlan(
      makeBaseInput({ dryRun: true, sourcePlatform: "optimizely" }),
      TEST_SIGNING_SECRET,
    );

    expect(result.onboardingState).toBe("validated_dry_run");
    expect(result.degradedFallback).toBe(false);
    expect(result.validItemCount).toBe(2);
    expect(result.invalidItemCount).toBe(0);
  });

  it("returns degraded_preview with degradedFallback=true when degraded mode is enabled", () => {
    const result = evaluateOnboardingImportPlan(
      makeBaseInput({ dryRun: true, sourcePlatform: "split" }),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.onboardingState).toBe("degraded_preview");
    expect(result.degradedFallback).toBe(true);
    expect(result.validationErrors).toEqual([]);
  });

  it("returns validation_failed for duplicate keys", () => {
    const result = evaluateOnboardingImportPlan(
      makeBaseInput({
        sourcePlatform: "csv",
        items: [
          {
            key: "shared-flag",
            rolloutPct: 50,
            enabled: true,
            environment: "production",
          },
          {
            key: "shared-flag",
            rolloutPct: 10,
            enabled: false,
            environment: "staging",
          },
        ],
      }),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.onboardingState).toBe("validation_failed");
    expect(result.degradedFallback).toBe(false);
    expect(result.duplicateKeys).toEqual(["shared-flag"]);
    expect(result.validItemCount).toBe(0);
    expect(result.invalidItemCount).toBe(2);
    expect(result.validationErrors.length).toBe(2);
  });

  it("returns validation_failed for out-of-range rolloutPct (> 100 or < 0)", () => {
    const result = evaluateOnboardingImportPlan(
      makeBaseInput({
        items: [
          {
            key: "too-high",
            rolloutPct: 101,
            enabled: true,
            environment: "production",
          },
          {
            key: "too-low",
            rolloutPct: -1,
            enabled: true,
            environment: "production",
          },
          {
            key: "valid-boundary",
            rolloutPct: 0,
            enabled: false,
            environment: "production",
          },
        ],
      }),
      TEST_SIGNING_SECRET,
    );

    expect(result.onboardingState).toBe("validation_failed");
    expect(result.validItemCount).toBe(1);
    expect(result.invalidItemCount).toBe(2);
    expect(result.validationErrors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("rolloutPct"),
        expect.stringContaining("received -1"),
      ]),
    );
  });

  it("returns validation_failed for empty key or environment", () => {
    const result = evaluateOnboardingImportPlan(
      makeBaseInput({
        items: [
          {
            key: "   ",
            rolloutPct: 50,
            enabled: true,
            environment: "production",
          },
          {
            key: "missing-env",
            rolloutPct: 50,
            enabled: true,
            environment: "",
          },
        ],
      }),
      TEST_SIGNING_SECRET,
    );

    expect(result.onboardingState).toBe("validation_failed");
    expect(result.validItemCount).toBe(0);
    expect(result.invalidItemCount).toBe(2);
    expect(result.validationErrors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("key must be a non-empty string"),
        expect.stringContaining("environment must be a non-empty string"),
      ]),
    );
  });

  it("computes a verifiable HMAC-SHA256 importSignature over auditChecksum", () => {
    const input = makeBaseInput();
    const result = evaluateOnboardingImportPlan(input, TEST_SIGNING_SECRET);

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.importSignature).toBe(expectedSignature);

    const differentSecretResult = evaluateOnboardingImportPlan(
      input,
      "different-secret-value",
    );
    expect(differentSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(differentSecretResult.importSignature).not.toBe(
      result.importSignature,
    );
  });
});
