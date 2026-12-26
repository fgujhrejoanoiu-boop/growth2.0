import { randomUUID } from "node:crypto";
import { Router, Request, Response } from "express";
import { z } from "zod";
import type { ApiRequestLocals } from "back-end/types/api";
import { growth2Repositories } from "back-end/src/services/growth2Repositories";
import type { Growth2Record } from "back-end/src/services/growth2Repository";
import {
  sendGrowth2Json,
  getValidatedGrowth2SigningSecret,
} from "back-end/src/services/growth2AuthGuard";
import {
  signState,
  verifyState,
  sealConfiguration,
  openConfiguration,
} from "back-end/src/services/growth2Configuration";
import {
  Growth2DomainError,
  computeSha256Hex,
  computeHmacSha256Hex,
  buildCloudEventEnvelope,
} from "back-end/src/services/growth2ProdRuntime";
import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
import { growth2Features } from "./catalog";
import { fail, type FeatureModule } from "./featureRouteRegistry";

export const key = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_.:-]{1,96}$/);
export const scalar = z.number().finite().min(-1e12).max(1e12);
export const positive = scalar.positive();
export const probability = scalar.min(0).max(1);
export const count = scalar.int().positive();
const actor = z.object({
  tenantId: z.string().min(1),
  actorId: z.string().min(1),
});
const version = z.object({ expectedVersion: count }).strict();
const runKey = z.string().regex(/^[\w.:-]{1,128}$/);
type Inputs = Record<string, unknown>;
interface Study<T extends Inputs> {
  id: string;
  schema: z.ZodType<T>;
  example: T;
  description: string;
  prepare?: (data: T, tenantId: string, secret: string) => Inputs;
}
const invalid = (status: number, code: string, message: string) =>
  new Growth2DomainError(status, code, message);

