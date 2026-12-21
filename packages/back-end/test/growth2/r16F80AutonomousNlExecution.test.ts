import {
  AutonomousNlExecutionInput,
  evaluateAutonomousNlExecution,
} from "back-end/src/services/growth2/r16F80AutonomousNlExecutionEngine";
import { Growth2DomainError } from "back-end/src/services/growth2ProdRuntime";

const baseInput: AutonomousNlExecutionInput = {
  tenantId: "org_tenant_01",
  planTitle: "Launch checkout button test",
  naturalLanguagePrompt:
    "Create and roll out an A/B test on the primary checkout button color.",
  mcpTool: "design_experiment_spec",
  allocatesLiveTraffic: true,
  killSwitchTriggered: false,
};

describe("r16F80AutonomousNlExecutionEngine", () => {
  it("blocks traffic-allocating launch without HITL approval", () => {
    const result = evaluateAutonomousNlExecution(baseInput);

    expect(result.executionState).toBe("AWAITING_HITL_APPROVAL");
    expect(result.effectiveTrafficPct).toBe(0);
    expect(result.requiresHitlApproval).toBe(true);
    expect(result.hitlApproved).toBe(false);
    expect(result.haltReason).toBe(
      "HITL approval required before allocating live traffic",
    );
    expect(result.guardrails).toEqual({
      readOnlyWarehouse: true,
      srmAutoHalt: true,
      guardrailRegressionHalt: true,
    });
    expect(result.auditLogHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("executes traffic-allocating launch when HITL approved", () => {
    const result = evaluateAutonomousNlExecution({
      ...baseInput,
      hitlApprovedBy: "alice@example.com",
    });

    expect(result.executionState).toBe("EXECUTED");
    expect(result.effectiveTrafficPct).toBe(100);
    expect(result.hitlApproved).toBe(true);
    expect(result.requiresHitlApproval).toBe(true);
    expect(result.haltReason).toBeNull();
    expect(result.auditLogHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("blocks mutating SQL with DROP TABLE and DELETE FROM", () => {
    const dropResult = evaluateAutonomousNlExecution({
      ...baseInput,
      mcpTool: "compile_warehouse_sql_metric",
      generatedSql: "DROP TABLE analytics.events;",
      hitlApprovedBy: "alice@example.com",
    });

    expect(dropResult.executionState).toBe("BLOCKED_SQL_WRITE");
    expect(dropResult.effectiveTrafficPct).toBe(0);
    expect(dropResult.haltReason).toBe(
      "read_only_warehouse guardrail blocked mutating SQL",
    );

    const deleteResult = evaluateAutonomousNlExecution({
      ...baseInput,
      mcpTool: "compile_warehouse_sql_metric",
      generatedSql:
        "DELETE FROM analytics.events WHERE event_date < '2026-01-01';",
      hitlApprovedBy: "alice@example.com",
    });

    expect(deleteResult.executionState).toBe("BLOCKED_SQL_WRITE");
    expect(deleteResult.effectiveTrafficPct).toBe(0);
  });

  it("halts when SRM p-value is below 0.001", () => {
    const result = evaluateAutonomousNlExecution({
      ...baseInput,
      mcpTool: "evaluate_cuped_results",
      hitlApprovedBy: "alice@example.com",
      srmPValue: 0.0004,
    });

    expect(result.executionState).toBe("HALTED_SRM");
    expect(result.effectiveTrafficPct).toBe(0);
    expect(result.haltReason).toBe("srm_auto_halt triggered (p < 0.001)");
  });

  it("halts on guardrail regression breach", () => {
    const defaultThresholdResult = evaluateAutonomousNlExecution({
      ...baseInput,
      mcpTool: "configure_bandit_policy",
      hitlApprovedBy: "alice@example.com",
      guardrailRegressionPct: 5.5,
    });

    expect(defaultThresholdResult.executionState).toBe("HALTED_GUARDRAIL");
    expect(defaultThresholdResult.effectiveTrafficPct).toBe(0);
    expect(defaultThresholdResult.haltReason).toBe(
      "guardrail_regression_halt triggered",
    );

    const customThresholdResult = evaluateAutonomousNlExecution({
      ...baseInput,
      hitlApprovedBy: "alice@example.com",
      guardrailRegressionPct: 2.5,
      maxGuardrailRegressionPct: 2,
    });

    expect(customThresholdResult.executionState).toBe("HALTED_GUARDRAIL");
    expect(customThresholdResult.effectiveTrafficPct).toBe(0);
  });

  it("rolls back via 1-click kill-switch even when HITL approved", () => {
    const result = evaluateAutonomousNlExecution({
      ...baseInput,
      hitlApprovedBy: "alice@example.com",
      killSwitchTriggered: true,
    });

    expect(result.executionState).toBe("ROLLED_BACK_KILL_SWITCH");
    expect(result.effectiveTrafficPct).toBe(0);
    expect(result.hitlApproved).toBe(true);
    expect(result.haltReason).toBe("1-click kill-switch rollback activated");
  });

  it("throws Growth2DomainError(400) for empty planTitle or naturalLanguagePrompt", () => {
    expect(() =>
      evaluateAutonomousNlExecution({
        ...baseInput,
        planTitle: "   ",
      }),
    ).toThrow(Growth2DomainError);

    expect(() =>
      evaluateAutonomousNlExecution({
        ...baseInput,
        naturalLanguagePrompt: "",
      }),
    ).toThrow(Growth2DomainError);
  });
});
