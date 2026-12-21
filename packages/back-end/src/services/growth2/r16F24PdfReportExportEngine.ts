import { createHash, createHmac } from "node:crypto";

export type PdfStandard = "PDF/A-2b" | "PDF-1.7";

export type PdfRenderFormat = PdfStandard | "html_fallback";

export interface PdfReportSectionInput {
  readonly heading: string;
  readonly body: string;
  readonly metricCount?: number;
}

export interface PdfReportExportInput {
  readonly tenantId: string;
  readonly reportTitle: string;
  readonly brandName: string;
  readonly brandColorHex: string;
  readonly pdfStandard?: PdfStandard;
  readonly sections: ReadonlyArray<PdfReportSectionInput>;
}

export interface PdfReportExportOutput {
  readonly tenantId: string;
  readonly reportTitle: string;
  readonly brandName: string;
  readonly brandColorHex: string;
  readonly pdfStandard: PdfStandard;
  readonly renderFormat: PdfRenderFormat;
  readonly degradedFallback: boolean;
  readonly canonicalHtml: string;
  readonly documentDigest: string;
  readonly estimatedPages: number;
  readonly sectionCount: number;
  readonly totalMetricCount: number;
  readonly auditChecksum: string;
  readonly exportSignature: string;
}

const BRAND_COLOR_HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function hmacSha256Hex(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

function buildCanonicalHtml(input: {
  readonly tenantId: string;
  readonly reportTitle: string;
  readonly brandName: string;
  readonly brandColorHex: string;
  readonly pdfStandard: PdfStandard;
  readonly sections: ReadonlyArray<PdfReportSectionInput>;
}): string {
  const escapedTenantId = escapeHtml(input.tenantId);
  const escapedTitle = escapeHtml(input.reportTitle);
  const escapedBrand = escapeHtml(input.brandName);
  const normalizedColor = input.brandColorHex.toUpperCase();

  const renderedSections = input.sections
    .map((section, index) => {
      const escapedHeading = escapeHtml(section.heading);
      const escapedBody = escapeHtml(section.body);
      const metricAttr =
        section.metricCount !== undefined
          ? ` data-metric-count="${section.metricCount}"`
          : "";
      return (
        `<section data-section-index="${index}"${metricAttr}>` +
        `<h2>${escapedHeading}</h2>` +
        `<p>${escapedBody}</p>` +
        `</section>`
      );
    })
    .join("");

  return (
    `<!DOCTYPE html>` +
    `<html lang="en" data-pdf-standard="${input.pdfStandard}" data-tenant-id="${escapedTenantId}">` +
    `<head>` +
    `<meta charset="utf-8" />` +
    `<title>${escapedTitle}</title>` +
    `<style>:root{--brand-color:${normalizedColor};}</style>` +
    `</head>` +
    `<body>` +
    `<header data-brand="${escapedBrand}" style="border-bottom:4px solid ${normalizedColor};">` +
    `<div class="brand-name">${escapedBrand}</div>` +
    `<h1>${escapedTitle}</h1>` +
    `</header>` +
    `<main>${renderedSections}</main>` +
    `</body>` +
    `</html>`
  );
}

export function buildDeterministicPdfExportPlan(
  input: PdfReportExportInput,
  signingSecret: string,
  degraded = false,
): PdfReportExportOutput {
  if (!BRAND_COLOR_HEX_PATTERN.test(input.brandColorHex)) {
    throw new Error(
      `Invalid brandColorHex "${input.brandColorHex}": expected #RRGGBB format.`,
    );
  }

  if (signingSecret.trim().length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string.");
  }

  const pdfStandard: PdfStandard = input.pdfStandard ?? "PDF/A-2b";
  const normalizedColor = input.brandColorHex.toUpperCase();
  const degradedFallback = degraded === true;
  const renderFormat: PdfRenderFormat = degradedFallback
    ? "html_fallback"
    : pdfStandard;

  const canonicalHtml = buildCanonicalHtml({
    tenantId: input.tenantId,
    reportTitle: input.reportTitle,
    brandName: input.brandName,
    brandColorHex: normalizedColor,
    pdfStandard,
    sections: input.sections,
  });

  const documentDigest = sha256Hex(canonicalHtml);
  const sectionCount = input.sections.length;
  const estimatedPages = Math.max(1, Math.ceil(sectionCount / 2));
  const totalMetricCount = input.sections.reduce(
    (acc, section) => acc + (section.metricCount ?? 0),
    0,
  );

  const auditPayload = JSON.stringify({
    tenantId: input.tenantId,
    brandColorHex: normalizedColor,
    pdfStandard,
    renderFormat,
    degradedFallback,
    documentDigest,
    estimatedPages,
    sectionCount,
    totalMetricCount,
  });

  const auditChecksum = sha256Hex(auditPayload);
  const exportSignature = hmacSha256Hex(auditChecksum, signingSecret);

  return {
    tenantId: input.tenantId,
    reportTitle: input.reportTitle,
    brandName: input.brandName,
    brandColorHex: normalizedColor,
    pdfStandard,
    renderFormat,
    degradedFallback,
    canonicalHtml,
    documentDigest,
    estimatedPages,
    sectionCount,
    totalMetricCount,
    auditChecksum,
    exportSignature,
  };
}
