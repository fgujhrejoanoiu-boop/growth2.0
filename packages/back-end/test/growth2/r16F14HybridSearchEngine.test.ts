import { createHmac } from "node:crypto";
import {
  executeHybridLexicalVectorSearch,
  type HybridSearchInput,
} from "../../src/services/growth2/r16F14HybridSearchEngine";

const TEST_SIGNING_SECRET = "test-signing-secret-r16-f14-unit";

describe("r16F14HybridSearchEngine", () => {
  it("ranks documents using Reciprocal Rank Fusion combining lexical and vector similarity", () => {
    const input: HybridSearchInput = {
      tenantId: "tenant-alpha",
      indexKey: "experiments-v1",
      queryText: "checkout conversion uplift",
      queryVector: [1, 0, 0],
      topK: 3,
      rrfK: 60,
      documents: [
        {
          id: "doc-hybrid",
          tenantId: "tenant-alpha",
          text: "checkout conversion uplift experiment variant B",
          vector: [0.95, 0.05, 0],
        },
        {
          id: "doc-lexical-only",
          tenantId: "tenant-alpha",
          text: "checkout conversion uplift checkout conversion",
          vector: [0, 1, 0],
        },
        {
          id: "doc-vector-only",
          tenantId: "tenant-alpha",
          text: "pricing tier onboarding funnel redesign",
          vector: [0.99, 0.01, 0],
        },
        {
          id: "doc-mid-vector",
          tenantId: "tenant-alpha",
          text: "billing invoice settings",
          vector: [0.5, 0.5, 0],
        },
      ],
    };

    const result = executeHybridLexicalVectorSearch(input, TEST_SIGNING_SECRET);

    expect(result.degradedFallback).toBe(false);
    expect(result.crossTenantDocsFiltered).toBe(0);
    expect(result.hits).toHaveLength(3);
    expect(result.hits[0].id).toBe("doc-hybrid");
    expect(result.hits[0].rank).toBe(1);
    expect(result.hits[0].lexicalScore).toBeGreaterThan(0);
    expect(result.hits[0].vectorScore).toBeGreaterThan(0.9);
    // doc-hybrid ranks #2 lexically and #2 vectorially -> 1/62 + 1/62
    expect(result.hits[0].rrfScore).toBeCloseTo(2 / 62, 10);
    expect(result.hits[1].rank).toBe(2);
    expect(result.hits[2].rank).toBe(3);
  });

  it("strictly filters out cross-tenant documents and counts crossTenantDocsFiltered", () => {
    const input: HybridSearchInput = {
      tenantId: "tenant-alpha",
      indexKey: "experiments-v1",
      queryText: "feature flag rollout",
      queryVector: [1, 0],
      documents: [
        {
          id: "alpha-1",
          tenantId: "tenant-alpha",
          text: "feature flag rollout guide",
          vector: [1, 0],
        },
        {
          id: "beta-1",
          tenantId: "tenant-beta",
          text: "feature flag rollout secret metrics",
          vector: [1, 0, 0], // mismatched dim on another tenant must not leak or throw
        },
        {
          id: "gamma-1",
          tenantId: "tenant-gamma",
          text: "feature flag rollout confidential",
          vector: [1, 0],
        },
      ],
    };

    const result = executeHybridLexicalVectorSearch(input, TEST_SIGNING_SECRET);

    expect(result.crossTenantDocsFiltered).toBe(2);
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0].id).toBe("alpha-1");
  });

  it("throws an error containing 'dimension' when a same-tenant document vector length mismatches queryVector", () => {
    const input: HybridSearchInput = {
      tenantId: "tenant-alpha",
      indexKey: "experiments-v1",
      queryText: "metrics query",
      queryVector: [1, 0, 0],
      documents: [
        {
          id: "doc-bad-dim",
          tenantId: "tenant-alpha",
          text: "metrics query doc",
          vector: [1, 0],
        },
      ],
    };

    expect(() =>
      executeHybridLexicalVectorSearch(input, TEST_SIGNING_SECRET),
    ).toThrow(/dimension/i);
  });

  it("falls back to lexical-only ranking in degraded mode and sets vectorScore to 0", () => {
    const input: HybridSearchInput = {
      tenantId: "tenant-alpha",
      indexKey: "experiments-v1",
      queryText: "retention cohort analysis",
      queryVector: [1, 0, 0],
      documents: [
        {
          id: "doc-vector-match",
          tenantId: "tenant-alpha",
          text: "unrelated billing invoice note",
          vector: [1, 0, 0],
        },
        {
          id: "doc-lexical-match",
          tenantId: "tenant-alpha",
          text: "retention cohort analysis dashboard",
          vector: [0, 1], // mismatched vector dimension ignored in degraded mode
        },
      ],
    };

    const result = executeHybridLexicalVectorSearch(
      input,
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.degradedFallback).toBe(true);
    expect(result.hits).toHaveLength(2);
    expect(result.hits[0].id).toBe("doc-lexical-match");
    expect(result.hits[0].vectorScore).toBe(0);
    expect(result.hits[1].id).toBe("doc-vector-match");
    expect(result.hits[1].vectorScore).toBe(0);
    expect(result.hits[0].lexicalScore).toBeGreaterThan(
      result.hits[1].lexicalScore,
    );
  });

  it("produces a valid SHA-256 auditChecksum and verifiable HMAC-SHA256 searchSignature", () => {
    const input: HybridSearchInput = {
      tenantId: "tenant-alpha",
      indexKey: "experiments-v1",
      queryText: "bayesian statistics",
      queryVector: [0.6, 0.8],
      documents: [
        {
          id: "doc-1",
          tenantId: "tenant-alpha",
          text: "bayesian statistics engine",
          vector: [0.6, 0.8],
        },
      ],
    };

    const result = executeHybridLexicalVectorSearch(input, TEST_SIGNING_SECRET);
    const resultDifferentSecret = executeHybridLexicalVectorSearch(
      input,
      "different-signing-secret",
    );

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.searchSignature).toMatch(/^[a-f0-9]{64}$/);

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.searchSignature).toBe(expectedSignature);
    expect(resultDifferentSecret.auditChecksum).toBe(result.auditChecksum);
    expect(resultDifferentSecret.searchSignature).not.toBe(
      result.searchSignature,
    );
  });
});
