import crypto from "node:crypto";
import type mongoose from "mongoose";
import {
  Growth2Batch2CloudEventDoc,
  Growth2Batch2CloudEventModel,
  Growth2Batch2FeatureId,
  Growth2Batch2LedgerDoc,
  Growth2Batch2LedgerModel,
  Growth2Batch2RecordDoc,
  Growth2Batch2RecordModel,
  Growth2Batch2RecordStatus,
} from "back-end/src/models/Growth2Batch2Model";
import {
  CloudEventEnvelope,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface Growth2Batch2RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch2RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch2LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch2CloudEventDoc>;
}

export interface CreateBatch2RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch2FeatureId;
  readonly name: string;
  readonly status: Growth2Batch2RecordStatus;
  readonly idempotencyKey: string;
  readonly payload: Record<string, unknown>;
  readonly result: Record<string, unknown>;
  readonly auditChecksum: string;
  readonly decisionHmac: string;
  readonly serverLatencyMs: number;
  readonly createdBy: string;
  readonly unitsConsumed: number;
  readonly cloudEvent: CloudEventEnvelope;
}

export interface UpdateBatch2RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch2FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

/**
 * Live Mongoose/MongoDB repository for Batch 2 (R16-F06..R16-F10).
 * ZERO in-memory Map/array runtime adapters: all state persists directly to MongoDB.
 */
export class Growth2Batch2MongoRepository {
  private readonly recordModel: mongoose.Model<Growth2Batch2RecordDoc>;
  private readonly ledgerModel: mongoose.Model<Growth2Batch2LedgerDoc>;
  private readonly eventModel: mongoose.Model<Growth2Batch2CloudEventDoc>;

  public constructor(models: Growth2Batch2RepositoryModels = {}) {
    this.recordModel = models.recordModel ?? Growth2Batch2RecordModel;
    this.ledgerModel = models.ledgerModel ?? Growth2Batch2LedgerModel;
    this.eventModel = models.eventModel ?? Growth2Batch2CloudEventModel;
  }

