import "./environment";
import { randomBytes } from "node:crypto";
import {
  openConfiguration,
  sealConfiguration,
  signState,
  verifyState,
} from "back-end/src/services/growth2Configuration";
import {
  requireGrowth2Secret,
  authenticateGrowth2Request,
} from "back-end/src/services/growth2AuthGuard";
import {
  validDependencies,
  growth2Features,
} from "back-end/src/api/growth2/catalog";

const previous = randomBytes(32).toString("hex");
const current = randomBytes(32).toString("hex");
const sample = { name: "Private input", parameters: { x: 1 } };
const payload = sealConfiguration(sample, "tenant", "F01", previous);
const state = {
  id: "record",
  tenantId: "tenant",
  featureId: "F01",
  status: "ACTIVE",
  name: sample.name,
  version: 1,
  payload,
};

test("overlap permits old ciphertext until the former encryption key is retired", () => {
  expect(
    openConfiguration(payload, "tenant", "F01", [current, previous]),
  ).toEqual(sample);
  expect(() => openConfiguration(payload, "tenant", "F01", [current])).toThrow(
    "unavailable",
  );
  expect(() => openConfiguration(payload, "other", "F01", [previous])).toThrow(
    "scope",
  );
  expect(() =>
    openConfiguration(
      { ...payload, ciphertext: "malformed" },
      "tenant",
      "F01",
      [previous],
    ),
  ).toThrow();
  expect(sealConfiguration(sample, "tenant", "F01", current).keyId).not.toBe(
    payload.keyId,
  );
});
test("signatures bind the tenant, feature, payload, version and status during rotation", () => {
  const record = { ...state, ...signState(state, previous) };
  expect(() => verifyState(record, [current, previous])).not.toThrow();
  expect(() => verifyState(record, [current])).toThrow("verification");
  for (const change of [
    { tenantId: "other" },
    { featureId: "F02" },
    { id: "other" },
    { name: "new" },
    { status: "ARCHIVED" },
    { version: 2 },
    { payload: {} },
  ]) {
    expect(() =>
      verifyState({ ...record, ...change }, [current, previous]),
    ).toThrow("verification");
  }
  expect(() =>
    verifyState({ ...state, ...signState(state, current) }, [current]),
  ).not.toThrow();
});
test.each([undefined, "", "dev", " ".repeat(100)])(
  "rejects absent or weak configuration keys",
  (value) => {
    expect(() => requireGrowth2Secret(value)).toThrow("32 bytes");
  },
);
test("ambiguous credentials are rejected before lookup", async () => {
  await expect(
    authenticateGrowth2Request({
      headers: { "x-api-key": "abc", authorization: "Bearer xyz" },
    }),
  ).rejects.toMatchObject({ statusCode: 401 });
});
test.each(growth2Features)(
  "contract $id rejects an empty envelope and foreign authority",
  (feature) => {
    expect(feature.schema.safeParse({}).success).toBe(false);
    expect(
      feature.schema.safeParse({ tenantId: "other", name: "bad" }).success,
    ).toBe(false);
  },
);

test("DAG validation accepts diamonds, rejects ambiguous edges, missing nodes and cycles", () => {
  const ids = ["a", "b", "c", "d"];
  const edge = (from: string, to: string) => ({ from, to });
  const diamond = [
    edge("a", "b"),
    edge("a", "c"),
    edge("b", "d"),
    edge("c", "d"),
  ];
  expect(validDependencies(ids, diamond)).toBe(true);
  expect(validDependencies([...ids, "a"], diamond)).toBe(false);
  expect(validDependencies(ids, [...diamond, diamond[0]])).toBe(false);
  expect(validDependencies(ids, [...diamond, edge("d", "a")])).toBe(false);
  expect(validDependencies(ids, [edge("x", "a")])).toBe(false);
  expect(validDependencies(ids, [edge("a", "x")])).toBe(false);
});
