import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface LlmEvalArmInput {
  readonly armId: string;
  readonly promptTemplate: string;
  readonly modelName: string;
  readonly scores: readonly number[];
  readonly tokenUsage: number;
  readonly latencyMs?: number;
}

export interface LlmEvalExecuteInput {
  readonly tenantId: string;
  readonly experimentKey: string;
  readonly arms: readonly LlmEvalArmInput[];
  readonly alreadyConsumedTokens: number;
  readonly tokenBudgetLimit?: number;
}

export interface LlmEvalArmSummary {
  readonly armId: string;
  readonly modelName: string;
  readonly sampleSize: number;
  readonly meanScore: number;
  readonly sampleVariance: number;
  readonly tokenUsage: number;
  readonly promptChecksum: string;
}

export interface LlmEvalExecuteOutput {
  readonly experimentKey: string;
  readonly winnerArmId: string;
  readonly welchTStatistic: number;
  readonly totalTokensConsumed: number;
  readonly fallbackApplied: boolean;
  readonly armSummaries: readonly LlmEvalArmSummary[];
  readonly auditChecksum: string;
  readonly decisionSignature: string;
  readonly serverLatencyMs: number;
}

function meanAndVariance(values: readonly number[]): {
  mean: number;
  variance: number;
} {
  const n = values.length;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    sum += values[i];
  }
  const mean = sum / n;
  if (n < 2) {
    return { mean, variance: 0 };
  }
  let sqDiff = 0;
  for (let i = 0; i < n; i += 1) {
    const d = values[i] - mean;
    sqDiff += d * d;
  }
  return { mean, variance: sqDiff / (n - 1) };
}

export function evaluateLlmMultiArmPromptEval(
  input: LlmEvalExecuteInput,
  signingSecret: string,
  degradedMode = false,
): LlmEvalExecuteOutput {
  const startedAt = performance.now();

  if (input.arms.length < 2) {
    throw new Growth2DomainError(
      400,
      "INSUFFICIENT_EVAL_ARMS",
      "At least 2 prompt/agent arms are required for multi-arm evaluation",
    );
  }

  let runTokens = 0;
  for (const arm of input.arms) {
    runTokens += arm.tokenUsage;
  }

  if (
    input.tokenBudgetLimit !== undefined &&
    input.alreadyConsumedTokens + runTokens > input.tokenBudgetLimit
  ) {
    throw new Growth2DomainError(
      429,
      "TOKEN_BUDGET_EXCEEDED",
      `Tenant '${input.tenantId}' exceeded LLM eval token budget (${input.alreadyConsumedTokens + runTokens} > ${input.tokenBudgetLimit})`,
    );
  }

  const summaries: LlmEvalArmSummary[] = input.arms.map((arm) => {
    const stats = meanAndVariance(arm.scores);
    return {
      armId: arm.armId,
      modelName: arm.modelName,
      sampleSize: arm.scores.length,
      meanScore: Number(stats.mean.toFixed(6)),
      sampleVariance: Number(stats.variance.toFixed(6)),
      tokenUsage: arm.tokenUsage,
      promptChecksum: computeSha256Hex(arm.promptTemplate),
    };
  });

  // Sort deterministically by meanScore desc, then armId asc
  const ranked = [...summaries].sort((a, b) => {
    if (b.meanScore !== a.meanScore) {
      return b.meanScore - a.meanScore;
    }
    return a.armId.localeCompare(b.armId);
  });

  const winner = degradedMode ? summaries[0] : ranked[0];
  const runnerUp = ranked[1];

  const seSq =
    winner.sampleVariance / Math.max(1, winner.sampleSize) +
    runnerUp.sampleVariance / Math.max(1, runnerUp.sampleSize);
  const welchT =
    degradedMode || seSq <= 1e-12
      ? 0
      : Number(
          ((winner.meanScore - runnerUp.meanScore) / Math.sqrt(seSq)).toFixed(
            6,
          ),
        );

  const corePayload = {
    tenantId: input.tenantId,
    experimentKey: input.experimentKey,
    winnerArmId: winner.armId,
    welchTStatistic: welchT,
    totalTokensConsumed: runTokens,
    fallbackApplied: degradedMode,
    armSummaries: summaries,
  };

  const auditChecksum = computeSha256Hex(corePayload);
  const decisionSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );
  const serverLatencyMs = Number((performance.now() - startedAt).toFixed(3));

  return {
    ...corePayload,
    auditChecksum,
    decisionSignature,
    serverLatencyMs,
  };
}
