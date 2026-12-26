import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { readdirSync } from "node:fs";
import path from "node:path";
import {
  Router,
  Request,
  RequestHandler,
  Response,
  NextFunction,
} from "express";
import { z } from "zod";
import type { ApiRequestLocals } from "back-end/types/api";
import { logger } from "back-end/src/util/logger";
import {
  growth2Identity,
  handleGrowth2AuthError,
  sendGrowth2Json,
} from "back-end/src/services/growth2AuthGuard";
import { growth2Repositories } from "back-end/src/services/growth2Repositories";
import type { Growth2Record } from "back-end/src/services/growth2Repository";
import {
  sealConfiguration,
  openConfiguration,
  signState,
  verifyState,
} from "back-end/src/services/growth2Configuration";
import {
  consumeGrowth2Token,
  setDegraded,
  isDegraded,
  recordFailure,
} from "back-end/src/services/growth2Control";
import {
  Growth2DomainError,
  buildCloudEventEnvelope,
  computeSha256Hex,
} from "back-end/src/services/growth2ProdRuntime";
import { growth2Features, Growth2Feature } from "./catalog";

export const growth2Headers: RequestHandler = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!req.get("authorization"))
    return sendGrowth2Json(res, 401, {
      code: "UNAUTHENTICATED",
      message: "Authorization is required.",
    });
  next();
};

