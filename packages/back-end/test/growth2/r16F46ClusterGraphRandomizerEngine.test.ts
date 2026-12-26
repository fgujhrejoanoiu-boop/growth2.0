import { randomizeClusterGraph as run } from "back-end/src/services/growth2/r16F46ClusterGraphRandomizerEngine";
const a = { clusterId: "east", nodeCount: 10 };
const b = { clusterId: "west", nodeCount: 25 };
const edge = { fromClusterId: "east", toClusterId: "west", weight: 4 };
const study = {
  tenantId: "org",
  experimentKey: "exp",
  clusters: [a, b],
  edges: [edge],
};
const secret = "0123456789abcdef".repeat(3);
test("stable assignments have a tenant-bound signature", () => {
  const r = run(study, secret);
  expect(r).toEqual(run(study, secret));
  expect(r.randomizationSignature).not.toBe(
    run({ ...study, tenantId: "other" }, secret).randomizationSignature,
  );
  expect(r.cupedBoostRecommended).toBe(true);
});
test("a control holdout or a graph without interactions cannot assert an SLA", () => {
  const r = run(study, secret, true);
  expect(r.spilloverSlaMet).toBe(false);
  expect(r.assignments.every((c) => c.arm === "control")).toBe(true);
  expect(run({ ...study, edges: [] }, secret).spilloverSlaMet).toBe(false);
});
test.each([
  { clusters: [a] },
  { clusters: [a, a] },
  { clusters: [a, { ...b, nodeCount: 0 }] },
  { edges: [edge, edge] },
  { edges: [{ ...edge, toClusterId: "hidden" }] },
  { edges: [{ ...edge, weight: -1 }] },
])("invalid graph is rejected %#", (patch) => {
  expect(() => run({ ...study, ...patch }, secret)).toThrow();
});