export function analysisRoute<T extends Inputs>(
  study: Study<T>,
): FeatureModule {
  const featureId = study.id;
  const feature = growth2Features.find((f) => f.id === featureId);
  if (!feature) throw new Error("Unknown analysis module");
  const repo = growth2Repositories[feature.batch - 1];
  const router = Router();
  const example = study.schema.parse(study.example);
  const event = (
    tenantId: string,
    id: string,
    action: string,
    revision: number,
  ) =>
    buildCloudEventEnvelope({
      tenantId,
      featureId,
      subject: id,
      eventType:
        "com.growth2." +
        featureId.toLowerCase() +
        ".analysis." +
        action +
        ".v1",
      data: { featureId, version: revision, action },
    });
  function summary(row: Growth2Record) {
    verifyState(row);
    return {
      id: row.id,
      name: row.name,
      version: row.version,
      status: row.status,
      createdAt: row.createdAt,
      checksum: row.auditChecksum,
    };
  }
  function read(row: Growth2Record) {
    const brief = summary(row);
    const value = openConfiguration(row.payload, row.tenantId, row.featureId);
    if (
      value.kind !== "analysis" ||
      value.runId !== row.id ||
      value.sourceDigest !== row.requestHash
    )
      throw invalid(
        503,
        "INVALID_STORED_RESULT",
        "The saved result failed verification.",
      );
    return {
      ...brief,
      output: value.output,
      sourceDigest: value.sourceDigest,
      algorithm: value.algorithm,
    };
  }
  router.use((req, res, next) => {
    void serve(req, res).catch((error) => {
      if (!res.destroyed) fail(error, res, next);
    });
  });
  async function serve(req: Request, res: Response) {
    const { tenantId, actorId } = actor.parse(res.locals.growth2);
    try {
      (req as Request & ApiRequestLocals).checkPermissions(
        "createAnalyses",
        "",
      );
    } catch {
      throw invalid(
        403,
        "ANALYSIS_FORBIDDEN",
        "Analysis permission is required.",
      );
    }
    const started = performance.now();
    const root = req.path === "/";
    if (root && req.method === "GET") {
      const { offset } = z
        .object({
          offset: z.coerce.number().int().min(0).max(100000).optional(),
        })
        .strict()
        .parse(req.query);
      const { items, total } = await repo.listRecords(
        tenantId,
        featureId,
        20,
        offset ?? 0,
        false,
        "execution",
      );
      return sendGrowth2Json(res, 200, {
        example,
        description: study.description,
        total,
        runs: items.map(summary),
      });
    }
    if (root && req.method === "POST") {
      const abort = new AbortController();
      res.once("close", () => {
        if (!res.writableEnded) abort.abort();
      });
      const requestKey = runKey.parse(req.get("Idempotency-Key"));
      const data = study.schema.parse(req.body);
      const createdBy = computeSha256Hex([tenantId, actorId]);
      const requestHash = computeSha256Hex({
        createdBy,
        tenantId,
        featureId,
        data,
      });
      const idempotencyKey = "run_" + computeSha256Hex(requestKey);
      const previous = await repo.analysisReplay(
        tenantId,
        featureId,
        idempotencyKey,
        createdBy,
        requestHash,
      );
      if (previous)
        return sendGrowth2Json(res, 200, {
          run: read(previous),
          idempotentReplay: true,
        });
      const secret = getValidatedGrowth2SigningSecret();
      const inputs = study.prepare
        ? study.prepare(data, tenantId, secret)
        : data;
      const output = await runAnalysis(
        featureId,
        {
          ...inputs,
          seed: computeHmacSha256Hex([tenantId, featureId, data], secret),
        },
        abort.signal,
      );
      if (abort.signal.aborted) return;
      const id = "run_" + randomUUID();
      const name = z.string().trim().min(1).max(160).parse(data.name);
      const payload = sealConfiguration(
        {
          kind: "analysis",
          runId: id,
          sourceDigest: requestHash,
          algorithm: featureId + "/1",
          output,
        },
        tenantId,
        featureId,
      );
      const state = {
        id,
        name,
        payload,
        tenantId,
        featureId,
        status: "ACTIVE" as const,
      };
      const result = await repo.createWithIdempotency({
        ...state,
        ...signState({ ...state, version: 1 }),
        createdBy,
        idempotencyKey,
        requestHash,
        result: { kind: "execution" },
        unitsConsumed: 1,
        serverLatencyMs: performance.now() - started,
        cloudEvent: event(tenantId, id, "completed", 1),
      });
      return sendGrowth2Json(res, result.idempotentReplay ? 200 : 201, {
        run: read(result.record),
        idempotentReplay: result.idempotentReplay,
      });
    }
    const match = /^\/(run_[a-f0-9-]{36})(\/events)?$/.exec(req.path);
    if (!match) throw invalid(404, "RUN_NOT_FOUND", "Analysis not found.");
    const id = match[1];
    const row = await repo.findActiveById(tenantId, featureId, id);
    if (!row || row.result.kind !== "execution")
      throw invalid(404, "RUN_NOT_FOUND", "Analysis not found.");
    const run = read(row);
    if (match[2] && req.method === "GET") {
      const seen = req.get("Last-Event-ID");
      if (seen !== undefined) count.parse(Number(seen));
      res.type("text/event-stream");
      res.end(
        seen === String(run.version)
          ? ": unchanged\n\n"
          : "id: " +
              run.version +
              "\nevent: analysis\ndata: " +
              JSON.stringify(summary(row)) +
              "\n\n",
      );
      return;
    }
    if (!match[2]) {
      if (req.method === "GET") return sendGrowth2Json(res, 200, { run });
      if (req.method === "PATCH") {
        const { status, expectedVersion } = version
          .extend({ status: z.enum(["ACTIVE", "ARCHIVED"]) })
          .parse(req.body);
        const payload = sealConfiguration(
          openConfiguration(row.payload, tenantId, featureId),
          tenantId,
          featureId,
        );
        const changed = await repo.updateWithOptimisticLock({
          id,
          tenantId,
          featureId,
          status,
          expectedVersion,
          payload,
          ...signState({
            ...row,
            payload,
            status,
            version: expectedVersion + 1,
          }),
          cloudEvent: event(
            tenantId,
            id,
            status.toLowerCase(),
            expectedVersion + 1,
          ),
        });
        return sendGrowth2Json(res, 200, { run: read(changed) });
      }
      if (req.method === "DELETE") {
        const { expectedVersion } = version.parse(req.body);
        await repo.softDeleteCascade(tenantId, featureId, id, expectedVersion);
        return sendGrowth2Json(res, 200, { id, deleted: true });
      }
    }
    throw invalid(405, "INVALID_METHOD", "Unsupported analysis operation.");
  }
  return { id: featureId, router, kind: "analysis" };
}