  public async createWithIdempotency(input: CreateBatch2RecordInput): Promise<{
    readonly record: Growth2Batch2RecordDoc;
    readonly idempotentReplay: boolean;
  }> {
    const existing = await this.recordModel
      .findOne({
        tenantId: input.tenantId,
        featureId: input.featureId,
        idempotencyKey: input.idempotencyKey,
      })
      .lean<Growth2Batch2RecordDoc>()
      .exec();

    if (existing) {
      if (existing.deletedAt !== null || existing.status === "DELETED") {
        throw new Growth2DomainError(
          409,
          "DELETED_RECORD_CANNOT_RESURRECT",
          `Idempotency-Key '${input.idempotencyKey}' belongs to a deleted record and cannot be resurrected`,
        );
      }
      const existingPayloadHash = computeSha256Hex(existing.payload);
      const incomingPayloadHash = computeSha256Hex(input.payload);
      if (existingPayloadHash !== incomingPayloadHash) {
        throw new Growth2DomainError(
          409,
          "IDEMPOTENCY_KEY_CONFLICT",
          `Idempotency-Key '${input.idempotencyKey}' was already used with a different payload`,
        );
      }
      return { record: existing, idempotentReplay: true };
    }

    const now = new Date();
    const recordId = `g2b2_${crypto.randomBytes(10).toString("hex")}`;
    const doc: Growth2Batch2RecordDoc = {
      id: recordId,
      tenantId: input.tenantId,
      featureId: input.featureId,
      name: input.name,
      status: input.status,
      idempotencyKey: input.idempotencyKey,
      version: 1,
      payload: input.payload,
      result: input.result,
      auditChecksum: input.auditChecksum,
      decisionHmac: input.decisionHmac,
      serverLatencyMs: input.serverLatencyMs,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    await this.recordModel.create(doc);

    await this.ledgerModel.create({
      id: `led_${crypto.randomBytes(10).toString("hex")}`,
      tenantId: input.tenantId,
      featureId: input.featureId,
      recordId,
      unitsConsumed: Math.max(0, Math.floor(input.unitsConsumed)),
      recordedAt: now,
    });

    await this.eventModel.create({
      id: input.cloudEvent.id,
      tenantId: input.tenantId,
      featureId: input.featureId,
      recordId,
      specversion: input.cloudEvent.specversion,
      type: input.cloudEvent.type,
      source: input.cloudEvent.source,
      subject: input.cloudEvent.subject,
      time: input.cloudEvent.time,
      data: input.cloudEvent.data,
      createdAt: now,
    });

    return { record: doc, idempotentReplay: false };
  }

  public async listActive(
    tenantId: string,
    featureId: Growth2Batch2FeatureId,
    options: { readonly status?: string; readonly limit?: number } = {},
  ): Promise<Growth2Batch2RecordDoc[]> {
    const filter: Record<string, unknown> = {
      tenantId,
      featureId,
      deletedAt: null,
    };
    if (options.status) {
      filter.status = options.status;
    }
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    return this.recordModel
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<Growth2Batch2RecordDoc[]>()
      .exec();
  }

  public async findActiveById(
    tenantId: string,
    featureId: Growth2Batch2FeatureId,
    id: string,
  ): Promise<Growth2Batch2RecordDoc | null> {
    return this.recordModel
      .findOne({ tenantId, featureId, id, deletedAt: null })
      .lean<Growth2Batch2RecordDoc>()
      .exec();
  }

  public async updateWithOptimisticLock(
    input: UpdateBatch2RecordInput,
  ): Promise<Growth2Batch2RecordDoc> {
    const setFields: Record<string, unknown> = {
      updatedAt: new Date(),
      auditChecksum: input.auditChecksum,
      decisionHmac: input.decisionHmac,
    };
    if (input.name !== undefined) {
      setFields.name = input.name;
    }
    if (input.payload !== undefined) {
      setFields.payload = input.payload;
    }
    if (input.status !== undefined) {
      setFields.status = input.status;
    }

    const updated = await this.recordModel
      .findOneAndUpdate(
        {
          tenantId: input.tenantId,
          featureId: input.featureId,
          id: input.id,
          version: input.expectedVersion,
          deletedAt: null,
        },
        {
          $set: setFields,
          $inc: { version: 1 },
        },
        { new: true },
      )
      .lean<Growth2Batch2RecordDoc>()
      .exec();

    if (updated) {
      return updated;
    }

    const existing = await this.recordModel
      .findOne({
        tenantId: input.tenantId,
        featureId: input.featureId,
        id: input.id,
        deletedAt: null,
      })
      .lean<Growth2Batch2RecordDoc>()
      .exec();

    if (!existing) {
      throw new Growth2DomainError(
        404,
        "RECORD_NOT_FOUND",
        `Record '${input.id}' not found`,
      );
    }

    throw new Growth2DomainError(
      409,
      "OPTIMISTIC_LOCK_CONFLICT",
      `Expected version ${input.expectedVersion} does not match current version ${existing.version}`,
    );
  }

  public async softDeleteCascade(
    tenantId: string,
    featureId: Growth2Batch2FeatureId,
    id: string,
  ): Promise<{ readonly deleted: true; readonly recordId: string }> {
    const now = new Date();
    const deleted = await this.recordModel
      .findOneAndUpdate(
        { tenantId, featureId, id, deletedAt: null },
        {
          $set: {
            status: "DELETED",
            deletedAt: now,
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        { new: true },
      )
      .lean<Growth2Batch2RecordDoc>()
      .exec();

    if (!deleted) {
      throw new Growth2DomainError(
        404,
        "RECORD_NOT_FOUND",
        `Record '${id}' not found`,
      );
    }

    // Cascade delete child CloudEvents, NEVER delete or refund immutable usage ledger
    await this.eventModel.deleteMany({ tenantId, recordId: id }).exec();

    return { deleted: true, recordId: id };
  }

  public async getTotalUnitsConsumed(
    tenantId: string,
    featureId: Growth2Batch2FeatureId,
  ): Promise<number> {
    const rows = await this.ledgerModel
      .find({ tenantId, featureId })
      .lean<Growth2Batch2LedgerDoc[]>()
      .exec();
    return rows.reduce((sum, r) => sum + (Number(r.unitsConsumed) || 0), 0);
  }
}
