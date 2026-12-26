import {
  example as data,
  schema,
} from "back-end/src/api/growth2/features/r16F53.route";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
function compute(raw: unknown) {
  const input = schema.parse(raw);
  return runAnalysis(
    "R16-F53",
    { ...input, seed: "test-seed" },
    new AbortController().signal,
  );
}
test("R16-F53 computes the published study", async () => {
  const result = await compute(data);
  expect(result.observedRevenue).toBe(30);
  expect(result.lateConversions).toBe(1);
  expect(result.events).toBe(2);
  expect(result.kaplanMeier).toBeCloseTo(0.4);
});
test("R16-F53 rejects an invalid study without a partial estimate", async () => {
  await expect(async () =>
    compute({ ...data, accounts: [data.accounts[0], data.accounts[0]] }),
  ).rejects.toThrow();
});
test("R16-F53 rejects unknown tenant and control fields", () => {
  expect(schema.safeParse({ ...data, tenantId: "wrong" }).success).toBe(false);
  expect(schema.safeParse({ ...data, admin: true }).success).toBe(false);
});
test("a fully censored cohort has no identifiable Weibull projection", async () => {
  expect(
    await compute({
      ...data,
      accounts: data.accounts.map((r) => ({
        ...r,
        converted: false,
        value: 0,
      })),
    }),
  ).toMatchObject({
    events: 0,
    weibull: null,
    projectedRevenue: null,
    kaplanMeier: 0,
  });
});
test("a conversion outside the frozen window cannot change reward", async () => {
  expect(
    await compute({
      ...data,
      accounts: data.accounts.map((r) =>
        r.days > data.horizonDays ? { ...r, value: 8000 } : r,
      ),
    }),
  ).toEqual(await compute(data));
});
