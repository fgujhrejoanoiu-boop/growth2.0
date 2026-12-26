import { createHash, createHmac } from "node:crypto";
import {
  RankingInterleavingInput,
  runTeamDraftInterleaving,
} from "../../src/services/growth2/r16F48RankingInterleavingEngine";

const TEST_SIGNING_SECRET = "test-signing-secret-r16-f48";

describe("r16F48RankingInterleavingEngine", () => {
  it("performs deterministic deduplicated team-draft interleaving up to topK with accurate click attribution and preferenceDelta", () => {
    const input: RankingInterleavingInput = {
      tenantId: "tenant-alpha",
      sessionKey: "session-12345",
      rankerA: ["item-1", "item-2", "item-3", "item-4"],
      rankerB: ["item-2", "item-5", "item-1", "item-6"],
      topK: 4,
      clickedItemIds: ["item-1", "item-5", "item-6", "non-existent"],
    };

    const result1 = runTeamDraftInterleaving(input, TEST_SIGNING_SECRET);
    const result2 = runTeamDraftInterleaving(input, TEST_SIGNING_SECRET);

    expect(result1).toEqual(result2);
    expect(result1.interleavingMode).toBe("team_draft_sha256");
    expect(result1.degradedFallback).toBe(false);
    expect(result1.interleavedItems).toHaveLength(4);

    const itemIds = result1.interleavedItems.map((entry) => entry.itemId);
    expect(new Set(itemIds).size).toBe(itemIds.length);
    expect(result1.interleavedItems.map((entry) => entry.rank)).toEqual([
      1, 2, 3, 4,
    ]);

    const firstRoundByte = createHash("sha256")
      .update(`${input.tenantId}:${input.sessionKey}:0`)
      .digest()[0];
    const expectedFirstTeam = firstRoundByte % 2 === 0 ? "A" : "B";
    expect(result1.interleavedItems[0].attributedTeam).toBe(expectedFirstTeam);

    let expectedClicksA = 0;
    let expectedClicksB = 0;
    for (const item of result1.interleavedItems) {
      if (input.clickedItemIds.includes(item.itemId)) {
        if (item.attributedTeam === "A") {
          expectedClicksA += 1;
        } else {
          expectedClicksB += 1;
        }
      }
    }
    const expectedDelta =
      expectedClicksA + expectedClicksB > 0
        ? Number(
            (
              (expectedClicksB - expectedClicksA) /
              (expectedClicksA + expectedClicksB)
            ).toFixed(6),
          )
        : 0;

    expect(result1.clicksA).toBe(expectedClicksA);
    expect(result1.clicksB).toBe(expectedClicksB);
    expect(result1.preferenceDelta).toBe(expectedDelta);
  });

  it("throws Invalid interleaving inputs for empty rankers or invalid topK", () => {
    const baseInput: RankingInterleavingInput = {
      tenantId: "tenant-alpha",
      sessionKey: "session-99",
      rankerA: ["a1", "a2"],
      rankerB: ["b1", "b2"],
      topK: 2,
      clickedItemIds: [],
    };

    expect(() =>
      runTeamDraftInterleaving(
        { ...baseInput, rankerA: [] },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid interleaving inputs");

    expect(() =>
      runTeamDraftInterleaving(
        { ...baseInput, rankerB: [] },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid interleaving inputs");

    expect(() =>
      runTeamDraftInterleaving({ ...baseInput, topK: 0 }, TEST_SIGNING_SECRET),
    ).toThrow("Invalid interleaving inputs");

    expect(() =>
      runTeamDraftInterleaving(
        { ...baseInput, topK: 101 },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid interleaving inputs");

    expect(() =>
      runTeamDraftInterleaving(
        { ...baseInput, topK: 2.5 },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow("Invalid interleaving inputs");
  });

  it("falls back to rankerA passthrough in degraded mode", () => {
    const input: RankingInterleavingInput = {
      tenantId: "tenant-beta",
      sessionKey: "session-degraded",
      rankerA: ["a1", "a2", "a2", "a3", "a4"],
      rankerB: ["b1", "b2", "b3"],
      topK: 3,
      clickedItemIds: ["a1", "a3", "b1"],
    };

    const result = runTeamDraftInterleaving(input, TEST_SIGNING_SECRET, true);

    expect(result.interleavingMode).toBe("ranker_a_passthrough_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.interleavedItems).toEqual([
      { rank: 1, itemId: "a1", attributedTeam: "A" },
      { rank: 2, itemId: "a2", attributedTeam: "A" },
      { rank: 3, itemId: "a3", attributedTeam: "A" },
    ]);
    expect(result.clicksA).toBe(2);
    expect(result.clicksB).toBe(0);
    expect(result.preferenceDelta).toBe(-1);
  });

  it("computes verifiable SHA-256 auditChecksum and HMAC-SHA256 interleavingSignature", () => {
    const input: RankingInterleavingInput = {
      tenantId: "tenant-gamma",
      sessionKey: "session-crypto",
      rankerA: ["item-a1", "item-a2"],
      rankerB: ["item-b1", "item-b2"],
      topK: 4,
      clickedItemIds: [],
    };

    const result = runTeamDraftInterleaving(input, TEST_SIGNING_SECRET);
    const otherSecretResult = runTeamDraftInterleaving(
      input,
      "different-signing-secret",
    );

    const canonicalPayload = JSON.stringify({
      tenantId: result.tenantId,
      sessionKey: result.sessionKey,
      interleavingMode: result.interleavingMode,
      degradedFallback: result.degradedFallback,
      interleavedItems: result.interleavedItems,
      clicksA: result.clicksA,
      clicksB: result.clicksB,
      preferenceDelta: result.preferenceDelta,
    });

    const expectedChecksum = createHash("sha256")
      .update(canonicalPayload)
      .digest("hex");
    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(canonicalPayload)
      .digest("hex");

    expect(result.clicksA).toBe(0);
    expect(result.clicksB).toBe(0);
    expect(result.preferenceDelta).toBe(0);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.interleavingSignature).toMatch(/^[a-f0-9]{64}$/);
    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.interleavingSignature).toBe(expectedSignature);
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.interleavingSignature).not.toBe(
      result.interleavingSignature,
    );
  });
});
