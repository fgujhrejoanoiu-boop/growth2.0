import { createHash } from "node:crypto";
import { Growth2DomainError } from "back-end/src/services/growth2ProdRuntime";

export type AutonomousMcpToolName =
  | "design_experiment_spec"
  | "compile_warehouse_sql_metric"
  | "configure_bandit_policy"
  | "generate_visual_dom_variant"
  | "evaluate_cuped_results";

export interface AutonomousNlExecutionInput {
  readonly tenantId: string;
  readonly planTitle: string;
  readonly naturalLanguagePrompt: string;
  readonly mcpTool: AutonomousMcpToolName;
  readonly generatedSql?: string;
  readonly allocatesLiveTraffic: boolean;
  readonly hitlApprovedBy?: string;
  readonly killSwitchTriggered: boolean;
  readonly srmPValue?: number;
  readonly guardrailRegressionPct?: number;
  readonly maxGuardrailRegressionPct?: number;
}

export interface DurableGuardrailsSnapshot {
  readonly readOnlyWarehouse: true;
  readonly srmAutoHalt: true;
  readonly guardrailRegressionHalt: true;
}

export interface AutonomousNlExecutionResult {
  readonly planTitle: string;
  readonly mcpTool: AutonomousMcpToolName;
  readonly guardrails: DurableGuardrailsSnapshot;
  readonly requiresHitlApproval: boolean;
  readonly hitlApproved: boolean;
  readonly effectiveTrafficPct: number;
  readonly executionState:
    | "EXECUTED"
    | "AWAITING_HITL_APPROVAL"
    | "HALTED_SRM"
    | "HALTED_GUARDRAIL"
    | "ROLLED_BACK_KILL_SWITCH"
    | "BLOCKED_SQL_WRITE";
  readonly haltReason: string | null;
  readonly auditLogHash: string;
}

const MUTATING_SQL_PATTERN =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|MERGE|GRANT|REVOKE)\b/i;

export function evaluateAutonomousNlExecution(
  input: AutonomousNlExecutionInput,
): AutonomousNlExecutionResult {
  if (input.planTitle.trim().length === 0) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "planTitle must be a non-empty string",
    );
  }
  if (input.naturalLanguagePrompt.trim().length === 0) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "naturalLanguagePrompt must be a non-empty string",
    );
  }

  const guardrails: DurableGuardrailsSnapshot = {
    readOnlyWarehouse: true,
    srmAutoHalt: true,
    guardrailRegressionHalt: true,
  };

  const hitlApproved = Boolean(
    input.hitlApprovedBy && input.hitlApprovedBy.trim().length > 0,
  );
  const requiresHitlApproval = input.allocatesLiveTraffic;

  let executionState: AutonomousNlExecutionResult["executionState"];
  let effectiveTrafficPct: number;
  let haltReason: string | null;

  if (input.killSwitchTriggered) {
    executionState = "ROLLED_BACK_KILL_SWITCH";
    effectiveTrafficPct = 0;
    haltReason = "1-click kill-switch rollback activated";
  } else if (
    input.generatedSql !== undefined &&
    MUTATING_SQL_PATTERN.test(input.generatedSql)
  ) {
    executionState = "BLOCKED_SQL_WRITE";
    effectiveTrafficPct = 0;
    haltReason = "read_only_warehouse guardrail blocked mutating SQL";
  } else if (typeof input.srmPValue === "number" && input.srmPValue < 0.001) {
    executionState = "HALTED_SRM";
    effectiveTrafficPct = 0;
    haltReason = "srm_auto_halt triggered (p < 0.001)";
  } else if (
    typeof input.guardrailRegressionPct === "number" &&
    input.guardrailRegressionPct > (input.maxGuardrailRegressionPct ?? 5)
  ) {
    executionState = "HALTED_GUARDRAIL";
    effectiveTrafficPct = 0;
    haltReason = "guardrail_regression_halt triggered";
  } else if (input.allocatesLiveTraffic && !hitlApproved) {
    executionState = "AWAITING_HITL_APPROVAL";
    effectiveTrafficPct = 0;
    haltReason = "HITL approval required before allocating live traffic";
  } else {
    executionState = "EXECUTED";
    effectiveTrafficPct = input.allocatesLiveTraffic ? 100 : 0;
    haltReason = null;
  }

  const auditPayload = [
    input.tenantId,
    input.planTitle,
    input.mcpTool,
    executionState,
    input.hitlApprovedBy ?? "none",
    String(effectiveTrafficPct),
  ].join("|");

  const auditLogHash = createHash("sha256").update(auditPayload).digest("hex");

  return {
    planTitle: input.planTitle,
    mcpTool: input.mcpTool,
    guardrails,
    requiresHitlApproval,
    hitlApproved,
    effectiveTrafficPct,
    executionState,
    haltReason,
    auditLogHash,
  };
}
