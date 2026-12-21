import { createHmac } from "node:crypto";
import {
  AiModelCandidate,
  AiRouterDlpInput,
  routeAiPromptWithDlp,
} from "../../src/services/growth2/r16F10AiRouterDlpEngine";

const TEST_SIGNING_SECRET = "unit-test-hmac-secret-key-r16-f10";

const BASE_CANDIDATES: ReadonlyArray<AiModelCandidate> = [
  {
    provider: "openai",
    model: "gpt-4o-mini",
    costPer1kTokens: 0.002,
    p99LatencyMs: 320,
    qualityScore: 0.82,
    healthy: true,
  },
  {
    provider: "anthropic",
    model: "claude-3-5-sonnet",
    costPer1kTokens: 0.015,
    p99LatencyMs: 650,
    qualityScore: 0.96,
    healthy: true,
  },
  {
    provider: "google",
    model: "gemini-1.5-pro",
    costPer1kTokens: 0.008,
    p99LatencyMs: 420,
    qualityScore: 0.94,
    healthy: true,
  },
  {
    // Strictly dominated by google/gemini-1.5-pro (higher cost, higher latency, lower quality)
    provider: "legacy-vendor",
    model: "legacy-large",
    costPer1kTokens: 0.012,
    p99LatencyMs: 700,
    qualityScore: 0.75,
    healthy: true,
  },
];

