import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface RagParameterSweepInput {
  readonly tenantId: string;
  readonly pipelineKey: string;
  readonly baselineNdcgAt10: number;
  readonly evalSampleRatePct: number;
  readonly candidates: ReadonlyArray<{
    readonly configId: string;
    readonly chunkSize: number;
    readonly topK: number;
    readonly hybridAlpha: number;
    readonly ndcgAt10: number;
    readonly citationPrecision: number;
  }>;
}

export interface RagParameterSweepOutput {
  readonly pipelineKey: string;
  readonly winningConfigId: string;
  readonly winningCompositeScore: number;
  readonly ndcgLiftPct: number;
  readonly targetLiftSlaMet: boolean;
  readonly sweepMode: "stratified_rag_sweep" | "baseline_config_fallback";
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly sweepSignature: string;
}

/**
 * R16-F56 RAG Chunking, Embedding & Reranker Parameter Sweep.
 * Ranks chunkSize/topK/hybridAlpha candidates under a <=5% stratified eval sample cap,
 * measuring nDCG@10 + citation precision lift against baseline.
 */
export function runRagParameterSweep(
  input: RagParameterSweepInput,
  signingSecret: string,
  degraded = false,
): RagParameterSweepOutput {
  if (input.candidates.length === 0) {
    throw new Growth2DomainError(
      400,
      "EMPTY_CANDIDATES",
      "At least one RAG candidate config is required",
    );
  }
  if (input.evalSampleRatePct <= 0 || input.evalSampleRatePct > 5) {
    throw new Growth2DomainError(
      400,
      "EVAL_SAMPLE_CAP_EXCEEDED",
      "evalSampleRatePct must be in (0, 5] to enforce stratified eval cost cap",
    );
  }

  let best = input.candidates[0];
  let bestScore = 0.6 * best.ndcgAt10 + 0.4 * best.citationPrecision;

  if (!degraded) {
    for (const c of input.candidates) {
      const score = 0.6 * c.ndcgAt10 + 0.4 * c.citationPrecision;
      if (score > bestScore) {
        best = c;
        bestScore = score;
      }
    }
  }

  const winningCompositeScore = Number(bestScore.toFixed(6));
  const ndcgLiftPct = Number(
    (
      ((best.ndcgAt10 - input.baselineNdcgAt10) / input.baselineNdcgAt10) *
      100
    ).toFixed(4),
  );
  const sweepMode = degraded
    ? "baseline_config_fallback"
    : "stratified_rag_sweep";

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    pipelineKey: input.pipelineKey,
    winningConfigId: best.configId,
    winningCompositeScore,
    ndcgLiftPct,
    sweepMode,
  });
  const sweepSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    pipelineKey: input.pipelineKey,
    winningConfigId: best.configId,
    winningCompositeScore,
    ndcgLiftPct,
    targetLiftSlaMet: ndcgLiftPct >= 15,
    sweepMode,
    degradedFallback: degraded,
    auditChecksum,
    sweepSignature,
  };
}
