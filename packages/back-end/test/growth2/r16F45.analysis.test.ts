import {
  example as data,
  schema,
} from "back-end/src/api/growth2/features/r16F45.route";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
function compute(raw: unknown) {
  const input = schema.parse(raw);
  return runAnalysis(
    "R16-F45",
    { ...input, seed: "test-seed" },
    new AbortController().signal,
  );
}
test("R16-F45 computes the published study", async () => {
  const result = await compute(data);
  expect(result.effect).toBeCloseTo(2, 4);
  expect(result.n).toBe(24);
  expect(JSON.stringify(result)).not.toContain("covariates");
});
test("R16-F45 rejects an invalid study without a partial estimate", async () => {
  await expect(async () =>
    compute({
      ...data,
      observations: [data.observations[0], ...data.observations.slice(0, -1)],
    }),
  ).rejects.toThrow();
});
test("R16-F45 rejects unknown tenant and control fields", () => {
  expect(schema.safeParse({ ...data, tenantId: "wrong" }).success).toBe(false);
  expect(schema.safeParse({ ...data, admin: true }).success).toBe(false);
});
test("covariates predicting treatment perfectly cannot identify a lift", async () => {
  await expect(
    compute({
      ...data,
      observations: data.observations.map((r) => ({
        ...r,
        covariates: [r.treatment],
      })),
    }),
  ).rejects.toThrow(/residual/);
});
test("on the same split, row order does not change the effect", async () => {
  expect(
    await compute({ ...data, observations: [...data.observations].reverse() }),
  ).toEqual(await compute(data));
});
