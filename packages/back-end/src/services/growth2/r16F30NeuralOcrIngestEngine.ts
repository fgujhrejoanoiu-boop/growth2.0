import { createHash, createHmac } from "node:crypto";

export type NeuralOcrMimeType = "application/pdf" | "image/png" | "image/jpeg";

export type NeuralOcrEngine =
  | "tesseract_fast_cpu"
  | "surya_layout"
  | "minicpm_v_fallback";

export type BoundingBox = [number, number, number, number];

export interface NeuralOcrWordBox {
  text: string;
  bbox: BoundingBox;
}

export interface NeuralOcrPageInput {
  pageNumber: number;
  confidence: number;
  extractedText: string;
  wordBoxes: ReadonlyArray<NeuralOcrWordBox>;
}

export interface NeuralOcrIngestInput {
  tenantId: string;
  attachmentName: string;
  mimeType: NeuralOcrMimeType;
  pages: ReadonlyArray<NeuralOcrPageInput>;
}

export interface NeuralOcrRoutedPage {
  pageNumber: number;
  confidence: number;
  routedEngine: NeuralOcrEngine;
  estimatedMs: number;
  extractedText: string;
  wordBoxes: ReadonlyArray<NeuralOcrWordBox>;
  wordCount: number;
}

export interface NeuralOcrIngestOutput {
  tenantId: string;
  attachmentName: string;
  mimeType: NeuralOcrMimeType;
  degraded: boolean;
  routedPages: ReadonlyArray<NeuralOcrRoutedPage>;
  avgPageMs: number;
  fastPathPageCount: number;
  avgFastPathMs: number;
  fastPathSlaMet: boolean;
  markdownTable: string;
  auditChecksum: string;
  ocrSignature: string;
}

const DEGRADED_FAST_CPU_MS = 95;
const FAST_CPU_MS = 110;
const SURYA_LAYOUT_MS = 240;
const MINICPM_FALLBACK_MS = 420;
const FAST_PATH_SLA_MS = 180;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  if (value < 0) {
    return 0;
  }
  if (value > 1) {
    return 1;
  }
  return value;
}

function clampBbox(bbox: BoundingBox): BoundingBox {
  return [
    clampUnit(bbox[0]),
    clampUnit(bbox[1]),
    clampUnit(bbox[2]),
    clampUnit(bbox[3]),
  ];
}

function selectEngine(
  confidence: number,
  degraded: boolean,
): { routedEngine: NeuralOcrEngine; estimatedMs: number } {
  if (degraded) {
    return {
      routedEngine: "tesseract_fast_cpu",
      estimatedMs: DEGRADED_FAST_CPU_MS,
    };
  }
  if (confidence >= 0.85) {
    return {
      routedEngine: "tesseract_fast_cpu",
      estimatedMs: FAST_CPU_MS,
    };
  }
  if (confidence >= 0.65) {
    return {
      routedEngine: "surya_layout",
      estimatedMs: SURYA_LAYOUT_MS,
    };
  }
  return {
    routedEngine: "minicpm_v_fallback",
    estimatedMs: MINICPM_FALLBACK_MS,
  };
}

function buildMarkdownTable(
  routedPages: ReadonlyArray<NeuralOcrRoutedPage>,
): string {
  const lines = [
    "| Page | Engine | Confidence | Words |",
    "| --- | --- | --- | --- |",
    ...routedPages.map(
      (page) =>
        `| ${page.pageNumber} | ${page.routedEngine} | ${page.confidence.toFixed(2)} | ${page.wordCount} |`,
    ),
  ];
  return lines.join("\n");
}

export function routeNeuralOcrIngestion(
  input: NeuralOcrIngestInput,
  signingSecret: string,
  degraded = false,
): NeuralOcrIngestOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("Signing secret is required");
  }

  if (input.pages.length === 0) {
    throw new Error("Invalid OCR page: at least one page is required");
  }

  let totalPageMs = 0;
  let fastPathPageCount = 0;
  let totalFastPathMs = 0;

  const routedPages: NeuralOcrRoutedPage[] = input.pages.map((page) => {
    if (
      !Number.isFinite(page.confidence) ||
      page.confidence < 0 ||
      page.confidence > 1
    ) {
      throw new Error(
        `Invalid OCR page ${page.pageNumber}: confidence must be within [0, 1]`,
      );
    }

    const { routedEngine, estimatedMs } = selectEngine(
      page.confidence,
      degraded,
    );
    totalPageMs += estimatedMs;
    if (routedEngine === "tesseract_fast_cpu") {
      fastPathPageCount += 1;
      totalFastPathMs += estimatedMs;
    }

    const clampedWordBoxes: NeuralOcrWordBox[] = page.wordBoxes.map((wb) => ({
      text: wb.text,
      bbox: clampBbox(wb.bbox),
    }));

    return {
      pageNumber: page.pageNumber,
      confidence: page.confidence,
      routedEngine,
      estimatedMs,
      extractedText: page.extractedText,
      wordBoxes: clampedWordBoxes,
      wordCount: clampedWordBoxes.length,
    };
  });

  const avgPageMs = totalPageMs / routedPages.length;
  const avgFastPathMs =
    fastPathPageCount > 0 ? totalFastPathMs / fastPathPageCount : 0;
  const fastPathSlaMet =
    fastPathPageCount > 0 && avgFastPathMs < FAST_PATH_SLA_MS;

  const markdownTable = buildMarkdownTable(routedPages);

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    attachmentName: input.attachmentName,
    mimeType: input.mimeType,
    degraded,
    routedPages,
    avgPageMs,
    fastPathPageCount,
    avgFastPathMs,
    fastPathSlaMet,
    markdownTable,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");

  const ocrSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    tenantId: input.tenantId,
    attachmentName: input.attachmentName,
    mimeType: input.mimeType,
    degraded,
    routedPages,
    avgPageMs,
    fastPathPageCount,
    avgFastPathMs,
    fastPathSlaMet,
    markdownTable,
    auditChecksum,
    ocrSignature,
  };
}
