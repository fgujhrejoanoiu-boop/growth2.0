import { createHash, createHmac } from "node:crypto";

export type EdgeBanditInferenceMode =
  | "wasm_linear_dot_product"
  | "static_control_fallback";

export interface EdgeBanditArmModel {
  readonly armId: string;
  readonly bias: number;
  readonly weights: ReadonlyArray<number>;
}

export interface EdgeBanditWasmInput {
  readonly tenantId: string;
  readonly workerId: string;
  readonly weightAgeSec: number;
  readonly contextVector: ReadonlyArray<number>;
  readonly arms: ReadonlyArray<EdgeBanditArmModel>;
}

export interface EdgeBanditWasmOutput {
  readonly workerId: string;
  readonly selectedArmId: string;
  readonly winningScore: number;
  readonly weightsFreshSlaMet: boolean;
  readonly inferenceLatencyMs: number;
  readonly sub8msSlaMet: boolean;
  readonly inferenceMode: EdgeBanditInferenceMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly edgeSignature: string;
}

const WEIGHT_FRESHNESS_SLA_SEC = 60;
const SUB_8MS_SLA_THRESHOLD_MS = 8;

function computeLinearDotProduct(
  bias: number,
  weights: ReadonlyArray<number>,
  contextVector: ReadonlyArray<number>,
): number {
  let score = bias;
  for (let i = 0; i < contextVector.length; i += 1) {
    score += weights[i] * contextVector[i];
  }
  return score;
}

function validateInput(
  input: EdgeBanditWasmInput,
  signingSecret: string,
): void {
  if (signingSecret.trim().length === 0) {
    throw new Error("Signing secret must be a non-empty string");
  }

  if (!Number.isFinite(input.weightAgeSec) || input.weightAgeSec < 0) {
    throw new Error("Invalid edge bandit weightAgeSec: must be >= 0");
  }

  if (input.contextVector.length === 0 || input.arms.length === 0) {
    throw new Error(
      "Invalid edge bandit dimensions: contextVector and arms must be non-empty",
    );
  }

  for (const arm of input.arms) {
    if (arm.weights.length !== input.contextVector.length) {
      throw new Error(
        `Invalid edge bandit dimensions: arm "${arm.armId}" weights length (${arm.weights.length}) does not match contextVector length (${input.contextVector.length})`,
      );
    }
  }
}

export function inferEdgeBanditArm(
  input: EdgeBanditWasmInput,
  signingSecret: string,
  degraded = false,
): EdgeBanditWasmOutput {
  const startNs = process.hrtime.bigint();

  validateInput(input, signingSecret);

  const weightsFreshSlaMet = input.weightAgeSec <= WEIGHT_FRESHNESS_SLA_SEC;

  let selectedArmId: string;
  let winningScore: number;
  let inferenceMode: EdgeBanditInferenceMode;
  let degradedFallback: boolean;

  if (degraded === true) {
    selectedArmId = input.arms[0].armId;
    winningScore = input.arms[0].bias;
    inferenceMode = "static_control_fallback";
    degradedFallback = true;
  } else {
    selectedArmId = input.arms[0].armId;
    winningScore = computeLinearDotProduct(
      input.arms[0].bias,
      input.arms[0].weights,
      input.contextVector,
    );

    for (let i = 1; i < input.arms.length; i += 1) {
      const arm = input.arms[i];
      const score = computeLinearDotProduct(
        arm.bias,
        arm.weights,
        input.contextVector,
      );
      if (score > winningScore) {
        winningScore = score;
        selectedArmId = arm.armId;
      }
    }

    inferenceMode = "wasm_linear_dot_product";
    degradedFallback = false;
  }

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    workerId: input.workerId,
    selectedArmId,
    winningScore,
    weightAgeSec: input.weightAgeSec,
    weightsFreshSlaMet,
    inferenceMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const edgeSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  const rawLatencyMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
  const inferenceLatencyMs =
    Number.isFinite(rawLatencyMs) && rawLatencyMs >= 0 ? rawLatencyMs : 0;
  const sub8msSlaMet = inferenceLatencyMs < SUB_8MS_SLA_THRESHOLD_MS;

  return {
    workerId: input.workerId,
    selectedArmId,
    winningScore,
    weightsFreshSlaMet,
    inferenceLatencyMs,
    sub8msSlaMet,
    inferenceMode,
    degradedFallback,
    auditChecksum,
    edgeSignature,
  };
}
