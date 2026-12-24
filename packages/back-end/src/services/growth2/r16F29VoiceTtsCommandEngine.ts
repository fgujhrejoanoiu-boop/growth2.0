import { createHash, createHmac } from "node:crypto";

export type VoiceAudioCodec = "opus" | "pcm16";

export type VoiceCommandIntent =
  | "create_flag"
  | "query_metric"
  | "navigate"
  | "read_summary";

export interface VoiceTtsChunk {
  readonly index: number;
  readonly text: string;
  readonly sha256: string;
}

export interface VoiceTtsCommandInput {
  readonly tenantId: string;
  readonly locale: string;
  readonly transcriptText: string;
  readonly codec?: VoiceAudioCodec;
  readonly vadSilenceMs?: number;
}

export interface VoiceTtsCommandOutput {
  readonly tenantId: string;
  readonly locale: string;
  readonly codec: VoiceAudioCodec;
  readonly vadSilenceMs: number;
  readonly intent: VoiceCommandIntent;
  readonly chunks: ReadonlyArray<VoiceTtsChunk>;
  readonly estimatedTtfaMs: number;
  readonly slaMet: boolean;
  readonly audioStreamEnabled: boolean;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly voiceSignature: string;
}

const LOCALE_PATTERN = /^[a-z]{2}-[A-Z]{2}$/;
const MAX_CHUNK_LENGTH = 160;
const MIN_VAD_SILENCE_MS = 150;
const MAX_VAD_SILENCE_MS = 2000;
const DEFAULT_VAD_SILENCE_MS = 450;
const TTFA_SLA_LIMIT_MS = 220;

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function clampVadSilenceMs(value?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_VAD_SILENCE_MS;
  }
  return Math.min(
    MAX_VAD_SILENCE_MS,
    Math.max(MIN_VAD_SILENCE_MS, Math.round(value)),
  );
}

function splitIntoChunks(transcript: string): ReadonlyArray<VoiceTtsChunk> {
  const trimmed = transcript.trim();
  if (trimmed.length === 0) {
    return [];
  }

  const chunks: VoiceTtsChunk[] = [];
  for (let offset = 0; offset < trimmed.length; offset += MAX_CHUNK_LENGTH) {
    const text = trimmed.slice(offset, offset + MAX_CHUNK_LENGTH);
    chunks.push({
      index: chunks.length,
      text,
      sha256: sha256Hex(text),
    });
  }

  return chunks;
}

function classifyIntent(transcript: string): VoiceCommandIntent {
  const normalized = transcript.toLowerCase();
  if (normalized.includes("flag")) {
    return "create_flag";
  }
  if (normalized.includes("metric") || normalized.includes("conversion")) {
    return "query_metric";
  }
  if (normalized.includes("open") || normalized.includes("go to")) {
    return "navigate";
  }
  return "read_summary";
}

export function planVoiceTtsSession(
  input: VoiceTtsCommandInput,
  signingSecret: string,
  degraded = false,
): VoiceTtsCommandOutput {
  if (!LOCALE_PATTERN.test(input.locale)) {
    throw new Error(
      `Invalid locale: "${input.locale}". Expected format xx-XX.`,
    );
  }

  if (typeof signingSecret !== "string" || signingSecret.trim().length === 0) {
    throw new Error("signingSecret must be a non-empty string.");
  }

  const codec: VoiceAudioCodec = input.codec ?? "opus";
  const vadSilenceMs = clampVadSilenceMs(input.vadSilenceMs);
  const chunks = splitIntoChunks(input.transcriptText);
  const intent = classifyIntent(input.transcriptText);

  const audioStreamEnabled = !degraded;
  const degradedFallback = degraded;
  const estimatedTtfaMs = degraded ? 0 : codec === "opus" ? 140 : 185;
  const slaMet = !degraded && estimatedTtfaMs < TTFA_SLA_LIMIT_MS;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    locale: input.locale,
    codec,
    vadSilenceMs,
    intent,
    chunks,
    estimatedTtfaMs,
    slaMet,
    audioStreamEnabled,
    degradedFallback,
  });

  const auditChecksum = sha256Hex(canonicalPayload);
  const voiceSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    tenantId: input.tenantId,
    locale: input.locale,
    codec,
    vadSilenceMs,
    intent,
    chunks,
    estimatedTtfaMs,
    slaMet,
    audioStreamEnabled,
    degradedFallback,
    auditChecksum,
    voiceSignature,
  };
}
