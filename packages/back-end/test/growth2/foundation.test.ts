import "./environment";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import {
  destroyGrowthBookClient,
  initializeGrowthBookClient,
} from "back-end/src/services/growthbook";
import {
  sealConfiguration,
  openConfiguration,
  signState,
  verifyState,
} from "back-end/src/services/growth2Configuration";
import type { Growth2Record } from "back-end/src/services/growth2Repository";
import app from "back-end/src/app";
import { init } from "back-end/src/init";
import { getAgendaInstance } from "back-end/src/services/queueing";
import { growth2Repositories } from "back-end/src/services/growth2Repositories";
import {
  authenticateGrowth2Request,
  sha256Hex,
} from "back-end/src/services/growth2AuthGuard";
import { buildCloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import {
  consumeGrowth2Token,
  isDegraded,
  recordFailure,
  setDegraded,
} from "back-end/src/services/growth2Control";
import { growth2Features } from "back-end/src/api/growth2/catalog";
import { createGrowth2Router } from "back-end/src/api/growth2/featureRouteRegistry";
import { waitForIndexes } from "back-end/src/models/BaseModel";

jest.setTimeout(120000);
let replica: MongoMemoryReplSet | undefined;
const org = "org_growth2";
const tenantB = "org_other";
const apiKey = () => "secret_" + randomBytes(24).toString("hex");
const admin = apiKey(),
  other = apiKey(),
  viewer = apiKey(),
  revoked = apiKey(),
  expired = apiKey(),
  publicKey = apiKey();
const route = "/api/v2/growth2_0/llm-evals/configurations";
const auth = (token = admin) => ({ Authorization: "Bearer " + token });
const body = {
  name: "Evaluation",
  experimentKey: "exp",
  arms: ["A", "B"].map((armId) => ({
    armId,
    promptTemplate: "Compare",
    modelName: "test",
    scores: [1],
    tokenUsage: 1,
  })),
};
const make = () =>
  request(app)
    .post(route)
    .set(auth())
    .set("Idempotency-Key", "http-idempotency")
    .send(body);

beforeAll(async () => {
  let uri = process.env.GROWTH2_TEST_MONGO_URL;
  if (!uri) {
    replica = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: "wiredTiger" },
      instanceOpts: [{ args: ["--nounixsocket"] }],
    });
    uri = replica.getUri();
  }
  const dbUri = new URL(uri);
  dbUri.pathname = "/growth2_test_" + randomBytes(10).toString("hex");
  process.env.MONGO_URL = dbUri.toString();
  mongoose.set("strictQuery", true);
  await init();
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.init()),
  );
  await mongoose.connection.collection("organizations").insertMany(
    [org, tenantB].map((id) => ({
      id,
      name: id,
      url: "",
      ownerEmail: "test@example.org",
      members: [{ id: "member", role: "admin", dateCreated: new Date() }],
      dateCreated: new Date(),
    })),
  );
  await mongoose.connection.collection("apikeys").insertMany(
    [admin, other, viewer, revoked, expired, publicKey].map((key) => ({
      key,
      id: "key_" + randomUUID(),
      role: key === viewer ? "readonly" : "admin",
      dateCreated: new Date(),
      secret: key !== publicKey,
      organization: key === other ? tenantB : org,
      disabled: key === revoked,
      ...(key === expired ? { expiresAt: new Date(0) } : {}),
    })),
  );
});
test("reports process liveness and database readiness without exposing metadata", async () => {
  for (const path of ["/healthcheck", "/healthz"]) {
    const response = await request(app).get(path).expect(200);
    expect(response.body).toEqual({ status: 200, healthy: true });
    if (path === "/healthz")
      expect(response.headers["cache-control"]).toBe("no-store");
  }
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await waitForIndexes();
    await getAgendaInstance().stop();
    await initializeGrowthBookClient();
    destroyGrowthBookClient();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
  await replica?.stop();
});

test("lookup requires a secret key and current membership even after token issuance", async () => {
  const key = apiKey();
  const keys = mongoose.connection.collection("apikeys");
  const hash = sha256Hex(key);
  await keys.insertOne({
    key: hash,
    id: "key_hash",
    role: "admin",
    secret: true,
    organization: org,
    userId: "member",
  });
  const verify = () =>
    authenticateGrowth2Request(
      { headers: { "x-api-key": key } },
      { requiredRole: "admin" },
    );
  await expect(verify()).resolves.toMatchObject({
    tenantId: org,
    actorId: "member",
  });
  await keys.updateOne({ key: hash }, { $set: { userId: "removed" } });
  await expect(verify()).rejects.toMatchObject({ statusCode: 403 });
  await keys.updateOne({ key: hash }, { $set: { secret: false } });
  await expect(verify()).rejects.toMatchObject({ statusCode: 401 });
});

