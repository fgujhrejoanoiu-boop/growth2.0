import { createHmac } from "node:crypto";
import {
  buildDeterministicPdfExportPlan,
  type PdfReportExportInput,
} from "../../src/services/growth2/r16F24PdfReportExportEngine";

const TEST_SIGNING_SECRET = "test-ephemeral-signing-key-r16f24";

function createBaseInput(
  overrides: Partial<PdfReportExportInput> = {},
): PdfReportExportInput {
  return {
    tenantId: "tenant_alpha",
    reportTitle: "Quarterly Growth Summary",
    brandName: "Acme Analytics",
    brandColorHex: "#1a2b3c",
    sections: [
      {
        heading: "Acquisition",
        body: "Organic signups increased by 14%.",
        metricCount: 4,
      },
      {
        heading: "Activation",
        body: "Day-1 onboarding completion improved.",
        metricCount: 3,
      },
      {
        heading: "Retention",
        body: "Weekly cohorts remained steady.",
        metricCount: 2,
      },
    ],
    ...overrides,
  };
}

describe("r16F24PdfReportExportEngine", () => {
  it("produces an identical documentDigest and auditChecksum across repeated calls", () => {
    const input = createBaseInput();

    const first = buildDeterministicPdfExportPlan(input, TEST_SIGNING_SECRET);
    const second = buildDeterministicPdfExportPlan(input, TEST_SIGNING_SECRET);

    expect(first.documentDigest).toBe(second.documentDigest);
    expect(first.auditChecksum).toBe(second.auditChecksum);
    expect(first.exportSignature).toBe(second.exportSignature);
    expect(first.canonicalHtml).toBe(second.canonicalHtml);
    expect(first.pdfStandard).toBe("PDF/A-2b");
    expect(first.renderFormat).toBe("PDF/A-2b");
    expect(first.degradedFallback).toBe(false);
    expect(first.estimatedPages).toBe(2);
    expect(first.sectionCount).toBe(3);
    expect(first.totalMetricCount).toBe(9);
  });

  it("HTML-escapes XSS payloads in reportTitle, brandName, and section heading/body", () => {
    const xssInput = createBaseInput({
      reportTitle: `<script>alert("title")</script> & More`,
      brandName: `Brand <img src=x onerror='evil()'>`,
      sections: [
        {
          heading: `<script>alert(1)</script>`,
          body: `Body with <b>tags</b> & "quotes" and 'apostrophes'.`,
        },
      ],
    });

    const result = buildDeterministicPdfExportPlan(
      xssInput,
      TEST_SIGNING_SECRET,
    );

    expect(result.canonicalHtml).not.toContain("<script>");
    expect(result.canonicalHtml).not.toContain("<img ");
    expect(result.canonicalHtml).toContain(
      "&lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt; &amp; More",
    );
    expect(result.canonicalHtml).toContain(
      "Brand &lt;img src=x onerror=&#39;evil()&#39;&gt;",
    );
    expect(result.canonicalHtml).toContain(
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );
    expect(result.canonicalHtml).toContain(
      "Body with &lt;b&gt;tags&lt;/b&gt; &amp; &quot;quotes&quot; and &#39;apostrophes&#39;.",
    );
    expect(result.estimatedPages).toBe(1);
  });

  it("rejects invalid brandColorHex values", () => {
    const invalidColors = ["1a2b3c", "#12345", "#1234567", "#GGGGGG", "red"];

    for (const badColor of invalidColors) {
      expect(() =>
        buildDeterministicPdfExportPlan(
          createBaseInput({ brandColorHex: badColor }),
          TEST_SIGNING_SECRET,
        ),
      ).toThrow(/Invalid brandColorHex/);
    }
  });

  it("returns html_fallback and degradedFallback=true when degraded mode is enabled", () => {
    const input = createBaseInput({ pdfStandard: "PDF-1.7" });

    const normal = buildDeterministicPdfExportPlan(
      input,
      TEST_SIGNING_SECRET,
      false,
    );
    const degraded = buildDeterministicPdfExportPlan(
      input,
      TEST_SIGNING_SECRET,
      true,
    );

    expect(normal.renderFormat).toBe("PDF-1.7");
    expect(normal.degradedFallback).toBe(false);
    expect(degraded.renderFormat).toBe("html_fallback");
    expect(degraded.degradedFallback).toBe(true);
    expect(degraded.documentDigest).toBe(normal.documentDigest);
    expect(degraded.auditChecksum).not.toBe(normal.auditChecksum);
  });

  it("computes a verifiable HMAC-SHA256 exportSignature over auditChecksum", () => {
    const result = buildDeterministicPdfExportPlan(
      createBaseInput(),
      TEST_SIGNING_SECRET,
    );
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.exportSignature).toMatch(/^[0-9a-f]{64}$/);
    expect(result.documentDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.exportSignature).toBe(expectedSignature);

    const otherSecretResult = buildDeterministicPdfExportPlan(
      createBaseInput(),
      "different-ephemeral-signing-key",
    );
    expect(otherSecretResult.exportSignature).not.toBe(result.exportSignature);
  });
});
