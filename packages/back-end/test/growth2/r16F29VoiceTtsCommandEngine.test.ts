import { createHash, createHmac } from "node:crypto";
import { planVoiceTtsSession } from "../../src/services/growth2/r16F29VoiceTtsCommandEngine";

const TEST_SIGNING_SECRET = "test-voice-signing-secret-r16-f29";

describe("r16F29VoiceTtsCommandEngine", () => {
  it("splits transcripts deterministically into chunks of at most 160 chars with SHA-256 digests", () => {
    const longTranscript = `  ${"A".repeat(160)}${"B".repeat(160)}${"C".repeat(45)}  `;
    const first = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "en-US",
        transcriptText: longTranscript,
      },
      TEST_SIGNING_SECRET,
    );
    const second = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "en-US",
        transcriptText: longTranscript,
      },
      TEST_SIGNING_SECRET,
    );

    expect(first).toEqual(second);
    expect(first.chunks).toHaveLength(3);
    expect(first.chunks[0]).toEqual({
      index: 0,
      text: "A".repeat(160),
      sha256: createHash("sha256")
        .update("A".repeat(160), "utf8")
        .digest("hex"),
    });
    expect(first.chunks[1]).toEqual({
      index: 1,
      text: "B".repeat(160),
      sha256: createHash("sha256")
        .update("B".repeat(160), "utf8")
        .digest("hex"),
    });
    expect(first.chunks[2]).toEqual({
      index: 2,
      text: "C".repeat(45),
      sha256: createHash("sha256").update("C".repeat(45), "utf8").digest("hex"),
    });
    expect(first.chunks.every((chunk) => chunk.text.length <= 160)).toBe(true);
  });

  it("classifies voice intents deterministically from transcript keywords", () => {
    const createFlag = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "en-US",
        transcriptText: "Please create a new checkout Flag for beta users.",
      },
      TEST_SIGNING_SECRET,
    );
    expect(createFlag.intent).toBe("create_flag");

    const queryMetric = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "en-GB",
        transcriptText: "Show me today's Metric dashboard.",
      },
      TEST_SIGNING_SECRET,
    );
    expect(queryMetric.intent).toBe("query_metric");

    const queryConversion = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "en-GB",
        transcriptText: "What is our weekly conversion rate?",
      },
      TEST_SIGNING_SECRET,
    );
    expect(queryConversion.intent).toBe("query_metric");

    const navigateOpen = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "fr-FR",
        transcriptText: "Open the experiments list.",
      },
      TEST_SIGNING_SECRET,
    );
    expect(navigateOpen.intent).toBe("navigate");

    const navigateGoTo = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "de-DE",
        transcriptText: "Go to billing settings.",
      },
      TEST_SIGNING_SECRET,
    );
    expect(navigateGoTo.intent).toBe("navigate");

    const readSummary = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "hi-IN",
        transcriptText: "Summarize yesterday's release notes.",
      },
      TEST_SIGNING_SECRET,
    );
    expect(readSummary.intent).toBe("read_summary");
  });

  it("throws an error containing 'Invalid locale' for malformed locales", () => {
    const invalidLocales = ["en", "en_US", "EN-US", "en-us", "eng-USA", ""];
    for (const locale of invalidLocales) {
      expect(() =>
        planVoiceTtsSession(
          {
            tenantId: "tenant-alpha",
            locale,
            transcriptText: "Hello world.",
          },
          TEST_SIGNING_SECRET,
        ),
      ).toThrow(/Invalid locale/);
    }
  });

  it("meets TTFA SLA (< 220ms) for opus and pcm16 and clamps vadSilenceMs", () => {
    const opusResult = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "en-US",
        transcriptText: "Read summary",
        vadSilenceMs: 50,
      },
      TEST_SIGNING_SECRET,
    );
    expect(opusResult.codec).toBe("opus");
    expect(opusResult.estimatedTtfaMs).toBe(140);
    expect(opusResult.estimatedTtfaMs).toBeLessThan(220);
    expect(opusResult.slaMet).toBe(true);
    expect(opusResult.vadSilenceMs).toBe(150);

    const pcmResult = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "en-US",
        transcriptText: "Read summary",
        codec: "pcm16",
        vadSilenceMs: 5000,
      },
      TEST_SIGNING_SECRET,
    );
    expect(pcmResult.codec).toBe("pcm16");
    expect(pcmResult.estimatedTtfaMs).toBe(185);
    expect(pcmResult.estimatedTtfaMs).toBeLessThan(220);
    expect(pcmResult.slaMet).toBe(true);
    expect(pcmResult.vadSilenceMs).toBe(2000);
  });

  it("disables audio stream and sets degraded fallback in degraded mode", () => {
    const degraded = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "en-US",
        transcriptText: "Check conversion metric",
        codec: "opus",
      },
      TEST_SIGNING_SECRET,
      true,
    );

    expect(degraded.audioStreamEnabled).toBe(false);
    expect(degraded.degradedFallback).toBe(true);
    expect(degraded.estimatedTtfaMs).toBe(0);
    expect(degraded.slaMet).toBe(false);
  });

  it("produces a verifiable HMAC-SHA256 voiceSignature bound to the signingSecret", () => {
    const result = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "en-US",
        transcriptText: "Open analytics overview.",
      },
      TEST_SIGNING_SECRET,
    );

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum, "utf8")
      .digest("hex");
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.voiceSignature).toBe(expectedSignature);

    const differentSecretResult = planVoiceTtsSession(
      {
        tenantId: "tenant-alpha",
        locale: "en-US",
        transcriptText: "Open analytics overview.",
      },
      "another-signing-secret",
    );
    expect(differentSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(differentSecretResult.voiceSignature).not.toBe(
      result.voiceSignature,
    );
  });
});
