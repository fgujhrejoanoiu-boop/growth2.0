import { createHmac } from "node:crypto";
import {
  AgenticParetoInput,
  computeAgenticParetoFrontier,
} from "../../src/services/growth2/r16F57AgenticParetoFrontierEngine";

describe("r16F57AgenticParetoFrontierEngine", () => {
  const testSigningSecret = "test-ephemeral-signing-secret-r16-f57";

  const baseInput: AgenticParetoInput = {
    tenantId: "tenant-1",
    taskClass: "code_synthesis",
    arms: [
      {
        armId: "cheap-low",
        taskSuccessRate: 0.5,
        costPerTaskUsd: 0.1,
        avgToolCalls: 2.0,
      },
      {
        armId: "balanced-optimal",
        taskSuccessRate: 0.85,
        costPerTaskUsd: 0.2,
        avgToolCalls: 3.5,
      },
      {
        armId: "dominated-worse-and-pricier",
        taskSuccessRate: 0.8,
        costPerTaskUsd: 0.3,
        avgToolCalls: 4.0,
      },
      {
        armId: "dominated-equal-success-pricier",
        taskSuccessRate: 0.85,
        costPerTaskUsd: 0.4,
        avgToolCalls: 5.0,
      },
      {
        armId: "expensive-high",
        taskSuccessRate: 0.95,
        costPerTaskUsd: 0.8,
        avgToolCalls: 6.2,
      },
    ],
  };

  it("accurately separates Pareto-optimal vs dominated arms and selects best efficiency arm", () => {
    const result = computeAgenticParetoFrontier(baseInput, testSigningSecret);

    expect(result.taskClass).toBe("code_synthesis");
    expect(result.paretoOptimalArmIds).toEqual([
      "cheap-low",
      "balanced-optimal",
      "expensive-high",
    ]);
    expect(result.dominatedArmIds).toEqual([
      "dominated-worse-and-pricier",
      "dominated-equal-success-pricier",
    ]);
    // Efficiency scores:
    // cheap-low: 0.5 / 0.1 = 5.0
    // balanced-optimal: 0.85 / 0.2 = 4.25
    // expensive-high: 0.95 / 0.8 = 1.1875
    expect(result.recommendedArmId).toBe("cheap-low");
    expect(result.frontierMode).toBe("pareto_cost_success_frontier");
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.frontierSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("throws when taskSuccessRate is outside [0, 1]", () => {
    const invalidHigh: AgenticParetoInput = {
      ...baseInput,
      arms: [
        {
          armId: "invalid-high",
          taskSuccessRate: 1.05,
          costPerTaskUsd: 0.2,
          avgToolCalls: 2,
        },
      ],
    };

    expect(() =>
      computeAgenticParetoFrontier(invalidHigh, testSigningSecret),
    ).toThrow("Invalid agentic Pareto inputs");

    const invalidLow: AgenticParetoInput = {
      ...baseInput,
      arms: [
        {
          armId: "invalid-low",
          taskSuccessRate: -0.1,
          costPerTaskUsd: 0.2,
          avgToolCalls: 2,
        },
      ],
    };

    expect(() =>
      computeAgenticParetoFrontier(invalidLow, testSigningSecret),
    ).toThrow("Invalid agentic Pareto inputs");
  });

  it("throws when arms is empty or costPerTaskUsd is negative", () => {
    const emptyArms: AgenticParetoInput = {
      tenantId: "tenant-1",
      taskClass: "code_synthesis",
      arms: [],
    };

    expect(() =>
      computeAgenticParetoFrontier(emptyArms, testSigningSecret),
    ).toThrow("Invalid agentic Pareto inputs");

    const negativeCost: AgenticParetoInput = {
      ...baseInput,
      arms: [
        {
          armId: "neg-cost",
          taskSuccessRate: 0.5,
          costPerTaskUsd: -0.01,
          avgToolCalls: 1,
        },
      ],
    };

    expect(() =>
      computeAgenticParetoFrontier(negativeCost, testSigningSecret),
    ).toThrow("Invalid agentic Pareto inputs");
  });

  it("selects lowest-cost arm in degraded mode", () => {
    const input: AgenticParetoInput = {
      tenantId: "tenant-1",
      taskClass: "triage",
      arms: [
        {
          armId: "high-efficiency",
          taskSuccessRate: 0.9,
          costPerTaskUsd: 0.1,
          avgToolCalls: 2,
        },
        {
          armId: "lowest-cost",
          taskSuccessRate: 0.2,
          costPerTaskUsd: 0.05,
          avgToolCalls: 1,
        },
      ],
    };

    const result = computeAgenticParetoFrontier(input, testSigningSecret, true);

    expect(result.recommendedArmId).toBe("lowest-cost");
    expect(result.frontierMode).toBe("lowest_cost_fallback");
    expect(result.degradedFallback).toBe(true);
  });

  it("produces a valid HMAC-SHA256 signature verifiable with the signing secret", () => {
    const result = computeAgenticParetoFrontier(baseInput, testSigningSecret);

    const expectedSignature = createHmac("sha256", testSigningSecret)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.frontierSignature).toBe(expectedSignature);

    const differentSecretSignature = createHmac("sha256", "other-secret")
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.frontierSignature).not.toBe(differentSecretSignature);
  });
});
