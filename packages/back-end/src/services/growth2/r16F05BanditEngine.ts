import { createHash, createHmac } from "node:crypto";

export interface BanditArmSpec {
  readonly armId: string;
  readonly weights: readonly number[];
  readonly bias: number;
  readonly uncertaintyVariance: number;
  readonly eligible?: boolean;
}

export interface BanditPolicyNode {
  readonly nodeId: string;
  readonly kind?: string;
}

export interface BanditPolicyEdge {
  readonly from: string;
  readonly to: string;
}

export interface ContextualSlateInput {
  readonly experimentId?: string;
  readonly contextVector: readonly number[];
  readonly arms: readonly BanditArmSpec[];
  readonly slateSize: number;
  readonly explorationAlpha: number;
  readonly policyNodes?: readonly BanditPolicyNode[];
  readonly policyEdges?: readonly BanditPolicyEdge[];
  readonly softmaxTemperature?: number;
}

export interface ScoredArm {
  readonly armId: string;
  readonly expectedReward: number;
  readonly uncertaintyBonus: number;
  readonly ucbScore: number;
  readonly propensity: number;
  readonly rank: number;
}

export interface ContextualSlateResult {
  readonly slate: readonly ScoredArm[];
  readonly allScoredArms: readonly ScoredArm[];
  readonly topologicalOrder: readonly string[];
  readonly fallbackApplied: boolean;
  readonly policyChecksum: string;
  readonly decisionDigest: string;
  readonly signature: string;
}

const MIN_VARIANCE_FLOOR = 1e-9;

function assertFiniteNumber(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`INVALID_NUMBER: ${label} must be a finite number`);
  }
}

function dotProduct(left: readonly number[], right: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < left.length; i += 1) {
    sum += left[i] * right[i];
  }
  return sum;
}

