import { createHmac } from "node:crypto";
import {
  AutonomousAgentStep,
  AutonomousAgentV2Input,
  executeAutonomousAgentPlan,
} from "../../src/services/growth2/r16F35AutonomousAgentV2Engine";

const TEST_SIGNING_SECRET = "unit-test-ephemeral-signing-key";

function buildDagInput(
  overrides: Partial<AutonomousAgentV2Input> = {},
): AutonomousAgentV2Input {
  const defaultSteps: ReadonlyArray<AutonomousAgentStep> = [
    {
      stepId: "synthesize",
      action: "synthesize_recommendations",
      dependsOn: ["analyze_metrics", "audit_segments"],
      estimatedTokens: 300,
    },
    {
      stepId: "analyze_metrics",
      action: "analyze_experiment_metrics",
      dependsOn: ["ingest"],
      estimatedTokens: 250,
    },
    {
      stepId: "audit_segments",
      action: "audit_user_segments",
      dependsOn: ["ingest"],
      estimatedTokens: 200,
    },
    {
      stepId: "ingest",
      action: "ingest_domain_context",
      dependsOn: [],
      estimatedTokens: 150,
    },
  ];

  return {
    tenantId: "tenant-growth2-alpha",
    goal: "Optimize onboarding experiment conversion rate",
    tokenBudget: 1200,
    steps: defaultSteps,
    ...overrides,
  };
}

describe("r16F35AutonomousAgentV2Engine", () => {
  it("executes steps in valid Kahn DAG topological order", () => {
    const result = executeAutonomousAgentPlan(
      buildDagInput(),
      TEST_SIGNING_SECRET,
    );

    const ids = result.executedSteps.map((step) => step.stepId);
    expect(ids).toHaveLength(4);
    expect(ids.indexOf("ingest")).toBeLessThan(ids.indexOf("analyze_metrics"));
    expect(ids.indexOf("ingest")).toBeLessThan(ids.indexOf("audit_segments"));
    expect(ids.indexOf("analyze_metrics")).toBeLessThan(
      ids.indexOf("synthesize"),
    );
    expect(ids.indexOf("audit_segments")).toBeLessThan(
      ids.indexOf("synthesize"),
    );

    expect(result.executionMode).toBe("bounded_autonomous");
    expect(result.degradedFallback).toBe(false);
    expect(result.totalPlannedTokens).toBe(900);
    expect(result.tokensUsed).toBe(900);
    expect(result.remainingTokenBudget).toBe(300);
  });

  it("throws Cycle detected when dependencies contain a cycle", () => {
    const cyclicSteps: ReadonlyArray<AutonomousAgentStep> = [
      {
        stepId: "step_a",
        action: "action_a",
        dependsOn: ["step_c"],
        estimatedTokens: 100,
      },
      {
        stepId: "step_b",
        action: "action_b",
        dependsOn: ["step_a"],
        estimatedTokens: 100,
      },
      {
        stepId: "step_c",
        action: "action_c",
        dependsOn: ["step_b"],
        estimatedTokens: 100,
      },
    ];

    expect(() =>
      executeAutonomousAgentPlan(
        buildDagInput({ steps: cyclicSteps }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Cycle detected");
  });

  it("throws Invalid dependency when a step references an unknown stepId", () => {
    const stepsWithMissingDep: ReadonlyArray<AutonomousAgentStep> = [
      {
        stepId: "step_a",
        action: "action_a",
        dependsOn: ["missing_step"],
        estimatedTokens: 100,
      },
    ];

    expect(() =>
      executeAutonomousAgentPlan(
        buildDagInput({ steps: stepsWithMissingDep }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid dependency");
  });

  it("throws Invalid step count when steps are empty or exceed 12", () => {
    expect(() =>
      executeAutonomousAgentPlan(
        buildDagInput({ steps: [] }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid step count");

    const thirteenSteps: AutonomousAgentStep[] = Array.from(
      { length: 13 },
      (_, index) => ({
        stepId: `step_${index + 1}`,
        action: `action_${index + 1}`,
        dependsOn: [],
        estimatedTokens: 10,
      }),
    );

    expect(() =>
      executeAutonomousAgentPlan(
        buildDagInput({ steps: thirteenSteps }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid step count");
  });

  it("throws Token budget exceeded when planned tokens surpass tokenBudget", () => {
    expect(() =>
      executeAutonomousAgentPlan(
        buildDagInput({ tokenBudget: 500 }),
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Token budget exceeded");
  });

  it("limits execution to 1 step in human_approval_only mode when degraded", () => {
    const result = executeAutonomousAgentPlan(
      buildDagInput(),
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.executionMode).toBe("human_approval_only");
    expect(result.degradedFallback).toBe(true);
    expect(result.orderedSteps).toHaveLength(4);
    expect(result.executedSteps).toHaveLength(1);
    expect(result.executedSteps[0].stepId).toBe("ingest");
    expect(result.tokensUsed).toBe(150);
    expect(result.remainingTokenBudget).toBe(1050);
  });

  it("meets spin-up SLA under 1500ms", () => {
    const result = executeAutonomousAgentPlan(
      buildDagInput(),
      TEST_SIGNING_SECRET,
    );

    expect(result.estimatedSpinupMs).toBe(680);
    expect(result.estimatedSpinupMs).toBeLessThan(1500);
    expect(result.spinupSlaMet).toBe(true);
  });

  it("produces a valid SHA-256 auditChecksum and verifiable HMAC-SHA256 signature", () => {
    const result = executeAutonomousAgentPlan(
      buildDagInput(),
      TEST_SIGNING_SECRET,
    );

    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.agentSignature).toMatch(/^[0-9a-f]{64}$/);

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum)
      .digest("hex");
    expect(result.agentSignature).toBe(expectedSignature);

    const alternateResult = executeAutonomousAgentPlan(
      buildDagInput(),
      "different-ephemeral-signing-key",
    );
    expect(alternateResult.auditChecksum).toBe(result.auditChecksum);
    expect(alternateResult.agentSignature).not.toBe(result.agentSignature);
  });
});
