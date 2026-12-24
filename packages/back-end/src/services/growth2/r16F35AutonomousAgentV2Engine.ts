import { createHash, createHmac } from "node:crypto";

export interface AutonomousAgentStep {
  readonly stepId: string;
  readonly action: string;
  readonly dependsOn: ReadonlyArray<string>;
  readonly estimatedTokens: number;
}

export interface AutonomousAgentV2Input {
  readonly tenantId: string;
  readonly goal: string;
  readonly tokenBudget: number;
  readonly steps: ReadonlyArray<AutonomousAgentStep>;
}

export type AutonomousAgentExecutionMode =
  | "bounded_autonomous"
  | "human_approval_only";

export interface AutonomousAgentV2Output {
  readonly tenantId: string;
  readonly goal: string;
  readonly executionMode: AutonomousAgentExecutionMode;
  readonly orderedSteps: ReadonlyArray<AutonomousAgentStep>;
  readonly executedSteps: ReadonlyArray<AutonomousAgentStep>;
  readonly degradedFallback: boolean;
  readonly totalPlannedTokens: number;
  readonly tokensUsed: number;
  readonly remainingTokenBudget: number;
  readonly estimatedSpinupMs: number;
  readonly spinupSlaMet: boolean;
  readonly auditChecksum: string;
  readonly agentSignature: string;
}

const MIN_STEPS = 1;
const MAX_STEPS = 12;
const ESTIMATED_SPINUP_MS = 680;
const SPINUP_SLA_MS = 1500;

function topologicalSortSteps(
  steps: ReadonlyArray<AutonomousAgentStep>,
): AutonomousAgentStep[] {
  const stepById = new Map<string, AutonomousAgentStep>();
  for (const step of steps) {
    if (stepById.has(step.stepId)) {
      throw new Error(`Duplicate stepId detected: ${step.stepId}`);
    }
    if (!Number.isInteger(step.estimatedTokens) || step.estimatedTokens < 0) {
      throw new Error(
        `Invalid estimatedTokens for step "${step.stepId}": must be a non-negative integer`,
      );
    }
    stepById.set(step.stepId, step);
  }

  const adjacency = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const step of steps) {
    adjacency.set(step.stepId, []);
    inDegree.set(step.stepId, 0);
  }

  for (const step of steps) {
    const uniqueDeps = new Set(step.dependsOn);
    for (const depId of uniqueDeps) {
      if (!stepById.has(depId)) {
        throw new Error(
          `Invalid dependency "${depId}" referenced by step "${step.stepId}"`,
        );
      }
      const dependents = adjacency.get(depId);
      if (dependents) {
        dependents.push(step.stepId);
      }
      inDegree.set(step.stepId, (inDegree.get(step.stepId) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const step of steps) {
    if ((inDegree.get(step.stepId) ?? 0) === 0) {
      queue.push(step.stepId);
    }
  }

  const orderedSteps: AutonomousAgentStep[] = [];
  let head = 0;
  while (head < queue.length) {
    const currentId = queue[head];
    head += 1;

    const currentStep = stepById.get(currentId);
    if (currentStep) {
      orderedSteps.push(currentStep);
    }

    const dependents = adjacency.get(currentId) ?? [];
    for (const dependentId of dependents) {
      const nextDegree = (inDegree.get(dependentId) ?? 0) - 1;
      inDegree.set(dependentId, nextDegree);
      if (nextDegree === 0) {
        queue.push(dependentId);
      }
    }
  }

  if (orderedSteps.length !== steps.length) {
    throw new Error("Cycle detected in autonomous agent step dependencies");
  }

  return orderedSteps;
}

export function executeAutonomousAgentPlan(
  input: AutonomousAgentV2Input,
  signingSecret: string,
  degraded = false,
): AutonomousAgentV2Output {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("Signing secret must be a non-empty string");
  }

  if (!Number.isInteger(input.tokenBudget) || input.tokenBudget <= 0) {
    throw new Error("Token budget must be a positive integer");
  }

  if (input.steps.length < MIN_STEPS || input.steps.length > MAX_STEPS) {
    throw new Error(
      `Invalid step count: expected between ${MIN_STEPS} and ${MAX_STEPS}, received ${input.steps.length}`,
    );
  }

  const orderedSteps = topologicalSortSteps(input.steps);
  const totalPlannedTokens = orderedSteps.reduce(
    (sum, step) => sum + step.estimatedTokens,
    0,
  );

  if (totalPlannedTokens > input.tokenBudget) {
    throw new Error(
      `Token budget exceeded: required ${totalPlannedTokens}, budget ${input.tokenBudget}`,
    );
  }

  const isDegraded = degraded === true;
  const executionMode: AutonomousAgentExecutionMode = isDegraded
    ? "human_approval_only"
    : "bounded_autonomous";
  const executedSteps = isDegraded ? orderedSteps.slice(0, 1) : orderedSteps;
  const degradedFallback = isDegraded;

  const tokensUsed = executedSteps.reduce(
    (sum, step) => sum + step.estimatedTokens,
    0,
  );
  const remainingTokenBudget = input.tokenBudget - tokensUsed;
  const estimatedSpinupMs = ESTIMATED_SPINUP_MS;
  const spinupSlaMet = estimatedSpinupMs < SPINUP_SLA_MS;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    goal: input.goal,
    executionMode,
    degradedFallback,
    executedStepIds: executedSteps.map((step) => step.stepId),
    orderedStepIds: orderedSteps.map((step) => step.stepId),
    totalPlannedTokens,
    tokensUsed,
    remainingTokenBudget,
    estimatedSpinupMs,
    spinupSlaMet,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const agentSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    tenantId: input.tenantId,
    goal: input.goal,
    executionMode,
    orderedSteps,
    executedSteps,
    degradedFallback,
    totalPlannedTokens,
    tokensUsed,
    remainingTokenBudget,
    estimatedSpinupMs,
    spinupSlaMet,
    auditChecksum,
    agentSignature,
  };
}
