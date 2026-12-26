import {
  example as data,
  schema,
} from "back-end/src/api/growth2/features/r16F52.route";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
function compute(raw: unknown) {
  const input = schema.parse(raw);
  return runAnalysis(
    "R16-F52",
    { ...input, seed: "test-seed" },
    new AbortController().signal,
  );
}
test("R16-F52 computes the published study", async () => {
  const result = await compute(data);
  expect(result.selected).toBe("safe");
  expect(result.rejected).toEqual(["unsafe"]);
  expect(result.marginVersion).toBe("prices-7");
});
test("R16-F52 rejects an invalid study without a partial estimate", async () => {
  await expect(async () =>
    compute({ ...data, context: [1] }),
  ).rejects.toThrow();
});
test("R16-F52 rejects unknown tenant and control fields", () => {
  expect(schema.safeParse({ ...data, tenantId: "wrong" }).success).toBe(false);
  expect(schema.safeParse({ ...data, admin: true }).success).toBe(false);
});
test("the margin guard abstains when every arm fails", async () => {
  const result = await compute({
    ...data,
    arms: data.arms.map((a) => ({ ...a, margin: 0 })),
  });
  expect(result).toMatchObject({
    selected: null,
    abstained: true,
    rejected: data.arms.map((a) => a.armId),
  });
});
test("shifting the arm order cannot change the feasible winner", async () => {
  expect(
    (await compute({ ...data, arms: [...data.arms].reverse() })).selected,
  ).toEqual((await compute(data)).selected);
});
