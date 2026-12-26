import { randomUUID } from "node:crypto";
import type { Model, ClientSession } from "mongoose";
import {
  CloudEventEnvelope,
  computeSha256Hex,
  Growth2DomainError,
} from "./growth2ProdRuntime";

export interface Growth2Record {
  id: string;
  tenantId: string;
  featureId: string;
  name: string;
  status: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK" | "DELETED";
  idempotencyKey: string;
  requestHash?: string;
  version: number;
  payload: Record<string, unknown>;
  result: Record<string, unknown>;
  auditChecksum: string;
  decisionHmac: string;
  serverLatencyMs: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}
type Creation<R extends Growth2Record> = Omit<
  R,
  "id" | "version" | "createdAt" | "updatedAt" | "deletedAt"
> & {
  id?: string;
  cloudEvent: CloudEventEnvelope;
} & ({ unitsConsumed: number } | { tokensConsumed: number });
type Revision<R extends Growth2Record> = Pick<
  R,
  "tenantId" | "featureId" | "id" | "auditChecksum" | "decisionHmac"
> & {
  expectedVersion: number;
  status?: Exclude<Growth2Record["status"], "DELETED">;
  name?: string;
  payload?: Record<string, unknown>;
  cloudEvent?: CloudEventEnvelope;
};

const missing = () =>
  new Growth2DomainError(404, "RECORD_NOT_FOUND", "Record not found.");
const stale = () =>
  new Growth2DomainError(
    409,
    "OPTIMISTIC_LOCK_CONFLICT",
    "The record changed. Refresh and try again.",
  );
const conflict = () =>
  new Growth2DomainError(
    409,
    "IDEMPOTENCY_KEY_CONFLICT",
    "This key already identifies a different request.",
  );
const duplicate = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === 11000;

// Each batch keeps its existing schema and collection names. All write paths
// share a transaction boundary, including deletion of the matching outbox.
export class Growth2Repository<R extends Growth2Record> {
  private readonly records: Model<Growth2Record>;
  private readonly ledger: Model<object>;
  private readonly events: Model<object>;

  constructor(
    private readonly batch: number,
    models: {
      records: Model<R>;
      ledger: Pick<Model<object>, "db" | "modelName">;
      events: Pick<Model<object>, "db" | "modelName">;
    },
  ) {
    this.records = models.records as unknown as Model<Growth2Record>;
    this.ledger = models.ledger as Model<object>;
    this.events = models.events as Model<object>;
    if (
      this.records.db !== this.ledger.db ||
      this.events.db !== this.records.db
    )
      throw new Error("Growth2 models must share a connection.");
  }

  private async transact<T>(
    write: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const session = await this.records.db.startSession();
    try {
      let result: { value: T } | undefined;
      await session.withTransaction(
        async () => {
          result = { value: await write(session) };
        },
        {
          readPreference: "primary",
          readConcern: { level: "snapshot" },
          writeConcern: { w: "majority" },
        },
      );
      if (!result) throw new Error("Transaction did not commit.");
      return result.value;
    } finally {
      await session.endSession();
    }
  }

  private async appendEvent(
    tenantId: string,
    featureId: string,
    recordId: string,
    event: CloudEventEnvelope,
    session: ClientSession,
  ) {
    if (event.tenantid !== tenantId)
      throw new Growth2DomainError(
        403,
        "TENANT_MISMATCH",
        "Event tenant does not match the record.",
      );
    if (
      event.specversion !== "1.0" ||
      event.source !== "/growth2_0/" + featureId.toLowerCase() ||
      (event.data.featureId !== undefined && event.data.featureId !== featureId)
    )
      throw new Growth2DomainError(
        400,
        "INVALID_EVENT_SCOPE",
        "Event version or feature does not match the record.",
      );
    const common = {
      tenantId,
      recordId,
      source: event.source,
      specversion: event.specversion,
      data: event.data,
      createdAt: new Date(),
    };
    const row =
      this.batch === 1
        ? { ...common, eventId: event.id, eventType: event.type }
        : {
            ...common,
            featureId,
            id: event.id,
            type: event.type,
            subject: event.subject,
            time: event.time,
          };
    await new this.events(row).save({ session });
  }

