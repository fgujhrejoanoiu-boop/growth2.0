import { createHmac } from "node:crypto";
import {
  BanditArmSpec,
  BanditPolicyEdge,
  BanditPolicyNode,
  ContextualSlateInput,
  scoreContextualSlateBandit,
  validatePolicyDagOrThrow,
} from "back-end/src/services/growth2/r16F05BanditEngine";

const TEST_SIGNING_SECRET = "growth2-r16f05-unit-test-hmac-secret";

describe("r16F05BanditEngine", () => {
  const baseArms: readonly BanditArmSpec[] = [
    {
      armId: "arm_b",
      weights: [0.5, 0.2],
      bias: 0.1,
      uncertaintyVariance: 0.04,
    },
    {
      armId: "arm_a",
      weights: [1.0, 0.5],
      bias: 0.2,
      uncertaintyVariance: 0.01,
    },
    {
      armId: "arm_c",
      weights: [0.1, 0.1],
      bias: 0.0,
      uncertaintyVariance: 0.01,
    },
  ];

  it("ranks arms correctly using LinUCB contextual expected reward + uncertainty bonus", () => {
    const input: ContextualSlateInput = {
      experimentId: "exp-linucb-1",
      contextVector: [2.0, 1.0],
      arms: baseArms,
      slateSize: 3,
      explorationAlpha: 0.5,
    };

    const result = scoreContextualSlateBandit(input, TEST_SIGNING_SECRET);

    expect(result.fallbackApplied).toBe(false);
    expect(result.slate.map((arm) => arm.armId)).toEqual([
      "arm_a",
      "arm_b",
      "arm_c",
    ]);
    expect(result.slate[0].expectedReward).toBeCloseTo(2.7, 9);
    expect(result.slate[0].uncertaintyBonus).toBeCloseTo(0.05, 9);
    expect(result.slate[0].ucbScore).toBeCloseTo(2.75, 9);
    expect(result.slate[0].rank).toBe(1);
    expect(result.slate[1].expectedReward).toBeCloseTo(1.3, 9);
    expect(result.slate[1].uncertaintyBonus).toBeCloseTo(0.1, 9);
    expect(result.slate[1].ucbScore).toBeCloseTo(1.4, 9);
  });

  it("lifts high-uncertainty arms when explorationAlpha is large", () => {
    const input: ContextualSlateInput = {
      contextVector: [1.0, 1.0],
      arms: [
        {
          armId: "safe_arm",
          weights: [1.0, 1.0],
          bias: 0.0,
          uncertaintyVariance: 0.01,
        },
        {
          armId: "uncertain_arm",
          weights: [0.5, 0.5],
          bias: 0.0,
          uncertaintyVariance: 4.0,
        },
      ],
      slateSize: 2,
      explorationAlpha: 1.5,
    };

    const result = scoreContextualSlateBandit(input, TEST_SIGNING_SECRET);

    expect(result.slate[0].armId).toBe("uncertain_arm");
    expect(result.slate[0].uncertaintyBonus).toBeCloseTo(3.0, 9);
    expect(result.slate[0].ucbScore).toBeCloseTo(4.0, 9);
    expect(result.slate[1].armId).toBe("safe_arm");
    expect(result.slate[1].ucbScore).toBeCloseTo(2.15, 9);
  });

  it("breaks ties deterministically by armId ascending", () => {
    const input: ContextualSlateInput = {
      contextVector: [1.0],
      arms: [
        { armId: "arm_z", weights: [1.0], bias: 0.0, uncertaintyVariance: 0.0 },
        { armId: "arm_m", weights: [1.0], bias: 0.0, uncertaintyVariance: 0.0 },
        { armId: "arm_a", weights: [1.0], bias: 0.0, uncertaintyVariance: 0.0 },
      ],
      slateSize: 3,
      explorationAlpha: 0.0,
    };

    const result = scoreContextualSlateBandit(input, TEST_SIGNING_SECRET);
    expect(result.slate.map((arm) => arm.armId)).toEqual([
      "arm_a",
      "arm_m",
      "arm_z",
    ]);
  });

  it("truncates slate to slateSize and normalizes softmax propensities to sum to 1", () => {
    const input: ContextualSlateInput = {
      contextVector: [1.0, 2.0],
      arms: baseArms,
      slateSize: 2,
      explorationAlpha: 0.5,
    };

    const result = scoreContextualSlateBandit(input, TEST_SIGNING_SECRET);

    expect(result.slate).toHaveLength(2);
    expect(result.allScoredArms).toHaveLength(3);
    const slatePropensitySum = result.slate.reduce(
      (acc, arm) => acc + arm.propensity,
      0,
    );
    expect(slatePropensitySum).toBeCloseTo(1.0, 12);
    const allPropensitySum = result.allScoredArms.reduce(
      (acc, arm) => acc + arm.propensity,
      0,
    );
    expect(allPropensitySum).toBeCloseTo(1.0, 12);
  });

  it("validates a valid policy DAG and returns deterministic topological order", () => {
    const nodes: readonly BanditPolicyNode[] = [
      { nodeId: "eligibility", kind: "filter" },
      { nodeId: "scoring", kind: "linucb" },
      { nodeId: "diversity", kind: "rerank" },
      { nodeId: "sign", kind: "attest" },
    ];
    const edges: readonly BanditPolicyEdge[] = [
      { from: "eligibility", to: "scoring" },
      { from: "scoring", to: "diversity" },
      { from: "diversity", to: "sign" },
    ];

    const order = validatePolicyDagOrThrow(nodes, edges);
    expect(order).toEqual(["eligibility", "scoring", "diversity", "sign"]);

    const result = scoreContextualSlateBandit(
      {
        contextVector: [1.0, 0.5],
        arms: baseArms,
        slateSize: 2,
        explorationAlpha: 0.25,
        policyNodes: nodes,
        policyEdges: edges,
      },
      TEST_SIGNING_SECRET,
    );
    expect(result.topologicalOrder).toEqual([
      "eligibility",
      "scoring",
      "diversity",
      "sign",
    ]);
  });

  it("rejects cyclic policy DAGs with CYCLIC_DAG error", () => {
    const nodes: readonly BanditPolicyNode[] = [
      { nodeId: "n1" },
      { nodeId: "n2" },
      { nodeId: "n3" },
    ];
    const edges: readonly BanditPolicyEdge[] = [
      { from: "n1", to: "n2" },
      { from: "n2", to: "n3" },
      { from: "n3", to: "n1" },
    ];

    expect(() => validatePolicyDagOrThrow(nodes, edges)).toThrow(/CYCLIC_DAG/);
    expect(() =>
      scoreContextualSlateBandit(
        {
          contextVector: [1.0, 1.0],
          arms: baseArms,
          slateSize: 2,
          explorationAlpha: 0.2,
          policyNodes: nodes,
          policyEdges: edges,
        },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow(/CYCLIC_DAG/);
  });

  it("rejects mismatched contextVector and arm weights dimensions", () => {
    const input: ContextualSlateInput = {
      contextVector: [1.0, 2.0, 3.0],
      arms: [
        {
          armId: "bad_dim_arm",
          weights: [0.5, 0.5],
          bias: 0.0,
          uncertaintyVariance: 0.1,
        },
      ],
      slateSize: 1,
      explorationAlpha: 0.1,
    };

    expect(() =>
      scoreContextualSlateBandit(input, TEST_SIGNING_SECRET),
    ).toThrow(/DIMENSION_MISMATCH/);
  });

  it("rejects empty arms array", () => {
    const input: ContextualSlateInput = {
      contextVector: [1.0, 2.0],
      arms: [],
      slateSize: 1,
      explorationAlpha: 0.1,
    };

    expect(() =>
      scoreContextualSlateBandit(input, TEST_SIGNING_SECRET),
    ).toThrow(/EMPTY_ARMS/);
  });

  it("applies [SES-2] deterministic uniform fallback when degradedMode is true", () => {
    const input: ContextualSlateInput = {
      contextVector: [2.0, 1.0],
      arms: [
        ...baseArms,
        {
          armId: "ineligible_arm",
          weights: [10.0, 10.0],
          bias: 5.0,
          uncertaintyVariance: 1.0,
          eligible: false,
        },
      ],
      slateSize: 2,
      explorationAlpha: 0.5,
    };

    const result = scoreContextualSlateBandit(input, TEST_SIGNING_SECRET, true);

    expect(result.fallbackApplied).toBe(true);
    expect(result.slate.map((arm) => arm.armId)).toEqual(["arm_a", "arm_b"]);
    expect(result.slate[0].propensity).toBeCloseTo(0.5, 12);
    expect(result.slate[1].propensity).toBeCloseTo(0.5, 12);
    expect(result.allScoredArms).toHaveLength(3);
    for (const arm of result.allScoredArms) {
      expect(arm.propensity).toBeCloseTo(1 / 3, 12);
    }
  });

  it("produces verifiable SHA-256 policyChecksum and HMAC-SHA256 decision signature", () => {
    const input: ContextualSlateInput = {
      experimentId: "exp-hmac-verify",
      contextVector: [1.5, -0.5],
      arms: baseArms,
      slateSize: 2,
      explorationAlpha: 0.3,
    };

    const result = scoreContextualSlateBandit(input, TEST_SIGNING_SECRET);
    const repeat = scoreContextualSlateBandit(input, TEST_SIGNING_SECRET);

    expect(result.policyChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.decisionDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(result.signature).toMatch(/^[a-f0-9]{64}$/);

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.decisionDigest, "utf8")
      .digest("hex");
    expect(result.signature).toBe(expectedSignature);
    expect(result.signature).toBe(repeat.signature);
    expect(result.policyChecksum).toBe(repeat.policyChecksum);

    const differentSecretResult = scoreContextualSlateBandit(
      input,
      "other-secret",
    );
    expect(differentSecretResult.signature).not.toBe(result.signature);
  });
});
