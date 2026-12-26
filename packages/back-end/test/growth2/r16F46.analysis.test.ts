import {
  example as data,
  schema,
} from "back-end/src/api/growth2/features/r16F46.route";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
function compute(raw: unknown) {
  const input = schema.parse(raw);
  return runAnalysis(
    "R16-F46",
    { ...input, seed: "test-seed", assignmentKey: "scoped-test" },
    new AbortController().signal,
  );
}
test("R16-F46 computes the published study", async () => {
  const result = await compute(data);
  expect(result.cutPercent).toBeLessThan(1);
  expect(result.assignments).toHaveLength(4);
  expect(result.assignmentVersion).toHaveLength(64);
});
test("R16-F46 rejects an invalid study without a partial estimate", async () => {
  await expect(async () =>
    compute({
      ...data,
      edges: [{ ...data.edges[0], fromClusterId: "unknown" }],
    }),
  ).rejects.toThrow();
});
test("R16-F46 rejects unknown tenant and control fields", () => {
  expect(schema.safeParse({ ...data, tenantId: "wrong" }).success).toBe(false);
  expect(schema.safeParse({ ...data, admin: true }).success).toBe(false);
});
test("permutations preserve assignment version and hide raw ids", async () => {
  const result = await compute({
    ...data,
    clusters: [...data.clusters].reverse(),
    edges: [...data.edges].reverse(),
  });
  expect(result).toEqual(await compute(data));
  for (const c of data.clusters)
    expect(JSON.stringify(result)).not.toContain(JSON.stringify(c.clusterId));
});
test("a reversed copy of an edge is not counted twice", async () => {
  const e = data.edges[0];
  await expect(
    compute({
      ...data,
      edges: [
        ...data.edges,
        { ...e, fromClusterId: e.toClusterId, toClusterId: e.fromClusterId },
      ],
    }),
  ).rejects.toThrow();
});
