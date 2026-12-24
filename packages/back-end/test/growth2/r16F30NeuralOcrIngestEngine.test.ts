import { createHmac } from "node:crypto";
import {
  NeuralOcrIngestInput,
  routeNeuralOcrIngestion,
} from "../../src/services/growth2/r16F30NeuralOcrIngestEngine";

describe("r16F30NeuralOcrIngestEngine", () => {
  const testSecret = "test-signing-secret-r16-f30";

  const baseInput: NeuralOcrIngestInput = {
    tenantId: "tenant_growth_01",
    attachmentName: "invoice_q4.pdf",
    mimeType: "application/pdf",
    pages: [
      {
        pageNumber: 1,
        confidence: 0.92,
        extractedText: "Invoice Total 1200",
        wordBoxes: [
          { text: "Invoice", bbox: [0.1, 0.2, 0.3, 0.25] },
          { text: "Total", bbox: [0.35, 0.2, 0.5, 0.25] },
          { text: "1200", bbox: [0.55, 0.2, 0.7, 0.25] },
        ],
      },
      {
        pageNumber: 2,
        confidence: 0.74,
        extractedText: "Line items table",
        wordBoxes: [
          { text: "Line", bbox: [0.05, 0.1, 0.2, 0.15] },
          { text: "items", bbox: [0.22, 0.1, 0.4, 0.15] },
        ],
      },
      {
        pageNumber: 3,
        confidence: 0.48,
        extractedText: "Handwritten note",
        wordBoxes: [{ text: "Note", bbox: [0.1, 0.8, 0.3, 0.9] }],
      },
    ],
  };

  it("routes pages based on confidence thresholds and builds deterministic summary metrics", () => {
    const result = routeNeuralOcrIngestion(baseInput, testSecret);

    expect(result.degraded).toBe(false);
    expect(result.routedPages).toHaveLength(3);

    expect(result.routedPages[0].routedEngine).toBe("tesseract_fast_cpu");
    expect(result.routedPages[0].estimatedMs).toBe(110);
    expect(result.routedPages[0].wordCount).toBe(3);

    expect(result.routedPages[1].routedEngine).toBe("surya_layout");
    expect(result.routedPages[1].estimatedMs).toBe(240);
    expect(result.routedPages[1].wordCount).toBe(2);

    expect(result.routedPages[2].routedEngine).toBe("minicpm_v_fallback");
    expect(result.routedPages[2].estimatedMs).toBe(420);
    expect(result.routedPages[2].wordCount).toBe(1);

    expect(result.avgPageMs).toBeCloseTo((110 + 240 + 420) / 3, 5);
    expect(result.fastPathPageCount).toBe(1);
    expect(result.avgFastPathMs).toBe(110);
    expect(result.fastPathSlaMet).toBe(true);

    expect(result.markdownTable).toBe(
      [
        "| Page | Engine | Confidence | Words |",
        "| --- | --- | --- | --- |",
        "| 1 | tesseract_fast_cpu | 0.92 | 3 |",
        "| 2 | surya_layout | 0.74 | 2 |",
        "| 3 | minicpm_v_fallback | 0.48 | 1 |",
      ].join("\n"),
    );
  });

  it("clamps bounding box coordinates to [0, 1]", () => {
    const inputWithOutOfBounds: NeuralOcrIngestInput = {
      tenantId: "tenant_growth_02",
      attachmentName: "scan.png",
      mimeType: "image/png",
      pages: [
        {
          pageNumber: 1,
          confidence: 0.9,
          extractedText: "Clamped",
          wordBoxes: [{ text: "Clamped", bbox: [-0.25, 0.4, 1.35, 1.01] }],
        },
      ],
    };

    const result = routeNeuralOcrIngestion(inputWithOutOfBounds, testSecret);
    expect(result.routedPages[0].wordBoxes[0].bbox).toEqual([0, 0.4, 1, 1]);
  });

  it("throws Invalid OCR page when confidence is greater than 1", () => {
    const invalidInput: NeuralOcrIngestInput = {
      tenantId: "tenant_growth_03",
      attachmentName: "bad.jpeg",
      mimeType: "image/jpeg",
      pages: [
        {
          pageNumber: 1,
          confidence: 1.05,
          extractedText: "Invalid",
          wordBoxes: [],
        },
      ],
    };

    expect(() => routeNeuralOcrIngestion(invalidInput, testSecret)).toThrow(
      "Invalid OCR page",
    );
  });

  it("throws Invalid OCR page when pages array is empty or confidence is negative", () => {
    const emptyPagesInput: NeuralOcrIngestInput = {
      tenantId: "tenant_growth_03",
      attachmentName: "empty.pdf",
      mimeType: "application/pdf",
      pages: [],
    };
    expect(() => routeNeuralOcrIngestion(emptyPagesInput, testSecret)).toThrow(
      "Invalid OCR page",
    );

    const negativeConfidenceInput: NeuralOcrIngestInput = {
      tenantId: "tenant_growth_03",
      attachmentName: "neg.pdf",
      mimeType: "application/pdf",
      pages: [
        {
          pageNumber: 1,
          confidence: -0.1,
          extractedText: "Negative",
          wordBoxes: [],
        },
      ],
    };
    expect(() =>
      routeNeuralOcrIngestion(negativeConfidenceInput, testSecret),
    ).toThrow("Invalid OCR page");
  });

  it("forces tesseract_fast_cpu at 95ms for all pages in degraded mode", () => {
    const result = routeNeuralOcrIngestion(baseInput, testSecret, true);

    expect(result.degraded).toBe(true);
    for (const page of result.routedPages) {
      expect(page.routedEngine).toBe("tesseract_fast_cpu");
      expect(page.estimatedMs).toBe(95);
    }
    expect(result.avgPageMs).toBe(95);
    expect(result.fastPathPageCount).toBe(3);
    expect(result.avgFastPathMs).toBe(95);
    expect(result.fastPathSlaMet).toBe(true);
  });

  it("generates a verifiable SHA-256 auditChecksum and HMAC-SHA256 ocrSignature", () => {
    const result = routeNeuralOcrIngestion(baseInput, testSecret);
    const otherSecretResult = routeNeuralOcrIngestion(
      baseInput,
      "different-secret",
    );

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.ocrSignature).toMatch(/^[a-f0-9]{64}$/);

    const expectedSignature = createHmac("sha256", testSecret)
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.ocrSignature).toBe(expectedSignature);
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.ocrSignature).not.toBe(result.ocrSignature);
  });
});