test("the native REST middleware rejects missing, disabled, expired, public and forged access", async () => {
  await request(app)
    .get(route)
    .set("x-actor-roles", "admin")
    .expect(401)
    .expect("Cache-Control", "no-store");
  for (const token of [publicKey, revoked, expired, apiKey()]) {
    const response = await request(app).get(route).set(auth(token));
    expect([400, 401, 403]).toContain(response.status);
    expect(response.headers["cache-control"]).toBe("no-store");
  }
  await request(app)
    .get(route)
    .set(auth())
    .set("x-tenant-id", tenantB)
    .expect(403);
  await request(app)
    .post(route)
    .set(auth(viewer))
    .set("x-actor-roles", "admin")
    .send(body)
    .expect(403);
  await request(app).post(route).set(auth()).send(body).expect(400);
  await request(app)
    .post(route)
    .set(auth())
    .set("Idempotency-Key", "invalid")
    .send({ ...body, tenantId: tenantB })
    .expect(400);
});

test("80 unique contracts and aliases are registered and unknown modules fail at startup", async () => {
  const result = await request(app)
    .get("/api/v2/growth2_0")
    .set(auth())
    .expect(200);
  expect(result.body.features).toHaveLength(80);
  expect(new Set(growth2Features.map((f) => f.id)).size).toBe(80);
  expect(() => createGrowth2Router([{ id: "R16-F81", router: app }])).toThrow(
    "Unknown",
  );
  expect(() =>
    createGrowth2Router([
      { id: "R16-F01", router: app },
      { id: "R16-F01", router: app },
    ]),
  ).toThrow("repeated");
  await request(app)
    .get("/api/v2/growth2/pricing-paywall-kit/configurations")
    .set(auth())
    .expect(200);
  await request(app)
    .get("/api/v2/growth2_0/does-not-exist")
    .set(auth())
    .expect(404);
});

test("racing HTTP creates, scoped reads, stale archive and delete, soft deletion and non-resurrection", async () => {
  const results = await Promise.all([make(), make(), make(), make()]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 201]);
  const id = results[0].body.record.id;
  const url = route + "/" + id;
  await request(app)
    .post(route)
    .set(auth())
    .set("Idempotency-Key", "http-idempotency")
    .send({ ...body, name: "other" })
    .expect(409);
  await request(app).get(url).set(auth(other)).expect(404);
  await request(app).get(url).set(auth(viewer)).expect(403);
  const fetched = await request(app)
    .get(url.replace("llm-evals", "llm-prompt-agent-multi-arm-evals"))
    .set(auth())
    .expect(200);
  expect(fetched.body.configuration).toEqual(body);
  const event = await request(app)
    .get(url + "/events")
    .set(auth())
    .expect(200)
    .expect("Content-Type", /text\/event-stream/);
  expect(event.text).toContain("event: configuration");
  expect(event.text).not.toContain("Compare");
  await request(app)
    .get(url + "/events")
    .set(auth(other))
    .expect(404);
  await request(app)
    .get(url + "/events")
    .set(auth())
    .set("Last-Event-ID", "2")
    .expect(409);
  const db = mongoose.connection;
  const record = await db.collection("growth2_batch1_records").findOne({ id });
  expect(JSON.stringify(record)).not.toContain("Compare");
  const archive = () =>
    request(app)
      .patch(url)
      .set(auth())
      .send({ expectedVersion: 1, status: "ARCHIVED" });
  expect(
    (await Promise.all([archive(), archive()])).map((r) => r.status).sort(),
  ).toEqual([200, 409]);
  await request(app)
    .delete(url)
    .set(auth())
    .send({ expectedVersion: 1 })
    .expect(409);
  await request(app)
    .delete(url)
    .set(auth())
    .send({ expectedVersion: 2 })
    .expect(200);
  await request(app).get(url).set(auth()).expect(404);
  await make().expect(409);
  expect(
    await db
      .collection("growth2_batch1_cloudevents")
      .countDocuments({ recordId: id }),
  ).toBe(0);
  expect(
    await db
      .collection("growth2_batch1_usage_ledger")
      .countDocuments({ recordId: id }),
  ).toBe(1);
});

