import { createHash, createHmac } from "node:crypto";

export interface AgenticParetoArm {
  readonly armId: string;
  readonly taskSuccessRate: number;
  readonly costPerTaskUsd: number;
  readonly avgToolCalls: number;
}

export interface AgenticParetoInput {
  readonly tenantId: string;
  readonly taskClass: string;
  readonly arms: ReadonlyArray<AgenticParetoArm>;
}

export type AgenticParetoFrontierMode =
  | "pareto_cost_success_frontier"
  | "lowest_cost_fallback";

export interface AgenticParetoOutput {
  readonly taskClass: string;
  readonly paretoOptimalArmIds: ReadonlyArray<string>;
  readonly dominatedArmIds: ReadonlyArray<string>;
  readonly recommendedArmId: string;
  readonly frontierMode: AgenticParetoFrontierMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly frontierSignature: string;
}

function isDominated(
  candidate: AgenticParetoArm,
  other: AgenticParetoArm,
): boolean {
  return (
    other.taskSuccessRate >= candidate.taskSuccessRate &&
    other.costPerTaskUsd <= candidate.costPerTaskUsd &&
    (other.taskSuccessRate > candidate.taskSuccessRate ||
      other.costPerTaskUsd < candidate.costPerTaskUsd)
  );
}

function validateInput(input: AgenticParetoInput): void {
  if (!input.arms || input.arms.length === 0) {
    throw new Error("Invalid agentic Pareto inputs: arms must be non-empty");
  }

  for (const arm of input.arms) {
    if (
      !Number.isFinite(arm.taskSuccessRate) ||
      arm.taskSuccessRate < 0 ||
      arm.taskSuccessRate > 1
    ) {
      throw new Error(
        `Invalid agentic Pareto inputs: taskSuccessRate out of [0, 1] for arm ${arm.armId}`,
      );
    }

    if (!Number.isFinite(arm.costPerTaskUsd) || arm.costPerTaskUsd < 0) {
      throw new Error(
        `Invalid agentic Pareto inputs: costPerTaskUsd must be >= 0 for arm ${arm.armId}`,
      );
    }
  }
}

export function computeAgenticParetoFrontier(
  input: AgenticParetoInput,
  signingSecret: string,
  degraded = false,
): AgenticParetoOutput {
  validateInput(input);

  const paretoOptimalArms: AgenticParetoArm[] = [];
  const paretoOptimalArmIds: string[] = [];
  const dominatedArmIds: string[] = [];

  for (let i = 0; i < input.arms.length; i += 1) {
    const candidate = input.arms[i];
    let dominated = false;

    for (let j = 0; j < input.arms.length; j += 1) {
      if (i === j) {
        continue;
      }
      if (isDominated(candidate, input.arms[j])) {
        dominated = true;
        break;
      }
    }

    if (dominated) {
      dominatedArmIds.push(candidate.armId);
    } else {
      paretoOptimalArms.push(candidate);
      paretoOptimalArmIds.push(candidate.armId);
    }
  }

  let recommendedArmId: string;
  let frontierMode: AgenticParetoFrontierMode;
  let degradedFallback: boolean;

  if (degraded === true) {
    let lowestCostArm = input.arms[0];
    for (let i = 1; i < input.arms.length; i += 1) {
      if (input.arms[i].costPerTaskUsd < lowestCostArm.costPerTaskUsd) {
        lowestCostArm = input.arms[i];
      }
    }
    recommendedArmId = lowestCostArm.armId;
    frontierMode = "lowest_cost_fallback";
    degradedFallback = true;
  } else {
    let bestArm = paretoOptimalArms[0];
    let bestScore =
      bestArm.taskSuccessRate / Math.max(bestArm.costPerTaskUsd, 0.0001);

    for (let i = 1; i < paretoOptimalArms.length; i += 1) {
      const arm = paretoOptimalArms[i];
      const score = arm.taskSuccessRate / Math.max(arm.costPerTaskUsd, 0.0001);
      if (score > bestScore) {
        bestArm = arm;
        bestScore = score;
      }
    }

    recommendedArmId = bestArm.armId;
    frontierMode = "pareto_cost_success_frontier";
    degradedFallback = false;
  }

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    taskClass: input.taskClass,
    arms: input.arms,
    paretoOptimalArmIds,
    dominatedArmIds,
    recommendedArmId,
    frontierMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const frontierSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    taskClass: input.taskClass,
    paretoOptimalArmIds,
    dominatedArmIds,
    recommendedArmId,
    frontierMode,
    degradedFallback,
    auditChecksum,
    frontierSignature,
  };
}
