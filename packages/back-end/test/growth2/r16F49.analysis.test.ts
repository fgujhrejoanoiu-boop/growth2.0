import {
  example as data,
  schema,
} from "back-end/src/api/growth2/features/r16F49.route";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
function compute(raw: unknown) {
  const input = schema.parse(raw);
  return runAnalysis(
    "R16-F49",
    { ...input, seed: "test-seed" },
    new AbortController().signal,
  );
}
test("R16-F49 computes the published study", async () => {
  const result = await compute(data);
  expect(result.strong).toBe(true);
  expect(result.cace).toBeCloseTo(4, 5);
  expect(result.firstStageF).toBeGreaterThan(10);
});
test("R16-F49 rejects an invalid study without a partial estimate", async () => {
  await expect(async () =>
    compute({
      ...data,
      assignments: [...data.assignments.slice(1), data.assignments[1]],
    }),
  ).rejects.toThrow();
});
test("R16-F49 rejects unknown tenant and control fields", () => {
  expect(schema.safeParse({ ...data, tenantId: "wrong" }).success).toBe(false);
  expect(schema.safeParse({ ...data, admin: true }).success).toBe(false);
});
test("zero compliance reports ITT but suppresses CACE and its interval", async () => {
  const result = await compute({
    ...data,
    observations: data.observations.map((r) => ({ ...r, exposed: 0 })),
  });
  expect(result).toMatchObject({
    strong: false,
    cace: null,
    intervalWidth: null,
    compliance: 0,
  });
  expect(result.itt).toEqual(expect.any(Number));
});
test("reordering exposure records keeps the join keyed by subject", async () => {
  expect(
    await compute({ ...data, observations: [...data.observations].reverse() }),
  ).toEqual(await compute(data));
});
