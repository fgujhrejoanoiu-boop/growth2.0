import { createHash, createHmac } from "node:crypto";

export type RankerTeam = "A" | "B";

export type InterleavingMode =
  | "team_draft_sha256"
  | "ranker_a_passthrough_fallback";

export interface RankingInterleavingInput {
  readonly tenantId: string;
  readonly sessionKey: string;
  readonly rankerA: ReadonlyArray<string>;
  readonly rankerB: ReadonlyArray<string>;
  readonly topK: number;
  readonly clickedItemIds: ReadonlyArray<string>;
}

export interface InterleavedItem {
  readonly rank: number;
  readonly itemId: string;
  readonly attributedTeam: RankerTeam;
}

export interface RankingInterleavingOutput {
  readonly tenantId: string;
  readonly sessionKey: string;
  readonly interleavingMode: InterleavingMode;
  readonly degradedFallback: boolean;
  readonly interleavedItems: ReadonlyArray<InterleavedItem>;
  readonly clicksA: number;
  readonly clicksB: number;
  readonly preferenceDelta: number;
  readonly auditChecksum: string;
  readonly interleavingSignature: string;
}

function validateInputs(
  input: RankingInterleavingInput,
  signingSecret: string,
): void {
  if (
    typeof input.tenantId !== "string" ||
    input.tenantId.trim().length === 0 ||
    typeof input.sessionKey !== "string" ||
    input.sessionKey.trim().length === 0
  ) {
    throw new Error(
      "Invalid interleaving inputs: tenantId and sessionKey must be non-empty strings.",
    );
  }

  if (
    !Array.isArray(input.rankerA) ||
    input.rankerA.length === 0 ||
    !Array.isArray(input.rankerB) ||
    input.rankerB.length === 0
  ) {
    throw new Error(
      "Invalid interleaving inputs: rankerA and rankerB must be non-empty arrays.",
    );
  }

  if (!Number.isInteger(input.topK) || input.topK < 1 || input.topK > 100) {
    throw new Error(
      "Invalid interleaving inputs: topK must be an integer between 1 and 100.",
    );
  }

  if (typeof signingSecret !== "string" || signingSecret.trim().length === 0) {
    throw new Error(
      "Invalid interleaving inputs: signingSecret must be a non-empty string.",
    );
  }
}

function buildCanonicalPayload(
  tenantId: string,
  sessionKey: string,
  interleavingMode: InterleavingMode,
  degradedFallback: boolean,
  interleavedItems: ReadonlyArray<InterleavedItem>,
  clicksA: number,
  clicksB: number,
  preferenceDelta: number,
): string {
  return JSON.stringify({
    tenantId,
    sessionKey,
    interleavingMode,
    degradedFallback,
    interleavedItems,
    clicksA,
    clicksB,
    preferenceDelta,
  });
}

export function runTeamDraftInterleaving(
  input: RankingInterleavingInput,
  signingSecret: string,
  degraded = false,
): RankingInterleavingOutput {
  validateInputs(input, signingSecret);

  const { tenantId, sessionKey, rankerA, rankerB, topK, clickedItemIds } =
    input;

  const interleavedItems: InterleavedItem[] = [];
  const seen = new Set<string>();
  const attributionMap = new Map<string, RankerTeam>();

  let interleavingMode: InterleavingMode = "team_draft_sha256";
  let degradedFallback = false;

  if (degraded === true) {
    interleavingMode = "ranker_a_passthrough_fallback";
    degradedFallback = true;

    for (
      let i = 0;
      i < rankerA.length && interleavedItems.length < topK;
      i += 1
    ) {
      const itemId = rankerA[i];
      if (!seen.has(itemId)) {
        seen.add(itemId);
        attributionMap.set(itemId, "A");
        interleavedItems.push({
          rank: interleavedItems.length + 1,
          itemId,
          attributedTeam: "A",
        });
      }
    }
  } else {
    let idxA = 0;
    let idxB = 0;
    let round = 0;

    const pickNextFromRanker = (
      ranker: ReadonlyArray<string>,
      team: RankerTeam,
      startIndex: number,
    ): number => {
      let currentIndex = startIndex;
      while (currentIndex < ranker.length && interleavedItems.length < topK) {
        const candidate = ranker[currentIndex];
        currentIndex += 1;
        if (!seen.has(candidate)) {
          seen.add(candidate);
          attributionMap.set(candidate, team);
          interleavedItems.push({
            rank: interleavedItems.length + 1,
            itemId: candidate,
            attributedTeam: team,
          });
          break;
        }
      }
      return currentIndex;
    };

    while (
      interleavedItems.length < topK &&
      (idxA < rankerA.length || idxB < rankerB.length)
    ) {
      const roundDigest = createHash("sha256")
        .update(`${tenantId}:${sessionKey}:${round}`)
        .digest();
      const pickAFirst = roundDigest[0] % 2 === 0;

      if (pickAFirst) {
        idxA = pickNextFromRanker(rankerA, "A", idxA);
        if (interleavedItems.length < topK) {
          idxB = pickNextFromRanker(rankerB, "B", idxB);
        }
      } else {
        idxB = pickNextFromRanker(rankerB, "B", idxB);
        if (interleavedItems.length < topK) {
          idxA = pickNextFromRanker(rankerA, "A", idxA);
        }
      }

      round += 1;
    }
  }

  let clicksA = 0;
  let clicksB = 0;

  for (const clickedItemId of clickedItemIds) {
    const team = attributionMap.get(clickedItemId);
    if (team === "A") {
      clicksA += 1;
    } else if (team === "B") {
      clicksB += 1;
    }
  }

  const totalClicks = clicksA + clicksB;
  const preferenceDelta =
    totalClicks > 0
      ? Number(((clicksB - clicksA) / totalClicks).toFixed(6))
      : 0;

  const canonicalPayload = buildCanonicalPayload(
    tenantId,
    sessionKey,
    interleavingMode,
    degradedFallback,
    interleavedItems,
    clicksA,
    clicksB,
    preferenceDelta,
  );

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const interleavingSignature = createHmac("sha256", signingSecret)
    .update(canonicalPayload)
    .digest("hex");

  return {
    tenantId,
    sessionKey,
    interleavingMode,
    degradedFallback,
    interleavedItems,
    clicksA,
    clicksB,
    preferenceDelta,
    auditChecksum,
    interleavingSignature,
  };
}
