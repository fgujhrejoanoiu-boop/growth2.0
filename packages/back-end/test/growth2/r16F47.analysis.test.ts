import {
  example as data,
  schema,
} from "back-end/src/api/growth2/features/r16F47.route";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
function compute(raw: unknown) {
  const input = schema.parse(raw);
  return runAnalysis(
    "R16-F47",
    { ...input, seed: "test-seed" },
    new AbortController().signal,
  );
}
test("R16-F47 computes the published study", async () => {
  const result = await compute(data);
  expect(result.effect).toBeCloseTo(2, 4);
  expect(result.suitable).toBe(true);
  expect(result.preRmsePercent).toBeLessThan(2);
});
test("R16-F47 rejects an invalid study without a partial estimate", async () => {
  await expect(async () =>
    compute({ ...data, pre: data.pre.slice(1) }),
  ).rejects.toThrow();
});
test("R16-F47 rejects unknown tenant and control fields", () => {
  expect(schema.safeParse({ ...data, tenantId: "wrong" }).success).toBe(false);
  expect(schema.safeParse({ ...data, admin: true }).success).toBe(false);
});
test("poor pre-fit suppresses a misleading lift", async () => {
  expect(
    await compute({
      ...data,
      pre: data.pre.map((v, i) => (i % 2 ? v * 10 : v)),
    }),
  ).toMatchObject({ suitable: false, effect: null });
});
test("reject a treated region in the donor set", async () => {
  await expect(
    compute({ ...data, treatedRegion: data.donors[0].region }),
  ).rejects.toThrow();
});