function computeSoftmax(
  scores: readonly number[],
  temperature: number,
): readonly number[] {
  if (scores.length === 0) {
    return [];
  }
  let maxScore = -Infinity;
  for (const score of scores) {
    if (score > maxScore) {
      maxScore = score;
    }
  }
  const exps: number[] = [];
  let denom = 0;
  for (const score of scores) {
    const val = Math.exp((score - maxScore) / temperature);
    exps.push(val);
    denom += val;
  }
  if (denom <= 0 || !Number.isFinite(denom)) {
    const uniform = 1 / scores.length;
    return scores.map(() => uniform);
  }
  return exps.map((val) => val / denom);
}

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function hmacSha256Hex(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort((a, b) => a.localeCompare(b));
  const entries = keys
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${entries.join(",")}}`;
}

/**
 * Validates a bandit policy DAG using Kahn's topological sort algorithm.
 * Throws an Error containing `CYCLIC_DAG` if any cycle is detected.
 */
export function validatePolicyDagOrThrow(
  nodes: readonly BanditPolicyNode[],
  edges: readonly BanditPolicyEdge[],
): readonly string[] {
  const nodeIds = new Set<string>();
  const adjacency = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const node of nodes) {
    if (!node.nodeId || node.nodeId.trim().length === 0) {
      throw new Error("INVALID_POLICY_NODE: nodeId must be a non-empty string");
    }
    if (nodeIds.has(node.nodeId)) {
      throw new Error(
        `DUPLICATE_POLICY_NODE: Duplicate nodeId "${node.nodeId}"`,
      );
    }
    nodeIds.add(node.nodeId);
    adjacency.set(node.nodeId, []);
    inDegree.set(node.nodeId, 0);
  }

  for (const edge of edges) {
    if (!nodeIds.has(edge.from)) {
      throw new Error(
        `UNKNOWN_POLICY_NODE: Edge source "${edge.from}" does not exist`,
      );
    }
    if (!nodeIds.has(edge.to)) {
      throw new Error(
        `UNKNOWN_POLICY_NODE: Edge target "${edge.to}" does not exist`,
      );
    }
    const neighbors = adjacency.get(edge.from);
    if (neighbors) {
      neighbors.push(edge.to);
    }
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [nodeId, degree] of inDegree.entries()) {
    if (degree === 0) {
      queue.push(nodeId);
    }
  }
  queue.sort((a, b) => a.localeCompare(b));

  const topologicalOrder: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) {
      break;
    }
    topologicalOrder.push(current);

    const neighbors = adjacency.get(current) ?? [];
    for (const neighbor of neighbors) {
      const nextDegree = (inDegree.get(neighbor) ?? 0) - 1;
      inDegree.set(neighbor, nextDegree);
      if (nextDegree === 0) {
        queue.push(neighbor);
      }
    }
    queue.sort((a, b) => a.localeCompare(b));
  }

  if (topologicalOrder.length !== nodeIds.size) {
    throw new Error("CYCLIC_DAG: Policy DAG contains at least one cycle");
  }

  return topologicalOrder;
}

/**
 * Scores eligible bandit arms using LinUCB, selects the top `slateSize` arms with
 * normalized softmax propensities, optionally falls back to uniform exploration
 * in degraded mode ([SES-2]), and signs the decision digest with HMAC-SHA256.
 */
export function scoreContextualSlateBandit(
  input: ContextualSlateInput,
  signingSecret: string,
  degradedMode = false,
): ContextualSlateResult {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error(
      "INVALID_SIGNING_SECRET: signingSecret must be a non-empty string",
    );
  }
  if (input.arms.length === 0) {
    throw new Error("EMPTY_ARMS: At least one bandit arm is required");
  }
  if (!Number.isInteger(input.slateSize) || input.slateSize < 1) {
    throw new Error("INVALID_SLATE_SIZE: slateSize must be a positive integer");
  }
  assertFiniteNumber(input.explorationAlpha, "explorationAlpha");
  if (input.explorationAlpha < 0) {
    throw new Error("INVALID_ALPHA: explorationAlpha must be non-negative");
  }

  const temperature = input.softmaxTemperature ?? 1;
  assertFiniteNumber(temperature, "softmaxTemperature");
  if (temperature <= 0) {
    throw new Error(
      "INVALID_TEMPERATURE: softmaxTemperature must be greater than 0",
    );
  }

  const contextDim = input.contextVector.length;
  for (let i = 0; i < contextDim; i += 1) {
    assertFiniteNumber(input.contextVector[i], `contextVector[${i}]`);
  }

  for (const arm of input.arms) {
    if (!arm.armId || arm.armId.trim().length === 0) {
      throw new Error("INVALID_ARM_ID: armId must be a non-empty string");
    }
    if (arm.weights.length !== contextDim) {
      throw new Error(
        `DIMENSION_MISMATCH: Arm "${arm.armId}" weights length (${arm.weights.length}) does not match contextVector length (${contextDim})`,
      );
    }
    for (let i = 0; i < arm.weights.length; i += 1) {
      assertFiniteNumber(arm.weights[i], `arm[${arm.armId}].weights[${i}]`);
    }
    assertFiniteNumber(arm.bias, `arm[${arm.armId}].bias`);
    assertFiniteNumber(
      arm.uncertaintyVariance,
      `arm[${arm.armId}].uncertaintyVariance`,
    );
  }

  const policyNodes = input.policyNodes ?? [];
  const policyEdges = input.policyEdges ?? [];
  const topologicalOrder =
    policyNodes.length > 0 || policyEdges.length > 0
      ? validatePolicyDagOrThrow(policyNodes, policyEdges)
      : [];

  const eligibleArms = input.arms.filter((arm) => arm.eligible !== false);
  if (eligibleArms.length === 0) {
    throw new Error(
      "NO_ELIGIBLE_ARMS: At least one eligible bandit arm is required",
    );
  }

  const targetSlateSize = Math.min(input.slateSize, eligibleArms.length);

  let allScoredArms: ScoredArm[];
  let slate: ScoredArm[];
  let fallbackApplied = false;

  if (degradedMode) {
    fallbackApplied = true;
    const sortedArms = [...eligibleArms].sort((a, b) =>
      a.armId.localeCompare(b.armId),
    );
    const allUniformPropensity = 1 / sortedArms.length;
    const slateUniformPropensity = 1 / targetSlateSize;

    allScoredArms = sortedArms.map((arm, index) => ({
      armId: arm.armId,
      expectedReward: 0,
      uncertaintyBonus: 0,
      ucbScore: 0,
      propensity: allUniformPropensity,
      rank: index + 1,
    }));

    slate = sortedArms.slice(0, targetSlateSize).map((arm, index) => ({
      armId: arm.armId,
      expectedReward: 0,
      uncertaintyBonus: 0,
      ucbScore: 0,
      propensity: slateUniformPropensity,
      rank: index + 1,
    }));
  } else {
    const rawScored = eligibleArms.map((arm) => {
      const expectedReward =
        dotProduct(input.contextVector, arm.weights) + arm.bias;
      const uncertaintyBonus =
        input.explorationAlpha *
        Math.sqrt(Math.max(MIN_VARIANCE_FLOOR, arm.uncertaintyVariance));
      const ucbScore = expectedReward + uncertaintyBonus;
      return {
        armId: arm.armId,
        expectedReward,
        uncertaintyBonus,
        ucbScore,
      };
    });

    rawScored.sort((a, b) => {
      if (b.ucbScore !== a.ucbScore) {
        return b.ucbScore - a.ucbScore;
      }
      return a.armId.localeCompare(b.armId);
    });

    const allPropensities = computeSoftmax(
      rawScored.map((item) => item.ucbScore),
      temperature,
    );
    allScoredArms = rawScored.map((item, index) => ({
      ...item,
      propensity: allPropensities[index],
      rank: index + 1,
    }));

    const topItems = rawScored.slice(0, targetSlateSize);
    const slatePropensities = computeSoftmax(
      topItems.map((item) => item.ucbScore),
      temperature,
    );
    slate = topItems.map((item, index) => ({
      ...item,
      propensity: slatePropensities[index],
      rank: index + 1,
    }));
  }

  const policyChecksum = sha256Hex(
    canonicalJson({
      experimentId: input.experimentId ?? "",
      explorationAlpha: input.explorationAlpha,
      slateSize: input.slateSize,
      softmaxTemperature: temperature,
      topologicalOrder,
      policyNodes,
      policyEdges,
      arms: input.arms.map((arm) => ({
        armId: arm.armId,
        weights: arm.weights,
        bias: arm.bias,
        uncertaintyVariance: arm.uncertaintyVariance,
        eligible: arm.eligible !== false,
      })),
    }),
  );

  const decisionDigest = sha256Hex(
    canonicalJson({
      policyChecksum,
      fallbackApplied,
      topologicalOrder,
      slate: slate.map((item) => ({
        armId: item.armId,
        rank: item.rank,
        ucbScore: item.ucbScore,
        propensity: item.propensity,
      })),
    }),
  );

  const signature = hmacSha256Hex(signingSecret, decisionDigest);

  return {
    slate,
    allScoredArms,
    topologicalOrder,
    fallbackApplied,
    policyChecksum,
    decisionDigest,
    signature,
  };
}
