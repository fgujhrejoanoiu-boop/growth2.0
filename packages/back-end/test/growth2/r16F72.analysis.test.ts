import {
  example as data,
  schema,
} from "back-end/src/api/growth2/features/r16F72.route";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
function compute(raw: unknown) {
  const input = schema.parse(raw);
  return runAnalysis(
    "R16-F72",
    { ...input, seed: "test-seed" },
    new AbortController().signal,
  );
}
test("R16-F72 computes the published study", async () => {
  const result = await compute(data);
  expect(result.trainingCount).toBe(4);
  expect(result.posteriorMean).toBeLessThan(0.4);
  expect(result.posteriorMean).toBeGreaterThan(0.05);
});
test("R16-F72 rejects an invalid study without a partial estimate", async () => {
  await expect(async () =>
    compute({
      ...data,
      history: [
        { ...data.history[0], experimentKey: "new" },
        ...data.history.slice(1),
      ],
    }),
  ).rejects.toThrow();
});
test("R16-F72 rejects unknown tenant and control fields", () => {
  expect(schema.safeParse({ ...data, tenantId: "wrong" }).success).toBe(false);
  expect(schema.safeParse({ ...data, admin: true }).success).toBe(false);
});
test("an unrelated surface cannot move this posterior", async () => {
  const initial = await compute(data);
  const updated = await compute({
    ...data,
    history: [
      ...data.history,
      {
        experimentKey: "other",
        surfaceKey: "home",
        variance: 0.0001,
        lift: 50,
      },
    ],
  });
  expect(updated.posteriorMean).toBe(initial.posteriorMean);
  expect(updated.trainingCount).toBe(initial.trainingCount);
});
test("an untrained surface cannot borrow a different domain's history", async () => {
  await expect(compute({ ...data, surfaceKey: "untrained" })).rejects.toThrow();
});
