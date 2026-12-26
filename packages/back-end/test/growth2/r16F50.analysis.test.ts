import {
  example as data,
  schema,
} from "back-end/src/api/growth2/features/r16F50.route";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
function compute(raw: unknown) {
  const input = schema.parse(raw);
  return runAnalysis(
    "R16-F50",
    { ...input, seed: "test-seed" },
    new AbortController().signal,
  );
}
test("R16-F50 computes the published study", async () => {
  const result = (await compute(data)) as Record<string, unknown> & {
    p95: { estimate: number };
    ratio: { estimate: number };
  };
  expect(result.rows).toBe(10000000);
  expect(result.p95.estimate).toBe(10);
  expect(result.ratio.estimate).toBeCloseTo(1.6, 4);
});
test("R16-F50 rejects an invalid study without a partial estimate", async () => {
  await expect(async () =>
    compute({ ...data, bins: [{ ...data.bins[0], frequency: 0 }] }),
  ).rejects.toThrow();
});
test("R16-F50 rejects unknown tenant and control fields", () => {
  expect(schema.safeParse({ ...data, tenantId: "wrong" }).success).toBe(false);
  expect(schema.safeParse({ ...data, admin: true }).success).toBe(false);
});
test("zero denominator leaves the quantile defined and the ratio undefined", async () => {
  expect(
    await compute({
      ...data,
      bins: data.bins.map((r) => ({ ...r, denominator: 0 })),
    }),
  ).toMatchObject({
    ratio: null,
    p99: { estimate: 10 },
    ratioStatus: "undefined denominator",
  });
});
test("perfectly correlated numerator and denominator have zero delta error", async () => {
  expect(
    await compute({
      ...data,
      bins: [
        { value: 4, denominator: 2, frequency: 100 },
        { value: 8, denominator: 4, frequency: 100 },
      ],
    }),
  ).toMatchObject({ ratio: { estimate: 2, standardError: 0 } });
});
