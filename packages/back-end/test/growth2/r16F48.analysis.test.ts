import {
  example as data,
  schema,
} from "back-end/src/api/growth2/features/r16F48.route";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
function compute(raw: unknown) {
  const input = schema.parse(raw);
  return runAnalysis(
    "R16-F48",
    { ...input, seed: "test-seed", draftSeed: "session" },
    new AbortController().signal,
  );
}
test("R16-F48 computes the published study", async () => {
  const result = await compute(data);
  expect(result.attributedClicks).toBe(2);
  expect(result.ranking).toHaveLength(4);
  expect(result.duplicateClicks).toBe(1);
});
test("R16-F48 rejects an invalid study without a partial estimate", async () => {
  await expect(async () =>
    compute({ ...data, clicks: ["not-displayed"] }),
  ).rejects.toThrow();
});
test("R16-F48 rejects unknown tenant and control fields", () => {
  expect(schema.safeParse({ ...data, tenantId: "wrong" }).success).toBe(false);
  expect(schema.safeParse({ ...data, admin: true }).success).toBe(false);
});
test.each(["draft", "probabilistic"])(
  "%s does not condition exposures on feedback",
  async (method) => {
    const displayed = await compute({ ...data, method, clicks: [] });
    expect(displayed.attributedClicks).toBe(0);
    expect((await compute({ ...data, method })).ranking).toEqual(
      displayed.ranking,
    );
  },
);
