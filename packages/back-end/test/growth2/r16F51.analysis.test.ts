import {
  example as data,
  schema,
} from "back-end/src/api/growth2/features/r16F51.route";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
function compute(raw: unknown) {
  const input = schema.parse(raw);
  return runAnalysis(
    "R16-F51",
    { ...input, seed: "test-seed" },
    new AbortController().signal,
  );
}
test("R16-F51 computes the published study", async () => {
  const result = await compute(data);
  expect(result.clipped).toBe(1);
  expect(result.snips).toBeCloseTo(2 / 3);
  expect(result.doublyRobust).toBeCloseTo(0.3 + 1.25 / 3);
});
test("R16-F51 rejects an invalid study without a partial estimate", async () => {
  await expect(async () =>
    compute({
      ...data,
      samples: [{ ...data.samples[0], loggedPropensity: 0 }, data.samples[1]],
    }),
  ).rejects.toThrow();
});
test("R16-F51 rejects unknown tenant and control fields", () => {
  expect(schema.safeParse({ ...data, tenantId: "wrong" }).success).toBe(false);
  expect(schema.safeParse({ ...data, admin: true }).success).toBe(false);
});
test("a target outside the observed support cannot be evaluated", async () => {
  await expect(
    compute({
      ...data,
      samples: data.samples.map((r) => ({ ...r, targetPropensity: 0 })),
    }),
  ).rejects.toThrow(/overlap/);
});
test("DR uses the expectation under the target policy, without changing IPS", async () => {
  const original = await compute(data);
  const updated = await compute({
    ...data,
    samples: data.samples.map((r) => ({
      ...r,
      targetPrediction: r.targetPrediction + 0.1,
    })),
  });
  expect(updated.ips).toEqual(original.ips);
  expect(
    Number(updated.doublyRobust) - Number(original.doublyRobust),
  ).toBeCloseTo(0.1);
});
