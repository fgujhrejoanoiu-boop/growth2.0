import { simulateOffPolicyEvaluation as run } from "back-end/src/services/growth2/r16F51OffPolicyIpsDrEngine";
const sample = {
  loggedPropensity: 0.5,
  targetPropensity: 0.5,
  reward: 2,
  predictedReward: 1,
};
const study = {
  tenantId: "org",
  policyKey: "candidate",
  propensityClip: 0.1,
  samples: [sample, { ...sample, reward: 4 }],
};
const secret = "0123456789abcdef".repeat(3);
test("on-policy evaluation recovers the sample mean and effective size", () => {
  const r = run(study, secret);
  expect(r).toMatchObject({
    snipsEstimate: 3,
    doublyRobustEstimate: 3,
    effectiveSampleSize: 2,
    degradedFallback: false,
  });
  expect(r.simulatorSignature).not.toBe(
    run({ ...study, tenantId: "other" }, secret).simulatorSignature,
  );
});
test("explicit direct-method mode reports its provenance", () => {
  expect(run(study, secret, true)).toMatchObject({
    degradedFallback: true,
    snipsEstimate: 1,
    estimatorMode: "direct_method_fallback",
  });
});
test("propensity floor caps the weight of rare actions", () => {
  const result = run(
    {
      ...study,
      samples: [{ ...sample, loggedPropensity: 0.01 }, study.samples[1]],
    },
    secret,
  );
  expect(result.snipsEstimate).toBeCloseTo(14 / 6);
});
test.each([
  { samples: [] },
  { propensityClip: NaN },
  { propensityClip: 0 },
  { samples: study.samples.map((s) => ({ ...s, targetPropensity: 0 })) },
  { samples: [sample, { ...sample, loggedPropensity: 0 }] },
  { samples: [sample, { ...sample, reward: Infinity }] },
])("invalid probabilities or missing support are rejected %#", (patch) => {
  expect(() => run({ ...study, ...patch }, secret)).toThrow();
});
