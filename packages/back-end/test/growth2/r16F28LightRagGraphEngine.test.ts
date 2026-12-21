import { createHmac } from "node:crypto";
import {
  executeLightRagMultiHopQuery,
  type LightRagGraphInput,
} from "../../src/services/growth2/r16F28LightRagGraphEngine";

const TEST_SIGNING_SECRET = "test-lightrag-hmac-secret-key";

describe("r16F28LightRagGraphEngine", () => {
  it("discovers 1-hop and 2-hop entities with decayed scores sorted descending then by entityId", () => {
    const input: LightRagGraphInput = {
      tenantId: "tenant-alpha",
      queryText: "How does checkout conversion affect retention?",
      seedEntityIds: ["exp_checkout"],
      maxHops: 2,
      edges: [
        {
          source: "exp_checkout",
          target: "metric_conversion",
          relation: "MEASURES",
          weight: 0.9,
        },
        {
          source: "exp_checkout",
          target: "feature_one_click",
          relation: "TESTS",
          weight: 0.8,
        },
        {
          source: "metric_conversion",
          target: "metric_retention",
          relation: "CORRELATES_WITH",
          weight: 1.0,
        },
        {
          source: "feature_one_click",
          target: "segment_mobile",
          relation: "TARGETS",
          weight: 1.0,
        },
        {
          source: "metric_retention",
          target: "kpi_ltv",
          relation: "DRIVES",
          weight: 1.0,
        },
      ],
    };

    const result = executeLightRagMultiHopQuery(input, TEST_SIGNING_SECRET);

    expect(result.tenantId).toBe("tenant-alpha");
    expect(result.queryText).toBe(input.queryText);
    expect(result.effectiveMaxHops).toBe(2);
    expect(result.degradedFallback).toBe(false);
    expect(result.cyclesAvoided).toBe(0);
    expect(result.facts).toEqual([
      {
        entityId: "metric_conversion",
        hop: 1,
        score: 0.9,
        viaRelation: "MEASURES",
      },
      {
        entityId: "feature_one_click",
        hop: 1,
        score: 0.8,
        viaRelation: "TESTS",
      },
      {
        entityId: "metric_retention",
        hop: 2,
        score: 0.5,
        viaRelation: "CORRELATES_WITH",
      },
      {
        entityId: "segment_mobile",
        hop: 2,
        score: 0.5,
        viaRelation: "TARGETS",
      },
    ]);
  });

  it("handles cycles cleanly and increments cyclesAvoided", () => {
    const input: LightRagGraphInput = {
      tenantId: "tenant-cycle",
      queryText: "Cyclic dependency lookup",
      seedEntityIds: ["A"],
      maxHops: 3,
      edges: [
        { source: "A", target: "B", relation: "LINKS_TO", weight: 0.8 },
        { source: "B", target: "C", relation: "LINKS_TO", weight: 0.6 },
        { source: "C", target: "A", relation: "BACK_TO", weight: 0.7 },
        { source: "C", target: "B", relation: "BACK_TO", weight: 0.5 },
      ],
    };

    const result = executeLightRagMultiHopQuery(input, TEST_SIGNING_SECRET);

    expect(result.cyclesAvoided).toBe(2);
    expect(result.facts).toEqual([
      { entityId: "B", hop: 1, score: 0.8, viaRelation: "LINKS_TO" },
      { entityId: "C", hop: 2, score: 0.3, viaRelation: "LINKS_TO" },
    ]);
  });

  it("clamps effectiveMaxHops to 1 and sets degradedFallback in degraded mode", () => {
    const input: LightRagGraphInput = {
      tenantId: "tenant-degraded",
      queryText: "Fallback enrichment",
      seedEntityIds: ["seed_1"],
      maxHops: 3,
      edges: [
        { source: "seed_1", target: "hop_1", relation: "R1", weight: 0.9 },
        { source: "hop_1", target: "hop_2", relation: "R2", weight: 0.9 },
        { source: "hop_2", target: "hop_3", relation: "R3", weight: 0.9 },
      ],
    };

    const result = executeLightRagMultiHopQuery(
      input,
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.degradedFallback).toBe(true);
    expect(result.effectiveMaxHops).toBe(1);
    expect(result.facts).toEqual([
      { entityId: "hop_1", hop: 1, score: 0.9, viaRelation: "R1" },
    ]);
  });

  it("throws an error containing 'Invalid seedEntityIds' when seedEntityIds is empty", () => {
    const input: LightRagGraphInput = {
      tenantId: "tenant-empty",
      queryText: "Empty seeds",
      seedEntityIds: [],
      edges: [],
    };

    expect(() =>
      executeLightRagMultiHopQuery(input, TEST_SIGNING_SECRET),
    ).toThrow("Invalid seedEntityIds");
  });

  it("produces verifiable SHA-256 auditChecksum and HMAC-SHA256 graphSignature", () => {
    const input: LightRagGraphInput = {
      tenantId: "tenant-crypto",
      queryText: "Verify integrity signature",
      seedEntityIds: ["node_a"],
      edges: [
        { source: "node_a", target: "node_b", relation: "REL", weight: 0.75 },
      ],
    };

    const result = executeLightRagMultiHopQuery(input, TEST_SIGNING_SECRET);
    const otherSecretResult = executeLightRagMultiHopQuery(
      input,
      "different-secret-key",
    );

    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.graphSignature).toMatch(/^[a-f0-9]{64}$/);

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum, "utf8")
      .digest("hex");

    expect(result.graphSignature).toBe(expectedSignature);
    expect(otherSecretResult.auditChecksum).toBe(result.auditChecksum);
    expect(otherSecretResult.graphSignature).not.toBe(result.graphSignature);
  });
});
