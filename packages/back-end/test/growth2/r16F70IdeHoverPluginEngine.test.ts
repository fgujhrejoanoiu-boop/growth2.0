import { createHmac } from "node:crypto";
import {
  buildIdeInlineHoverCard,
  type IdeHoverInput,
} from "../../src/services/growth2/r16F70IdeHoverPluginEngine";

describe("r16F70IdeHoverPluginEngine", () => {
  const signingSecret = "test-ide-hover-signing-secret-r16-f70";

  const baseInput: IdeHoverInput = {
    tenantId: "tenant-acme",
    flagKey: "checkout-express-pay",
    environment: "production",
    enabled: true,
    rolloutPct: 45,
    experimentLiftPct: 3.2,
    experimentPValue: 0.012,
    wsRevision: 12,
  };

  it("builds live hover markdown with lift & p-value and readOnlyOidc === true", () => {
    const result = buildIdeInlineHoverCard(baseInput, signingSecret);

    expect(result.flagKey).toBe("checkout-express-pay");
    expect(result.environment).toBe("production");
    expect(result.readOnlyOidc).toBe(true);
    expect(result.lookupSlaMet).toBe(true);
    expect(result.wsRevision).toBe(12);
    expect(result.hoverMode).toBe("live_ws_hover_card");
    expect(result.degradedFallback).toBe(false);
    expect(result.markdownPreview).toBe(
      "**checkout-express-pay** (production): ON @ 45% — Lift +3.2% (p=0.012)",
    );
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.hoverSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("formats negative lift and missing experiment states properly", () => {
    const negativeLift = buildIdeInlineHoverCard(
      {
        ...baseInput,
        experimentLiftPct: -1.5,
        experimentPValue: undefined,
      },
      signingSecret,
    );
    expect(negativeLift.markdownPreview).toBe(
      "**checkout-express-pay** (production): ON @ 45% — Lift -1.5% (p=n/a)",
    );

    const noExperiment = buildIdeInlineHoverCard(
      {
        ...baseInput,
        enabled: false,
        rolloutPct: 0,
        experimentLiftPct: undefined,
        experimentPValue: undefined,
      },
      signingSecret,
    );
    expect(noExperiment.markdownPreview).toBe(
      "**checkout-express-pay** (production): OFF @ 0% — No active experiment",
    );
  });

  it("rejects invalid rolloutPct and malformed required inputs", () => {
    expect(() =>
      buildIdeInlineHoverCard({ ...baseInput, rolloutPct: -1 }, signingSecret),
    ).toThrow("Invalid IDE hover inputs");

    expect(() =>
      buildIdeInlineHoverCard({ ...baseInput, rolloutPct: 101 }, signingSecret),
    ).toThrow("Invalid IDE hover inputs");

    expect(() =>
      buildIdeInlineHoverCard({ ...baseInput, wsRevision: 0 }, signingSecret),
    ).toThrow("Invalid IDE hover inputs");

    expect(() =>
      buildIdeInlineHoverCard({ ...baseInput, flagKey: "   " }, signingSecret),
    ).toThrow("Invalid IDE hover inputs");

    expect(() =>
      buildIdeInlineHoverCard({ ...baseInput, environment: "" }, signingSecret),
    ).toThrow("Invalid IDE hover inputs");
  });

  it("uses cached_state_only_fallback when degraded mode is enabled", () => {
    const result = buildIdeInlineHoverCard(baseInput, signingSecret, true);

    expect(result.hoverMode).toBe("cached_state_only_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.readOnlyOidc).toBe(true);
    expect(result.lookupSlaMet).toBe(true);
    expect(result.markdownPreview).toBe(
      "**checkout-express-pay** (production): ON @ 45% — Experiment telemetry paused (cached flag state)",
    );
  });

  it("produces a verifiable HMAC-SHA256 hoverSignature over auditChecksum", () => {
    const result = buildIdeInlineHoverCard(baseInput, signingSecret);

    const expectedSignature = createHmac("sha256", signingSecret)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.hoverSignature).toBe(expectedSignature);

    const wrongKeySignature = createHmac("sha256", "different-secret")
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.hoverSignature).not.toBe(wrongKeySignature);
  });
});