  async analysisReplay(
    tenantId: string,
    featureId: string,
    idempotencyKey: string,
    createdBy: string,
    requestHash: string,
  ) {
    const row = await this.records
      .findOne({ tenantId, featureId, idempotencyKey })
      .lean<R>()
      .exec();
    if (
      row &&
      (row.deletedAt !== null ||
        row.status === "DELETED" ||
        row.result.kind !== "execution" ||
        row.createdBy !== createdBy ||
        row.requestHash !== requestHash)
    )
      throw conflict();
    return row;
  }

  async createWithIdempotency(
    input: Creation<R>,
  ): Promise<{ record: R; idempotentReplay: boolean }> {
    const { tenantId, featureId, idempotencyKey, createdBy, cloudEvent } =
      input;
    const units =
      "tokensConsumed" in input ? input.tokensConsumed : input.unitsConsumed;
    if (
      !Number.isSafeInteger(units) ||
      units < 0 ||
      input.status === "DELETED" ||
      !idempotencyKey.trim()
    )
      throw new Growth2DomainError(
        400,
        "INVALID_RECORD",
        "Invalid usage, status or idempotency key.",
      );
    const key = { tenantId, featureId, idempotencyKey };
    const requestHash =
      input.requestHash ??
      computeSha256Hex({
        name: input.name,
        payload: input.payload,
        createdBy,
        units,
      });
    const replay = async () => {
      const record = await this.records.findOne(key).lean<R>().exec();
      if (!record) return null;
      if (record.deletedAt !== null || record.status === "DELETED")
        throw new Growth2DomainError(
          409,
          "DELETED_RECORD_CANNOT_RESURRECT",
          "A deleted record cannot be replayed.",
        );
      if (
        record.createdBy !== createdBy ||
        record.requestHash !== requestHash ||
        record.result?.kind !== input.result?.kind
      )
        throw conflict();
      return { record, idempotentReplay: true };
    };
    const prior = await replay();
    if (prior) return prior;
    const now = new Date();
    const id = input.id?.trim() || "g2b" + this.batch + "_" + randomUUID();
    const record = {
      ...key,
      requestHash,
      id,
      name: input.name,
      version: 1,
      status: input.status,
      payload: input.payload,
      result: input.result,
      auditChecksum: input.auditChecksum,
      decisionHmac: input.decisionHmac,
      serverLatencyMs: input.serverLatencyMs,
      createdBy,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    try {
      return await this.transact(async (session) => {
        const saved = await new this.records(record).save({ session });
        const entryId = "ldg_" + randomUUID();
        const common = { tenantId, featureId, recordId: id, recordedAt: now };
        const row =
          this.batch === 1
            ? {
                ...common,
                entryId,
                actorId: createdBy,
                tokensConsumed: units,
                entryChecksum: computeSha256Hex({
                  entryId,
                  tenantId,
                  featureId,
                  recordId: id,
                  tokensConsumed: units,
                }),
              }
            : { ...common, id: entryId, unitsConsumed: units };
        await new this.ledger(row).save({ session });
        await this.appendEvent(tenantId, featureId, id, cloudEvent, session);
        return { record: saved.toObject<R>(), idempotentReplay: false };
      });
    } catch (error) {
      if (!duplicate(error)) throw error;
      // A concurrent transaction may have won the same unique key. Check
      // outside the aborted session so we see that commit, never partial work.
      const winner = await replay();
      if (winner) return winner;
      throw new Growth2DomainError(
        409,
        "DUPLICATE_ID",
        "Record or event ID is already in use.",
      );
    }
  }

  async listActive(
    tenantId: string,
    featureId: R["featureId"],
    options: { status?: string; limit?: number; offset?: number } = {},
  ): Promise<R[]> {
    return this.records
      .find({
        tenantId,
        featureId,
        deletedAt: null,
        ...(options.status ? { status: options.status } : {}),
      })
      .sort(
        this.batch === 1 ? { updatedAt: -1, id: 1 } : { createdAt: -1, id: 1 },
      )
      .skip(Math.max(0, options.offset ?? 0))
      .limit(Math.min(200, Math.max(1, options.limit ?? 50)))
      .lean<R[]>()
      .exec();
  }

  async listRecords(
    tenantId: string,
    featureId: R["featureId"],
    limit: number,
    offset: number,
    includeDeleted: boolean,
    kind?: "configuration" | "execution",
  ) {
    const filter = {
      tenantId,
      featureId,
      ...(includeDeleted ? {} : { deletedAt: null }),
      ...(kind ? { "result.kind": kind } : {}),
    };
    const [items, total] = await Promise.all([
      this.records
        .find(filter)
        .sort({ createdAt: -1, id: 1 })
        .skip(Math.max(0, offset))
        .limit(Math.max(1, Math.min(200, limit)))
        .lean<R[]>()
        .exec(),
      this.records.countDocuments(filter).exec(),
    ]);
    return { items, total };
  }

  findActiveById(tenantId: string, featureId: R["featureId"], id: string) {
    return this.records
      .findOne({ tenantId, featureId, id, deletedAt: null })
      .lean<R>()
      .exec();
  }
  getRecordById(tenantId: string, featureId: R["featureId"], id: string) {
    return this.findActiveById(tenantId, featureId, id);
  }

  async updateWithOptimisticLock(input: Revision<R>): Promise<R> {
    const {
      tenantId,
      featureId,
      id,
      expectedVersion,
      cloudEvent,
      auditChecksum,
      decisionHmac,
      name,
      payload,
      status,
    } = input;
    return this.transact(async (session) => {
      const fields = {
        updatedAt: new Date(),
        auditChecksum,
        decisionHmac,
        ...(name !== undefined ? { name } : {}),
        ...(payload !== undefined ? { payload } : {}),
        ...(status ? { status } : {}),
      };
      const record = await this.records
        .findOneAndUpdate(
          {
            tenantId,
            featureId,
            id,
            deletedAt: null,
            version: expectedVersion,
          },
          { $set: fields, $inc: { version: 1 } },
          { new: true, runValidators: true, session },
        )
        .lean<R>()
        .exec();
      if (!record) {
        if (
          await this.records
            .exists({ tenantId, featureId, id, deletedAt: null })
            .session(session)
        )
          throw stale();
        throw missing();
      }
      if (cloudEvent)
        await this.appendEvent(tenantId, featureId, id, cloudEvent, session);
      return record;
    });
  }

  async softDeleteCascade(
    tenantId: string,
    featureId: R["featureId"],
    id: string,
    expectedVersion?: number,
  ) {
    return this.transact(async (session) => {
      const now = new Date();
      const scope = { tenantId, featureId, id, deletedAt: null };
      const result = await this.records
        .updateOne(
          {
            ...scope,
            ...(expectedVersion !== undefined
              ? { version: expectedVersion }
              : {}),
          },
          {
            $set: {
              status: this.batch === 1 ? "ARCHIVED" : "DELETED",
              deletedAt: now,
              updatedAt: now,
            },
            $inc: { version: 1 },
          },
          { session },
        )
        .exec();
      if (result.matchedCount !== 1) {
        if (await this.records.exists(scope).session(session)) throw stale();
        throw missing();
      }
      const purge = await this.events
        .deleteMany(
          {
            tenantId,
            recordId: id,
            ...(this.batch === 1 ? {} : { featureId }),
          },
          { session },
        )
        .exec();
      return {
        deleted: true as const,
        id,
        recordId: id,
        deletedId: id,
        eventsPurged: purge.deletedCount,
      };
    });
  }

  async getTenantUsageSummary(tenantId: string, featureId: R["featureId"]) {
    const [row] = await this.ledger.aggregate<{
      totalUnitsConsumed: number;
      ledgerEntries: number;
    }>([
      { $match: { tenantId, featureId } },
      {
        $group: {
          _id: null,
          totalUnitsConsumed: {
            $sum: this.batch === 1 ? "$tokensConsumed" : "$unitsConsumed",
          },
          ledgerEntries: { $sum: 1 },
        },
      },
    ]);
    return {
      totalUnitsConsumed: row?.totalUnitsConsumed ?? 0,
      ledgerEntries: row?.ledgerEntries ?? 0,
    };
  }
  async getTotalUnitsConsumed(tenantId: string, featureId: R["featureId"]) {
    return (await this.getTenantUsageSummary(tenantId, featureId))
      .totalUnitsConsumed;
  }
  getTotalTokensConsumed(tenantId: string, featureId: R["featureId"]) {
    return this.getTotalUnitsConsumed(tenantId, featureId);
  }
}
