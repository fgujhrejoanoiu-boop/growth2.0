import { createHmac } from "node:crypto";
import {
  detectTelemetryDrop,
  type TelemetryDropInput,
} from "../../src/services/growth2/r16F65TelemetryDropDetectorEngine";

const TEST_SIGNING_SECRET = "test-signing-secret-value";

describe("r16F65TelemetryDropDetectorEngine", () => {
  const baseInput: TelemetryDropInput = {
    tenantId: "tenant_123",
    streamKey: "checkout_pixel_events",
    seasonalBaselineRate: 1000,
    observedRates: [990, 995, 1005, 985, 1000],
    ewmaAlpha: 0.3,
    dropThresholdPct: 20,
  };

  it("detects broken-pixel telemetry drop via EWMA/CUSUM", () => {
    const result = detectTelemetryDrop(
      {
        ...baseInput,
        observedRates: [800, 400, 120, 50, 10],
      },
      TEST_SIGNING_SECRET,
    );

    expect(result.streamKey).toBe("checkout_pixel_events");
    expect(result.dropDetected).toBe(true);
    expect(result.metadataOnlyAlert).toBe(true);
    expect(result.detectorMode).toBe("ewma_cusum_seasonal");
    expect(result.degradedFallback).toBe(false);
    expect(result.dropPct).toBeGreaterThanOrEqual(20);
    expect(result.cusumScore).toBeGreaterThanOrEqual(1.5);
    expect(result.ewmaRate).toBeLessThan(baseInput.seasonalBaselineRate);
  });

  it("does not false-alert on stable seasonal stream", () => {
    const result = detectTelemetryDrop(baseInput, TEST_SIGNING_SECRET);

    expect(result.dropDetected).toBe(false);
    expect(result.metadataOnlyAlert).toBe(true);
    expect(result.detectorMode).toBe("ewma_cusum_seasonal");
    expect(result.degradedFallback).toBe(false);
    expect(result.dropPct).toBeLessThan(baseInput.dropThresholdPct);
    expect(result.cusumScore).toBeLessThan(1.5);
  });

  it("throws when seasonal baseline rate is invalid", () => {
    expect(() =>
      detectTelemetryDrop(
        {
          ...baseInput,
          seasonalBaselineRate: 0,
        },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid telemetry drop detector inputs");

    expect(() =>
      detectTelemetryDrop(
        {
          ...baseInput,
          seasonalBaselineRate: -50,
        },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid telemetry drop detector inputs");
  });

  it("uses static_threshold_fallback in degraded mode", () => {
    const result = detectTelemetryDrop(
      {
        ...baseInput,
        observedRates: [1000, 1000, 750],
      },
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.detectorMode).toBe("static_threshold_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.dropPct).toBe(25);
    expect(result.dropDetected).toBe(true);
    expect(result.metadataOnlyAlert).toBe(true);
  });

  it("produces verifiable HMAC-SHA256 detectorSignature from auditChecksum", () => {
    const result = detectTelemetryDrop(baseInput, TEST_SIGNING_SECRET);
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.detectorSignature).toMatch(/^[a-f0-9]{64}$/);
    expect(result.detectorSignature).toBe(expectedSignature);

    const otherResult = detectTelemetryDrop(
      baseInput,
      "different-signing-secret",
    );
    expect(otherResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherResult.detectorSignature).not.toBe(result.detectorSignature);
  });
});