test("configuration endpoints exclude engine results and rotate both keys on an authenticated edit", async () => {
  const id = "cfg_" + randomUUID();
  const featureId = "R16-F01";
  const payload = sealConfiguration(
    body,
    org,
    featureId,
    process.env.GROWTH2_PREVIOUS_ENCRYPTION_KEY,
  );
  const state = {
    id,
    tenantId: org,
    featureId,
    name: body.name,
    status: "ACTIVE" as const,
    version: 1,
    payload,
  };
  const records = mongoose.connection.collection<Growth2Record>(
    "growth2_batch1_records",
  );
  const fixture = {
    ...state,
    ...signState(state, process.env.GROWTH2_PREVIOUS_SIGNING_SECRET),
    result: { kind: "configuration" },
    createdAt: new Date(),
    updatedAt: new Date(),
    createdBy: "operator",
    serverLatencyMs: 0,
    deletedAt: null,
    idempotencyKey: randomUUID(),
  };
  const engineId = "run_" + randomUUID();
  await records.insertMany([
    fixture,
    {
      ...fixture,
      id: engineId,
      idempotencyKey: randomUUID(),
      result: { kind: "execution" },
    },
  ]);
  const list = await request(app).get(route).set(auth()).expect(200);
  expect(list.body.records.map((row: { id: string }) => row.id)).toEqual([id]);
  await request(app)
    .get(route + "/" + engineId)
    .set(auth())
    .expect(404);
  await request(app)
    .delete(route + "/" + engineId)
    .set(auth())
    .send({ expectedVersion: 1 })
    .expect(404);
  const url = route + "/" + id;
  const old = await request(app).get(url).set(auth()).expect(200);
  expect(old.body.configuration).toEqual(body);
  await request(app)
    .patch(url)
    .set(auth())
    .send({ expectedVersion: 1, status: "ACTIVE" })
    .expect(200);
  const current = await records.findOne({ id });
  if (!current) throw Error("Lost configuration");
  expect(current.payload.keyId).not.toEqual(payload.keyId);
  expect(
    openConfiguration(current.payload, org, featureId, [
      process.env.ENCRYPTION_KEY,
    ]),
  ).toEqual(body);
  verifyState(current, [process.env.GROWTH2_SIGNING_SECRET]);
  await records.updateOne({ id }, { $set: { name: "modified" } });
  await request(app).get(url).set(auth()).expect(503);
  await request(app)
    .delete(url)
    .set(auth())
    .send({ expectedVersion: 2 })
    .expect(503);
});