const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const command = z
  .object({
    expectedVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
const page = z
  .object({ offset: z.coerce.number().int().min(0).max(100000).optional() })
  .strict();
const update = command.extend({ status: z.enum(["ACTIVE", "ARCHIVED"]) });
const mode = z.object({ degraded: z.boolean() }).strict();
const key = z.string().regex(/^[a-zA-Z0-9._:-]{1,128}$/);

export type FeatureModule = {
  id: string;
  router: RequestHandler;
  kind?: "analysis";
};
export function discoverFeatureRoutes(
  directory = path.join(__dirname, "features"),
): FeatureModule[] {
  let names: string[];
  try {
    names = readdirSync(directory);
  } catch (error) {
    // Native filesystem errors may come from a different VM context.
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    )
      return [];
    throw error;
  }
  return names
    .filter((name) => /^r16F\d{2}\.route\.(js|ts)$/.test(name))
    .sort()
    .map((name) => {
      const feature: FeatureModule = createRequire(__filename)(
        path.join(directory, name),
      ).default;
      if (
        !feature ||
        feature.id !== "R16-F" + name.slice(4, 6) ||
        typeof feature.router !== "function"
      )
        throw new Error("Invalid Growth2 feature module " + name);
      return feature;
    });
}

function summary(record: Growth2Record) {
  verifyState(record);
  const { id, name, status, featureId, version, createdAt, updatedAt } = record;
  return { id, name, status, featureId, version, createdAt, updatedAt };
}

export function fail(error: unknown, res: Response, next: NextFunction) {
  if (res.headersSent) return next(error);
  if (handleGrowth2AuthError(error, res)) return;
  if (error instanceof z.ZodError) {
    return sendGrowth2Json(res, 400, {
      code: "INVALID_INPUT",
      message:
        "Invalid " +
        (error.issues[0]?.path.join(".") || "request") +
        ". Check the fields and try again.",
    });
  }
  if (error instanceof Growth2DomainError) {
    if (error.statusCode === 429) res.set("Retry-After", "1");
    return sendGrowth2Json(res, error.statusCode, {
      code: error.code,
      message: error.message,
    });
  }
  const correlationId = randomUUID();
  logger.error(
    { correlationId, kind: error instanceof Error ? error.name : "unknown" },
    "Growth2 request failed",
  );
  sendGrowth2Json(res, 503, {
    code: "STORAGE_UNAVAILABLE",
    message: "Could not complete the operation.",
    correlationId,
    retryable: true,
  });
}

type Identity = ReturnType<typeof growth2Identity>;
type Action = (req: Request, res: Response, actor: Identity) => Promise<void>;
function guarded(
  access: "read" | "write" | "admin",
  action: Action,
): RequestHandler {
  return (req, res, next) => {
    res.set("Cache-Control", "no-store");
    void (async () => {
      const actor = growth2Identity(req as Request & ApiRequestLocals, access);
      await consumeGrowth2Token(actor.tenantId);
      await action(req, res, actor);
    })().catch((error) => fail(error, res, next));
  };
}

function featureRouter(feature: Growth2Feature, extension?: FeatureModule) {
  const router = Router();
  const repo = growth2Repositories[feature.batch - 1];
  const featureId = feature.id;
  const event = (
    tenantId: string,
    id: string,
    action: string,
    version: number,
  ) =>
    buildCloudEventEnvelope({
      tenantId,
      featureId,
      eventType:
        "com.strataiq.r16." +
        feature.slug.replace(/-/g, "_") +
        ".configuration." +
        action +
        ".v1",
      subject: id,
      data: { featureId, version },
    });
  const find = async (tenantId: string, id: string) => {
    const row = await repo.findActiveById(
      tenantId,
      featureId,
      identifier.parse(id),
    );
    if (!row || row.result?.kind !== "configuration")
      throw new Growth2DomainError(
        404,
        "RECORD_NOT_FOUND",
        "Configuration not found.",
      );
    verifyState(row);
    return row;
  };

  router.get(
    "/configurations",
    guarded("read", async (req, res, { tenantId }) => {
      const { offset } = page.parse(req.query);
      const [{ items, total }, degraded] = await Promise.all([
        repo.listRecords(
          tenantId,
          featureId,
          50,
          offset ?? 0,
          false,
          "configuration",
        ),
        isDegraded(tenantId, featureId),
      ]);
      sendGrowth2Json(res, 200, {
        records: items.map(summary),
        total,
        degraded,
        executionAvailable: !!extension,
        analysisAvailable: extension?.kind === "analysis",
      });
    }),
  );
  router.get(
    "/configurations/:id",
    guarded("write", async (req, res, { tenantId }) => {
      const row = await find(tenantId, req.params.id);
      sendGrowth2Json(res, 200, {
        record: summary(row),
        configuration: openConfiguration(row.payload, tenantId, featureId),
      });
    }),
  );
  // A bounded SSE subscription returns the latest verified revision. A
  // resumed client waits briefly for a change, then reconnects through auth.
  router.get(
    "/configurations/:id/events",
    guarded("read", async (req, res, { tenantId }) => {
      const after = req.get("Last-Event-ID");
      const version =
        after === undefined
          ? 0
          : z.coerce.number().int().nonnegative().parse(after);
      let current = await find(tenantId, req.params.id);
      if (version > current.version)
        throw new Growth2DomainError(
          409,
          "UNKNOWN_VERSION",
          "Refresh the configuration.",
        );
      for (let count = 0; count < 5 && current.version === version; count++) {
        await delay(2000);
        if (res.destroyed) return;
        current = await find(tenantId, req.params.id);
      }
      res.set({
        "Content-Type": "text/event-stream; charset=utf-8",
        "X-Accel-Buffering": "no",
      });
      const revision =
        current.version === version
          ? ": unchanged"
          : "id: " +
            current.version +
            "\nevent: configuration\ndata: " +
            JSON.stringify(summary(current));
      res.end("retry: 3000\n" + revision + "\n\n");
    }),
  );

  router.post(
    "/configurations",
    guarded("write", async (req, res, { tenantId, actorId }) => {
      const started = performance.now();
      const idempotencyKey = key.parse(req.get("Idempotency-Key"));
      const data = feature.schema.parse(req.body);
      const scoped =
        featureId === "R16-F09"
          ? data.tuples
          : featureId === "R16-F14"
            ? data.documents
            : undefined;
      if (
        Array.isArray(scoped) &&
        scoped.some((entry) => entry.tenantId !== tenantId)
      )
        throw new Growth2DomainError(
          403,
          "TENANT_MISMATCH",
          "Nested organization mismatch.",
        );
      if (featureId === "R16-F18" && data.plaintext !== undefined)
        throw new Growth2DomainError(
          400,
          "PLAINTEXT_FORBIDDEN",
          "Remove plaintext before saving a vault configuration.",
        );
      const name = z.string().trim().min(1).max(160).parse(data.name);
      const id = "cfg_" + randomUUID();
      const status = "ACTIVE" as const;
      const payload = sealConfiguration(data, tenantId, featureId);
      const state = { id, tenantId, featureId, name, status, payload };
      const result = await repo.createWithIdempotency({
        ...state,
        ...signState({ ...state, version: 1 }),
        idempotencyKey,
        requestHash: computeSha256Hex({ actorId, data }),
        createdBy: actorId,
        unitsConsumed: 0,
        result: { kind: "configuration" },
        serverLatencyMs: performance.now() - started,
        cloudEvent: event(tenantId, id, "created", 1),
      });
      sendGrowth2Json(res, result.idempotentReplay ? 200 : 201, {
        record: summary(result.record),
        idempotentReplay: result.idempotentReplay,
      });
    }),
  );
  router.patch(
    "/configurations/:id",
    guarded("write", async (req, res, { tenantId }) => {
      const { expectedVersion, status } = update.parse(req.body);
      const before = await find(tenantId, req.params.id);
      // Reseal live records on mutation so retiring keys can be removed
      // without ever returning decrypted inputs in summary responses.
      const payload = sealConfiguration(
        openConfiguration(before.payload, tenantId, featureId),
        tenantId,
        featureId,
      );
      const row = await repo.updateWithOptimisticLock({
        payload,
        id: before.id,
        tenantId,
        featureId,
        status,
        expectedVersion,
        ...signState({
          ...before,
          payload,
          status,
          version: expectedVersion + 1,
        }),
        cloudEvent: event(
          tenantId,
          before.id,
          status === "ARCHIVED" ? "archived" : "restored",
          expectedVersion + 1,
        ),
      });
      sendGrowth2Json(res, 200, { record: summary(row) });
    }),
  );
  router.delete(
    "/configurations/:id",
    guarded("admin", async (req, res, { tenantId }) => {
      const { expectedVersion } = command.parse(req.body);
      const { id } = await find(tenantId, req.params.id);
      await repo.softDeleteCascade(tenantId, featureId, id, expectedVersion);
      sendGrowth2Json(res, 200, { deleted: true, id });
    }),
  );
  router.put(
    "/degraded-mode",
    guarded("admin", async (req, res, { tenantId }) => {
      const { degraded } = mode.parse(req.body);
      await setDegraded(tenantId, featureId, degraded);
      sendGrowth2Json(res, 200, {
        degraded: await isDegraded(tenantId, featureId),
      });
    }),
  );

  if (extension) {
    router.use("/execute", (req, res, next) => {
      void (async () => {
        const actor = growth2Identity(
          req as Request & ApiRequestLocals,
          "write",
        );
        await consumeGrowth2Token(actor.tenantId);
        if (await isDegraded(actor.tenantId, featureId))
          throw new Growth2DomainError(
            503,
            "DEGRADED",
            "Feature execution is paused.",
          );
        res.locals.growth2 = actor;
        res.once("finish", () => {
          if (res.statusCode >= 500)
            void recordFailure(actor.tenantId, featureId).catch(() =>
              logger.error(
                { featureId },
                "Growth2 circuit breaker write failed",
              ),
            );
        });
        await extension.router(req, res, next);
      })().catch((error) => fail(error, res, next));
    });
  }
  return router;
}

export function createGrowth2Router(extensions = discoverFeatureRoutes()) {
  const router = Router();
  const seen = new Set<string>();
  for (const mod of extensions) {
    if (seen.has(mod.id) || !growth2Features.some((f) => f.id === mod.id))
      throw new Error("Unknown or repeated Growth2 feature " + mod.id);
    seen.add(mod.id);
  }
  router.get(
    "/",
    guarded("read", async (req, res) => {
      sendGrowth2Json(res, 200, {
        features: growth2Features.map(({ id, slug, title, batch }) => ({
          id,
          slug,
          title,
          batch,
          executionAvailable: seen.has(id),
        })),
      });
    }),
  );
  const paths = new Set<string>();
  for (const feature of growth2Features) {
    const slugs = [feature.slug, ...feature.aliases];
    for (const slug of slugs) {
      if (paths.has(slug) || !/^[a-z0-9-]+$/.test(slug))
        throw new Error("Invalid or repeated Growth2 slug " + slug);
      paths.add(slug);
    }
    router.use(
      slugs.map((slug) => "/" + slug),
      featureRouter(
        feature,
        extensions.find((m) => m.id === feature.id),
      ),
    );
  }
  router.use((req, res) =>
    sendGrowth2Json(res, 404, {
      code: "NOT_FOUND",
      message: "This Growth2 route is not installed.",
    }),
  );
  return router;
}
