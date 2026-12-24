import { createHmac } from "node:crypto";
import {
  evaluateGuardrailAutoRollback,
  GuardrailRollbackInput,
} from "../../src/services/growth2/r16F07GuardrailRollbackEngine";

const TEST_SIGNING_SECRET = "unit-test-hmac-secret-key-r16f07";

function buildBaseInput(
  overrides: Partial<GuardrailRollbackInput> = {},
): GuardrailRollbackInput {
  return {
    tenantId: "tenant-acme",
    experimentKey: "checkout-v2",
    targetService: "checkout-api",
    guardrails: [
      {
        metricKey: "conversion_rate",
        baselineMean: 100,
        treatmentMean: 99.5,
        stdError: 1,
        maxRegressionPct: 2,
        direction: "lower_is_worse",
      },
    ],
    ...overrides,
  };
}

describe("r16F07GuardrailRollbackEngine", () => {
  it("returns continue when all guardrails are within bounds", () => {
    const input = buildBaseInput();
    const result = evaluateGuardrailAutoRollback(input, TEST_SIGNING_SECRET);

    expect(result.action).toBe("continue");
    expect(result.breachedMetrics).toEqual([]);
    expect(result.circuitOpen).toBe(false);
    expect(result.degradedFallback).toBe(false);
    expect(result.evaluations).toHaveLength(1);
    expect(result.evaluations[0].breached).toBe(false);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.decisionSignature).toMatch(/^[0-9a-f]{64}$/);
  });

  it("triggers automatic rollback for lower_is_worse when regression exceeds threshold and |zScore| >= 1.96", () => {
    const input = buildBaseInput({
      guardrails: [
        {
          metricKey: "conversion_rate",
          baselineMean: 100,
          treatmentMean: 95,
          stdError: 2,
          maxRegressionPct: 2,
          direction: "lower_is_worse",
        },
      ],
    });

    const result = evaluateGuardrailAutoRollback(input, TEST_SIGNING_SECRET);

    expect(result.action).toBe("rollback");
    expect(result.breachedMetrics).toEqual(["conversion_rate"]);
    expect(result.evaluations[0].regressionPct).toBeCloseTo(5, 6);
    expect(result.evaluations[0].zScore).toBeCloseTo(-2.5, 6);
    expect(result.evaluations[0].breached).toBe(true);
  });

  it("triggers automatic rollback for higher_is_worse when regression exceeds threshold and |zScore| >= 1.96", () => {
    const input = buildBaseInput({
      guardrails: [
        {
          metricKey: "error_rate",
          baselineMean: 10,
          treatmentMean: 12,
          stdError: 0.5,
          maxRegressionPct: 10,
          direction: "higher_is_worse",
        },
      ],
    });

    const result = evaluateGuardrailAutoRollback(input, TEST_SIGNING_SECRET);

    expect(result.action).toBe("rollback");
    expect(result.breachedMetrics).toEqual(["error_rate"]);
    expect(result.evaluations[0].regressionPct).toBeCloseTo(20, 6);
    expect(result.evaluations[0].zScore).toBeCloseTo(4, 6);
    expect(result.evaluations[0].breached).toBe(true);
  });

  it("does not trigger rollback when regression exceeds threshold but |zScore| < 1.96", () => {
    const input = buildBaseInput({
      guardrails: [
        {
          metricKey: "conversion_rate",
          baselineMean: 100,
          treatmentMean: 95,
          stdError: 5,
          maxRegressionPct: 2,
          direction: "lower_is_worse",
        },
      ],
    });

    const result = evaluateGuardrailAutoRollback(input, TEST_SIGNING_SECRET);

    expect(result.action).toBe("continue");
    expect(result.breachedMetrics).toEqual([]);
    expect(result.evaluations[0].zScore).toBeCloseTo(-1, 6);
    expect(result.evaluations[0].breached).toBe(false);
  });

  it("opens the circuit breaker and holds when recentTargetFailures >= 5 without breaches", () => {
    const input = buildBaseInput({
      recentTargetFailures: 5,
    });

    const result = evaluateGuardrailAutoRollback(input, TEST_SIGNING_SECRET);

    expect(result.circuitOpen).toBe(true);
    expect(result.action).toBe("hold");
    expect(result.degradedFallback).toBe(false);
  });

  it("computes deterministic exponential backoff with SHA-256 jitter capped at 30000ms base", () => {
    const attempt2First = evaluateGuardrailAutoRollback(
      buildBaseInput({ retryAttempt: 2, baseBackoffMs: 250 }),
      TEST_SIGNING_SECRET,
    );
    const attempt2Second = evaluateGuardrailAutoRollback(
      buildBaseInput({ retryAttempt: 2, baseBackoffMs: 250 }),
      TEST_SIGNING_SECRET,
    );

    expect(attempt2First.nextRetryDelayMs).toBe(
      attempt2Second.nextRetryDelayMs,
    );
    expect(attempt2First.nextRetryDelayMs).toBeGreaterThanOrEqual(1000);
    expect(attempt2First.nextRetryDelayMs).toBeLessThanOrEqual(1100);

    const capped = evaluateGuardrailAutoRollback(
      buildBaseInput({ retryAttempt: 10, baseBackoffMs: 250 }),
      TEST_SIGNING_SECRET,
    );
    expect(capped.nextRetryDelayMs).toBeGreaterThanOrEqual(30000);
    expect(capped.nextRetryDelayMs).toBeLessThanOrEqual(30100);
  });

  it("triggers fail-safe rollback in degraded mode on negative movement", () => {
    const input = buildBaseInput({
      guardrails: [
        {
          metricKey: "conversion_rate",
          baselineMean: 100,
          treatmentMean: 99.5,
          stdError: 1,
          maxRegressionPct: 5,
          direction: "lower_is_worse",
        },
      ],
    });

    const result = evaluateGuardrailAutoRollback(
      input,
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.action).toBe("rollback");
    expect(result.degradedFallback).toBe(true);
    expect(result.breachedMetrics).toEqual([]);
  });

  it("triggers fail-safe rollback in degraded mode when recentTargetFailures >= 3", () => {
    const input = buildBaseInput({
      guardrails: [
        {
          metricKey: "conversion_rate",
          baselineMean: 100,
          treatmentMean: 101,
          stdError: 1,
          maxRegressionPct: 5,
          direction: "lower_is_worse",
        },
      ],
      recentTargetFailures: 3,
    });

    const result = evaluateGuardrailAutoRollback(
      input,
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.action).toBe("rollback");
    expect(result.degradedFallback).toBe(true);
  });

  it("verifies HMAC-SHA256 decision signature and detects tampering", () => {
    const input = buildBaseInput();
    const result = evaluateGuardrailAutoRollback(input, TEST_SIGNING_SECRET);

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum, "utf8")
      .digest("hex");
    expect(result.decisionSignature).toBe(expectedSignature);

    const wrongSecretSignature = createHmac("sha256", "wrong-secret")
      .update(result.auditChecksum, "utf8")
      .digest("hex");
    expect(result.decisionSignature).not.toBe(wrongSecretSignature);

    const tamperedResult = evaluateGuardrailAutoRollback(
      buildBaseInput({
        guardrails: [
          {
            metricKey: "conversion_rate",
            baselineMean: 100,
            treatmentMean: 99,
            stdError: 1,
            maxRegressionPct: 2,
            direction: "lower_is_worse",
          },
        ],
      }),
      TEST_SIGNING_SECRET,
    );
    expect(tamperedResult.auditChecksum).not.toBe(result.auditChecksum);
    expect(tamperedResult.decisionSignature).not.toBe(result.decisionSignature);
  });

  it("rejects invalid inputs including empty guardrails and zero stdError", () => {
    expect(() =>
      evaluateGuardrailAutoRollback(
        buildBaseInput({ guardrails: [] }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("guardrails must be a non-empty array");

    expect(() =>
      evaluateGuardrailAutoRollback(
        buildBaseInput({
          guardrails: [
            {
              metricKey: "conversion_rate",
              baselineMean: 100,
              treatmentMean: 99,
              stdError: 0,
              maxRegressionPct: 2,
              direction: "lower_is_worse",
            },
          ],
        }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("guardrails[0].stdError must be greater than 0");

    expect(() =>
      evaluateGuardrailAutoRollback(
        buildBaseInput({
          guardrails: [
            {
              metricKey: "conversion_rate",
              baselineMean: Number.NaN,
              treatmentMean: 99,
              stdError: 1,
              maxRegressionPct: 2,
              direction: "lower_is_worse",
            },
          ],
        }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("guardrails[0].baselineMean must be a finite number");

    expect(() =>
      evaluateGuardrailAutoRollback(buildBaseInput(), "   "),
    ).toThrow("signingSecret must be a non-empty string");
  });
});
