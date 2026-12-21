import { createHash, createHmac } from "node:crypto";

export type JudgeWinner = "A" | "B" | "TIE";

export type LlmJudgeEvalMode =
  | "position_swap_calibrated"
  | "forward_only_fallback";

export interface LlmJudgeEvalPair {
  readonly pairId: string;
  readonly forwardWinner: JudgeWinner;
  readonly swappedWinner: JudgeWinner;
}

export interface LlmJudgeMatrixInput {
  readonly tenantId: string;
  readonly rubricKey: string;
  readonly dlpScrubbed: boolean;
  readonly pairs: ReadonlyArray<LlmJudgeEvalPair>;
}

export interface LlmJudgeMatrixOutput {
  readonly rubricKey: string;
  readonly totalPairs: number;
  readonly consistentPairs: number;
  readonly positionBiasedPairs: number;
  readonly positionConsistencyPct: number;
  readonly winsA: number;
  readonly winsB: number;
  readonly ties: number;
  readonly calibratedWinRateB: number;
  readonly evalMode: LlmJudgeEvalMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly matrixSignature: string;
}

export function evaluateLlmJudgeMatrix(
  input: LlmJudgeMatrixInput,
  signingSecret: string,
  degraded?: boolean,
): LlmJudgeMatrixOutput {
  if (!Array.isArray(input.pairs) || input.pairs.length === 0) {
    throw new Error("Invalid eval pairs: pairs must be a non-empty array");
  }

  const isDegraded = degraded === true;

  if (!isDegraded && !input.dlpScrubbed) {
    throw new Error(
      "Invalid trace hygiene: dlpScrubbed must be true unless running in degraded mode",
    );
  }

  if (typeof signingSecret !== "string" || signingSecret.length === 0) {
    throw new Error("Invalid signing secret: signingSecret must be non-empty");
  }

  const totalPairs = input.pairs.length;
  let consistentPairs = 0;
  let winsA = 0;
  let winsB = 0;
  let ties = 0;

  for (const pair of input.pairs) {
    const isConsistent = pair.forwardWinner === pair.swappedWinner;
    if (isConsistent) {
      consistentPairs += 1;
    }

    const effectiveWinner: JudgeWinner = isDegraded
      ? pair.forwardWinner
      : isConsistent
        ? pair.forwardWinner
        : "TIE";

    if (effectiveWinner === "A") {
      winsA += 1;
    } else if (effectiveWinner === "B") {
      winsB += 1;
    } else {
      ties += 1;
    }
  }

  const positionBiasedPairs = totalPairs - consistentPairs;
  const positionConsistencyPct = Number(
    ((consistentPairs / totalPairs) * 100).toFixed(2),
  );
  const calibratedWinRateB = Number(
    ((winsB + 0.5 * ties) / totalPairs).toFixed(6),
  );

  const evalMode: LlmJudgeEvalMode = isDegraded
    ? "forward_only_fallback"
    : "position_swap_calibrated";
  const degradedFallback = isDegraded;

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    rubricKey: input.rubricKey,
    dlpScrubbed: input.dlpScrubbed,
    totalPairs,
    consistentPairs,
    positionBiasedPairs,
    positionConsistencyPct,
    winsA,
    winsB,
    ties,
    calibratedWinRateB,
    evalMode,
    degradedFallback,
    pairs: input.pairs.map((p) => ({
      pairId: p.pairId,
      forwardWinner: p.forwardWinner,
      swappedWinner: p.swappedWinner,
    })),
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const matrixSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    rubricKey: input.rubricKey,
    totalPairs,
    consistentPairs,
    positionBiasedPairs,
    positionConsistencyPct,
    winsA,
    winsB,
    ties,
    calibratedWinRateB,
    evalMode,
    degradedFallback,
    auditChecksum,
    matrixSignature,
  };
}