test.each(
  growth2Repositories.map((repo, index) => ({ repo, batch: index + 1 })),
)(
  "batch $batch rolls back the entire write on event failure and preserves committed usage",
  async ({ repo, batch }) => {
    const tenantId = "rollback",
      featureId = growth2Features[(batch - 1) * 5].id;
    const cloudEvent = buildCloudEventEnvelope({
      tenantId,
      featureId,
      eventType: "record.created",
      subject: "subject",
      data: { action: "test" },
    });
    const input = {
      tenantId,
      featureId,
      name: "Metered",
      status: "ACTIVE" as const,
      idempotencyKey: "once",
      payload: { a: 1 },
      result: { ok: true },
      createdBy: "member",
      serverLatencyMs: 3,
      unitsConsumed: 5,
      cloudEvent,
      auditChecksum: sha256Hex("a"),
      decisionHmac: sha256Hex("b"),
    };
    for (const invalidEvent of [
      { ...cloudEvent, source: "/growth2_0/unknown" },
      { ...cloudEvent, data: { featureId: "R16-F99" } },
    ]) {
      await expect(
        repo.createWithIdempotency({ ...input, cloudEvent: invalidEvent }),
      ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_EVENT_SCOPE" });
    }
    await expect(
      repo.createWithIdempotency({
        ...input,
        cloudEvent: { ...cloudEvent, tenantid: tenantB },
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(await repo.listActive(tenantId, featureId)).toHaveLength(0);
    expect(await repo.getTotalUnitsConsumed(tenantId, featureId)).toBe(0);
    const [first, second] = await Promise.all([
      repo.createWithIdempotency(input),
      repo.createWithIdempotency(input),
    ]);
    expect(first.record.id).toBe(second.record.id);
    expect(first.idempotentReplay).not.toEqual(second.idempotentReplay);
    await expect(
      repo.createWithIdempotency({ ...input, idempotencyKey: "fails" }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(await repo.listActive(tenantId, featureId)).toHaveLength(1);
    expect(await repo.getTenantUsageSummary(tenantId, featureId)).toEqual({
      totalUnitsConsumed: 5,
      ledgerEntries: 1,
    });
    const id = first.record.id;
    await expect(
      repo.softDeleteCascade(tenantB, featureId, id, 1),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(
      (await repo.softDeleteCascade(tenantId, featureId, id, 1)).eventsPurged,
    ).toBe(1);
    expect(await repo.getTotalUnitsConsumed(tenantId, featureId)).toBe(5);
    await expect(repo.createWithIdempotency(input)).rejects.toMatchObject({
      statusCode: 409,
    });
  },
);

test("durable manual and automatic degradation and throttling are scoped", async () => {
  const f = "R16-F07";
  await setDegraded(tenantB, f, true);
  expect(await isDegraded(tenantB, f)).toBe(true);
  await setDegraded(tenantB, f, false);
  for (let i = 0; i < 5; i++) await recordFailure(tenantB, f);
  expect(await isDegraded(tenantB, f)).toBe(true);
  expect(await isDegraded(tenantB, f, Date.now() + 31000)).toBe(false);
  expect(await isDegraded(org, f)).toBe(false);
  await mongoose.connection
    .collection<{ _id: string }>("growth2_controls")
    .insertOne({
      _id: JSON.stringify(["blocked", "*"]),
      tokens: 0,
      lastRefill: Date.now() + 10000,
    });
  await expect(consumeGrowth2Token("blocked")).rejects.toMatchObject({
    statusCode: 429,
  });
  await consumeGrowth2Token("available");
});

test.each(growth2Features)(
  "HTTP $id saves its console example, rejects invalid inputs and enforces tenant boundaries",
  async (feature) => {
    const bucket = mongoose.connection.collection<{ _id: string }>(
      "growth2_controls",
    );
    const orgKey = JSON.stringify([org, "*"]);
    await bucket.deleteMany({
      _id: { $in: [orgKey, JSON.stringify([tenantB, "*"])] },
    });
    const url = "/api/v2/growth2_0/" + feature.slug + "/configurations";
    const fixtures = readFileSync(
      path.resolve(
        __dirname,
        "../../../front-end/components/Growth2/examples/batch-" +
          feature.batch +
          ".json",
      ),
      "utf8",
    );
    const example = JSON.parse(fixtures, (key, value) =>
      key === "tenantId" ? org : value,
    )[feature.id];
    const token = randomUUID();
    const post = (input: object) =>
      request(app)
        .post(url)
        .set(auth())
        .set("Idempotency-Key", token)
        .send(input);
    await request(app).get(url).expect(401);
    await post({ ...example, tenantId: tenantB }).expect(400);
    if (feature.id === "R16-F09" || feature.id === "R16-F14")
      await post(JSON.parse(fixtures)[feature.id]).expect(403);
    if (feature.id === "R16-F18")
      await post({ ...example, plaintext: "private" }).expect(400);
    if (feature.id === "R16-F60")
      await post({ ...example, candidateAttributeValue: "private" }).expect(
        400,
      );
    if (feature.id === "R16-F66")
      await post({
        ...example,
        nodes: [{ flagKey: "a", serviceName: "s", dependsOn: ["a"] }],
      }).expect(400);
    const created = await post(example).expect(201);
    expect(created.body.record.featureId).toBe(feature.id);
    await post(example).expect(200);
    const target = url + "/" + created.body.record.id;
    await request(app).get(target).set(auth(other)).expect(404);
    await request(app).get(target).set(auth(viewer)).expect(403);
    for (const alias of feature.aliases) {
      await request(app)
        .get(
          "/api/v2/growth2/" +
            alias +
            "/configurations/" +
            created.body.record.id,
        )
        .set(auth())
        .expect(200);
    }
    await request(app)
      .patch(target)
      .set(auth())
      .send({ expectedVersion: 2, status: "ARCHIVED" })
      .expect(409);
    await request(app)
      .delete(target)
      .set(auth())
      .send({ expectedVersion: 1 })
      .expect(200);
    await bucket.updateOne(
      { _id: orgKey },
      { $set: { tokens: 0, lastRefill: Date.now() + 10000 } },
      { upsert: true },
    );
    await request(app)
      .get(url)
      .set(auth())
      .expect(429)
      .expect("Retry-After", "1");
    await bucket.deleteOne({ _id: orgKey });
  },
);

const installedAnalyses = readdirSync(__dirname)
  .filter((name) => /^r16F\d{2}\.analysis\.test\.ts$/.test(name))
  .map((name) => {
    const id = "R16-F" + name.slice(4, 6);
    const feature = growth2Features.find((f) => f.id === id);
    if (!feature) throw new Error("Unknown installed feature");
    return feature;
  });
test.each(installedAnalyses)(
  "executes $id with signed atomic replay, isolated history and version checks",
  async (feature) => {
    const db = mongoose.connection;
    const prefix = "growth2_batch" + feature.batch;
    const controls = db.collection<{ _id: string }>("growth2_controls");
    const bucket = JSON.stringify([org, "*"]);
    await controls.deleteMany({
      _id: { $in: [bucket, JSON.stringify([tenantB, "*"])] },
    });
    const url = "/api/v2/growth2_0/" + feature.slug + "/execute";
    const alias =
      "/api/v2/growth2/" + (feature.aliases[0] ?? feature.slug) + "/execute";
    const token = randomUUID();
    const send = (input: object, who = admin, target = url) =>
      request(app)
        .post(target)
        .set(auth(who))
        .set("Idempotency-Key", token)
        .send(input);
    await request(app).get(url).expect(401);
    const initial = await request(app).get(alias).set(auth()).expect(200);
    const data = initial.body.example;
    expect(initial.body.total).toBe(0);
    await send(data, viewer).expect(403);
    await send(data, revoked).expect(401);
    await send({ ...data, tenantId: tenantB }).expect(400);
    await request(app).post(url).set(auth()).send(data).expect(400);
    await send(data).set("x-tenant-id", tenantB).expect(403);
    const pause = "/api/v2/growth2_0/" + feature.slug + "/degraded-mode";
    await request(app)
      .put(pause)
      .set(auth())
      .send({ degraded: true })
      .expect(200);
    await send(data).expect(503);
    await request(app)
      .put(pause)
      .set(auth())
      .send({ degraded: false })
      .expect(200);
    const replies = await Promise.all([send(data), send(data, admin, alias)]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 201]);
    const run = replies[0].body.run;
    expect(replies[1].body.run).toEqual(run);
    expect(run.output).toEqual(expect.any(Object));
    expect(run.version).toBe(1);
    await send({ ...data, name: "Changed study" }).expect(409);
    const target = alias + "/" + run.id;
    await request(app).get(target).set(auth(other)).expect(404);
    await request(app).get(target).set(auth(viewer)).expect(403);
    const read = await request(app).get(target).set(auth()).expect(200);
    expect(read.body.run).toEqual(run);
    expect(read.headers["cache-control"]).toBe("no-store");
    const stream = await request(app)
      .get(target + "/events")
      .set(auth())
      .expect(200);
    expect(stream.text).toContain("event: analysis");
    expect(stream.text).not.toContain("output");
    const row = await db
      .collection(prefix + "_records")
      .findOne({ id: run.id });
    expect(row?.result).toEqual({ kind: "execution" });
    expect(row?.payload.ciphertext).toBeTruthy();
    const scope = { tenantId: org, recordId: run.id };
    const ledger = db.collection(prefix + "_usage_ledger");
    const events = db.collection(prefix + "_cloudevents");
    expect(await ledger.countDocuments(scope)).toBe(1);
    expect(await ledger.countDocuments({ ...scope, unitsConsumed: 1 })).toBe(1);
    expect(await events.countDocuments(scope)).toBe(1);
    const detail = await request(app).get(alias).set(auth()).expect(200);
    expect(detail.body.total).toBe(1);
    const update = (expectedVersion: number, status: string) =>
      request(app).patch(target).set(auth()).send({ expectedVersion, status });
    await update(2, "ARCHIVED").expect(409);
    await update(1, "ARCHIVED").expect(200);
    await update(2, "ACTIVE").expect(200);
    await request(app)
      .delete(target)
      .set(auth())
      .send({ expectedVersion: 1 })
      .expect(409);
    await request(app)
      .delete(target)
      .set(auth())
      .send({ expectedVersion: 3 })
      .expect(200);
    await request(app).get(target).set(auth()).expect(404);
    await send(data).expect(409);
    expect(await ledger.countDocuments(scope)).toBe(1);
    expect(await events.countDocuments(scope)).toBe(0);
    await controls.updateOne(
      { _id: bucket },
      { $set: { tokens: 0, lastRefill: Date.now() + 10000 } },
      { upsert: true },
    );
    await send(data).expect(429);
    await controls.deleteOne({ _id: bucket });
  },
);
