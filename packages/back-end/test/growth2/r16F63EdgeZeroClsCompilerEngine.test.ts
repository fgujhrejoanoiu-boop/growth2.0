import { createHmac } from "node:crypto";
import {
  compileEdgeZeroClsOverrides,
  type EdgeZeroClsInput,
} from "../../src/services/growth2/r16F63EdgeZeroClsCompilerEngine";

describe("r16F63EdgeZeroClsCompilerEngine", () => {
  const testSecret = "test-edge-compiler-signing-key";

  const baseInput: EdgeZeroClsInput = {
    tenantId: "tenant-acme",
    experimentKey: "hero-headline-v2",
    variationKey: "variant-b",
    overrides: [
      {
        selector: "h1.hero-title",
        textContent: "Ship faster with zero layout shift",
        cssRule: "color: #111827;",
      },
      {
        selector: "button.cta-primary",
        textContent: "Start free trial",
      },
    ],
  };

  it("compiles valid overrides with clsScore === 0 and < 5ms rewrite", () => {
    const result = compileEdgeZeroClsOverrides(baseInput, testSecret);

    expect(result.experimentKey).toBe("hero-headline-v2");
    expect(result.variationKey).toBe("variant-b");
    expect(result.compiledOpsCount).toBe(2);
    expect(result.clsScore).toBe(0);
    expect(result.estimatedRewriteMs).toBe(0.7);
    expect(result.estimatedRewriteMs).toBeLessThan(5);
    expect(result.rewriteSlaMet).toBe(true);
    expect(result.ssrHydrationEmbed).toBe(
      JSON.stringify({
        experimentKey: "hero-headline-v2",
        variationKey: "variant-b",
        count: 2,
      }),
    );
    expect(result.compilerMode).toBe("edge_htmlrewriter_zero_cls");
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.compilerSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("caps estimatedRewriteMs at 4.8ms for large override batches", () => {
    const largeInput: EdgeZeroClsInput = {
      ...baseInput,
      overrides: Array.from({ length: 100 }, (_, idx) => ({
        selector: `.item-${idx}`,
        textContent: `Value ${idx}`,
      })),
    };

    const result = compileEdgeZeroClsOverrides(largeInput, testSecret);
    expect(result.compiledOpsCount).toBe(100);
    expect(result.estimatedRewriteMs).toBe(4.8);
    expect(result.estimatedRewriteMs).toBeLessThan(5);
    expect(result.rewriteSlaMet).toBe(true);
  });

  it("rejects empty experimentKey, variationKey, or overrides", () => {
    expect(() =>
      compileEdgeZeroClsOverrides(
        { ...baseInput, experimentKey: "  " },
        testSecret,
      ),
    ).toThrow("Invalid or unsafe visual override");

    expect(() =>
      compileEdgeZeroClsOverrides(
        { ...baseInput, variationKey: "" },
        testSecret,
      ),
    ).toThrow("Invalid or unsafe visual override");

    expect(() =>
      compileEdgeZeroClsOverrides({ ...baseInput, overrides: [] }, testSecret),
    ).toThrow("Invalid or unsafe visual override");
  });

  it("rejects <script injection in selector or cssRule (case-insensitive)", () => {
    expect(() =>
      compileEdgeZeroClsOverrides(
        {
          ...baseInput,
          overrides: [{ selector: "div<SCRIPT>alert(1)</script>" }],
        },
        testSecret,
      ),
    ).toThrow("Invalid or unsafe visual override");

    expect(() =>
      compileEdgeZeroClsOverrides(
        {
          ...baseInput,
          overrides: [
            {
              selector: ".banner",
              cssRule: "background: url(x); <script src='bad.js'>",
            },
          ],
        },
        testSecret,
      ),
    ).toThrow("Invalid or unsafe visual override");
  });

  it("uses passthrough_ssr_fallback in degraded mode", () => {
    const result = compileEdgeZeroClsOverrides(baseInput, testSecret, true);

    expect(result.compiledOpsCount).toBe(0);
    expect(result.clsScore).toBe(0);
    expect(result.estimatedRewriteMs).toBe(0.2);
    expect(result.rewriteSlaMet).toBe(true);
    expect(result.ssrHydrationEmbed).toBe("");
    expect(result.compilerMode).toBe("passthrough_ssr_fallback");
    expect(result.degradedFallback).toBe(true);
  });

  it("produces a verifiable HMAC-SHA256 compilerSignature", () => {
    const result = compileEdgeZeroClsOverrides(baseInput, testSecret);
    const expectedSignature = createHmac("sha256", testSecret)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.compilerSignature).toBe(expectedSignature);

    const otherResult = compileEdgeZeroClsOverrides(
      baseInput,
      "different-signing-secret",
    );
    expect(otherResult.compilerSignature).not.toBe(result.compilerSignature);
    expect(otherResult.auditChecksum).toBe(result.auditChecksum);
  });
});