describe("r16F10AiRouterDlpEngine", () => {
  it("computes the exact Pareto frontier and selects the optimal utility candidate", () => {
    const input: AiRouterDlpInput = {
      tenantId: "tenant-alpha",
      routeKey: "summary.default",
      prompt: "Summarize the quarterly release metrics.",
      dlpMode: "redact",
      maxCostPer1kTokens: 0.02,
      maxLatencyMs: 1000,
      candidates: BASE_CANDIDATES,
    };

    const result = routeAiPromptWithDlp(input, TEST_SIGNING_SECRET);

    expect(result.blockedByDlp).toBe(false);
    expect(result.degradedFallback).toBe(false);
    expect(result.dlpFindings).toEqual([]);
    expect(result.sanitizedPrompt).toBe(input.prompt);

    const frontierModels = result.paretoFrontier.map(
      (c) => `${c.provider}/${c.model}`,
    );
    expect(frontierModels).toContain("openai/gpt-4o-mini");
    expect(frontierModels).toContain("google/gemini-1.5-pro");
    expect(frontierModels).toContain("anthropic/claude-3-5-sonnet");
    expect(frontierModels).not.toContain("legacy-vendor/legacy-large");
    expect(result.paretoFrontier).toHaveLength(3);

    // Weighted utility: 0.5 * quality - 0.25 * normCost - 0.25 * normLatency
    // openai/gpt-4o-mini:    0.5*0.82 - 0.25*0 - 0.25*0         = 0.410
    // google/gemini-1.5-pro: 0.5*0.94 - 0.25*(6/13) - 0.25*(100/330) ≈ 0.279
    // anthropic/claude:      0.5*0.96 - 0.25*1 - 0.25*1         = -0.020
    expect(result.selectedProvider).toBe("openai");
    expect(result.selectedModel).toBe("gpt-4o-mini");
  });

  it("redacts emails, US SSNs, payment cards, and API/secret tokens in redact mode", () => {
    const prompt = [
      "Contact alice@example.com or bob.smith@acme.org.",
      "SSN: 123-45-6789.",
      "Card: 4111-1111-1111-1111.",
      "OpenAI: sk-AbCdEf1234567890XyZ.",
      "AWS: AKIAIOSFODNN7EXAMPLE.",
      "Auth: Bearer eyJhbGciOiJIUzI1NiJ9.abcdef123456.",
    ].join(" ");

    const input: AiRouterDlpInput = {
      tenantId: "tenant-beta",
      routeKey: "support.reply",
      prompt,
      dlpMode: "redact",
      maxCostPer1kTokens: 0.02,
      maxLatencyMs: 1000,
      candidates: BASE_CANDIDATES,
    };

    const result = routeAiPromptWithDlp(input, TEST_SIGNING_SECRET);

    expect(result.blockedByDlp).toBe(false);
    expect(result.sanitizedPrompt).not.toContain("alice@example.com");
    expect(result.sanitizedPrompt).not.toContain("bob.smith@acme.org");
    expect(result.sanitizedPrompt).not.toContain("123-45-6789");
    expect(result.sanitizedPrompt).not.toContain("4111-1111-1111-1111");
    expect(result.sanitizedPrompt).not.toContain("sk-AbCdEf1234567890XyZ");
    expect(result.sanitizedPrompt).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(result.sanitizedPrompt).not.toContain(
      "Bearer eyJhbGciOiJIUzI1NiJ9.abcdef123456",
    );

    expect(result.sanitizedPrompt).toContain("[REDACTED:EMAIL]");
    expect(result.sanitizedPrompt).toContain("[REDACTED:US_SSN]");
    expect(result.sanitizedPrompt).toContain("[REDACTED:PAYMENT_CARD]");
    expect(result.sanitizedPrompt).toContain("[REDACTED:API_SECRET]");

    expect(result.dlpFindings).toEqual(
      expect.arrayContaining([
        { category: "EMAIL", count: 2 },
        { category: "US_SSN", count: 1 },
        { category: "PAYMENT_CARD", count: 1 },
        { category: "API_SECRET", count: 3 },
      ]),
    );
  });

  it("hard-blocks routing when dlpMode is block and sensitive findings exist", () => {
    const input: AiRouterDlpInput = {
      tenantId: "tenant-gamma",
      routeKey: "billing.extract",
      prompt: "Please store SSN 987-65-4321 and email user@company.com.",
      dlpMode: "block",
      maxCostPer1kTokens: 0.02,
      maxLatencyMs: 1000,
      candidates: BASE_CANDIDATES,
    };

    const result = routeAiPromptWithDlp(input, TEST_SIGNING_SECRET);

    expect(result.blockedByDlp).toBe(true);
    expect(result.selectedProvider).toBeNull();
    expect(result.selectedModel).toBeNull();
    expect(result.paretoFrontier).toEqual([]);
    expect(result.degradedFallback).toBe(false);
    expect(result.sanitizedPrompt).toContain("[REDACTED:US_SSN]");
    expect(result.sanitizedPrompt).toContain("[REDACTED:EMAIL]");
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.routingSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("filters unhealthy and over-budget candidates and throws when none are eligible", () => {
    const candidates: ReadonlyArray<AiModelCandidate> = [
      {
        provider: "down-provider",
        model: "down-model",
        costPer1kTokens: 0.001,
        p99LatencyMs: 100,
        qualityScore: 0.99,
        healthy: false,
      },
      {
        provider: "expensive-provider",
        model: "expensive-model",
        costPer1kTokens: 0.05,
        p99LatencyMs: 200,
        qualityScore: 0.98,
        healthy: true,
      },
      {
        provider: "slow-provider",
        model: "slow-model",
        costPer1kTokens: 0.002,
        p99LatencyMs: 5000,
        qualityScore: 0.95,
        healthy: true,
      },
    ];

    const input: AiRouterDlpInput = {
      tenantId: "tenant-delta",
      routeKey: "chat.fast",
      prompt: "Hello world",
      dlpMode: "audit",
      maxCostPer1kTokens: 0.01,
      maxLatencyMs: 500,
      candidates,
    };

    expect(() => routeAiPromptWithDlp(input, TEST_SIGNING_SECRET)).toThrow(
      /No eligible healthy AI candidates/,
    );
  });

  it("selects the lowest-cost healthy candidate when degraded mode is enabled", () => {
    const candidates: ReadonlyArray<AiModelCandidate> = [
      {
        provider: "premium",
        model: "ultra",
        costPer1kTokens: 0.01,
        p99LatencyMs: 200,
        qualityScore: 0.99,
        healthy: true,
      },
      {
        provider: "budget",
        model: "eco",
        costPer1kTokens: 0.001,
        p99LatencyMs: 900,
        qualityScore: 0.6,
        healthy: true,
      },
      {
        provider: "unhealthy-cheap",
        model: "broken",
        costPer1kTokens: 0.0001,
        p99LatencyMs: 100,
        qualityScore: 0.9,
        healthy: false,
      },
    ];

    const input: AiRouterDlpInput = {
      tenantId: "tenant-epsilon",
      routeKey: "batch.classify",
      prompt: "Classify support ticket",
      dlpMode: "audit",
      maxCostPer1kTokens: 0.02,
      maxLatencyMs: 1000,
      candidates,
    };

    const result = routeAiPromptWithDlp(input, TEST_SIGNING_SECRET, true);

    expect(result.degradedFallback).toBe(true);
    expect(result.selectedProvider).toBe("budget");
    expect(result.selectedModel).toBe("eco");
  });

  it("produces a verifiable HMAC-SHA256 routing signature over the SHA-256 audit checksum", () => {
    const input: AiRouterDlpInput = {
      tenantId: "tenant-zeta",
      routeKey: "rag.answer",
      prompt: "Explain the retention policy.",
      dlpMode: "redact",
      maxCostPer1kTokens: 0.02,
      maxLatencyMs: 1000,
      candidates: BASE_CANDIDATES,
    };

    const result = routeAiPromptWithDlp(input, TEST_SIGNING_SECRET);
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.routingSignature).toBe(expectedSignature);

    const differentSecretResult = routeAiPromptWithDlp(
      input,
      "another-secret-key-for-verification",
    );
    expect(differentSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(differentSecretResult.routingSignature).not.toBe(
      result.routingSignature,
    );
  });

  it("throws when signingSecret is empty", () => {
    const input: AiRouterDlpInput = {
      tenantId: "tenant-eta",
      routeKey: "test.empty-secret",
      prompt: "Check secret validation",
      dlpMode: "audit",
      maxCostPer1kTokens: 0.02,
      maxLatencyMs: 1000,
      candidates: BASE_CANDIDATES,
    };

    expect(() => routeAiPromptWithDlp(input, "   ")).toThrow(
      /non-empty signingSecret/,
    );
  });
});
