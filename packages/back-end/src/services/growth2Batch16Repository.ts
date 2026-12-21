import crypto from "node:crypto";
import type mongoose from "mongoose";
import {
  Growth2Batch16CloudEventDoc,
  Growth2Batch16CloudEventModel,
  Growth2Batch16FeatureId,
  Growth2Batch16LedgerDoc,
  Growth2Batch16LedgerModel,
  Growth2Batch16RecordDoc,
  Growth2Batch16RecordModel,
  Growth2Batch16RecordStatus,
} from "back-end/src/models/Growth2Batch16Model";
import {
  CloudEventEnvelope,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface Growth2Batch16RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch16RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch16LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch16CloudEventDoc>;
}

export interface CreateBatch16RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch16FeatureId;
  readonly name: string;
  readonly status: Growth2Batch16RecordStatus;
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

export interface UpdateBatch16RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch16FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch16MongoRepository {
  private readonly recordModel: mongoose.Model<Growth2Batch16RecordDoc>;
  private readonly ledgerModel: mongoose.Model<Growth2Batch16LedgerDoc>;
  private readonly eventModel: mongoose.Model<Growth2Batch16CloudEventDoc>;

  public constructor(models: Growth2Batch16RepositoryModels = {}) {
    this.recordModel = models.recordModel ?? Growth2Batch16RecordModel;
    this.ledgerModel = models.ledgerModel ?? Growth2Batch16LedgerModel;
    this.eventModel = models.eventModel ?? Growth2Batch16CloudEventModel;
  }

  public async createWithIdempotency(input: CreateBatch16RecordInput): Promise<{
    readonly record: Growth2Batch16RecordDoc;
    readonly idempotentReplay: boolean;
  }> {
    const existing = await this.recordModel
      .findOne({
        tenantId: input.tenantId,
        featureId: input.featureId,
        idempotencyKey: input.idempotencyKey,
      })
      .lean<Growth2Batch16RecordDoc>()
      .exec();

    if (existing) {
      if (existing.deletedAt !== null || existing.status === "DELETED") {
        throw new Growth2DomainError(
          409,
          "DELETED_RECORD_CANNOT_RESURRECT",
          `Idempotency-Key '${input.idempotencyKey}' belongs to a deleted record and cannot be resurrected`,
        );
      }
      if (
        computeSha256Hex(existing.payload) !== computeSha256Hex(input.payload)
      ) {
        throw new Growth2DomainError(
          409,
          "IDEMPOTENCY_KEY_CONFLICT",
          `Idempotency-Key '${input.idempotencyKey}' was already used with a different payload`,
        );
      }
      return { record: existing, idempotentReplay: true };
    }

    const now = new Date();
    const recordId = `g2b16_${crypto.randomBytes(10).toString("hex")}`;
    const doc: Growth2Batch16RecordDoc = {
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

  public async listRecords(
    tenantId: string,
    featureId: Growth2Batch16FeatureId,
    limit: number,
    offset: number,
    includeDeleted: boolean,
  ): Promise<{
    readonly items: readonly Growth2Batch16RecordDoc[];
    readonly total: number;
  }> {
    const filter: Record<string, unknown> = { tenantId, featureId };
    if (!includeDeleted) {
      filter.deletedAt = null;
      filter.status = { $ne: "DELETED" };
    }

    const [items, total] = await Promise.all([
      this.recordModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(offset)
        .limit(limit)
        .lean<Growth2Batch16RecordDoc[]>()
        .exec(),
      this.recordModel.countDocuments(filter).exec(),
    ]);

    return { items, total };
  }

  public async getRecordById(
    tenantId: string,
    featureId: Growth2Batch16FeatureId,
    id: string,
  ): Promise<Growth2Batch16RecordDoc | null> {
    const doc = await this.recordModel
      .findOne({ tenantId, featureId, id, deletedAt: null })
      .lean<Growth2Batch16RecordDoc>()
      .exec();
    return doc ?? null;
  }

  public async updateWithOptimisticLock(
    input: UpdateBatch16RecordInput,
  ): Promise<Growth2Batch16RecordDoc> {
    const existing = await this.recordModel
      .findOne({
        tenantId: input.tenantId,
        featureId: input.featureId,
        id: input.id,
        deletedAt: null,
      })
      .lean<Growth2Batch16RecordDoc>()
      .exec();

    if (!existing || existing.status === "DELETED") {
      throw new Growth2DomainError(
        404,
        "RECORD_NOT_FOUND",
        `Record '${input.id}' not found for tenant`,
      );
    }

    if (existing.version !== input.expectedVersion) {
      throw new Growth2DomainError(
        409,
        "OPTIMISTIC_LOCK_CONFLICT",
        `Expected version ${input.expectedVersion} does not match current version ${existing.version}`,
      );
    }

    const now = new Date();
    const updateSet: Partial<Growth2Batch16RecordDoc> = {
      version: existing.version + 1,
      updatedAt: now,
      auditChecksum: input.auditChecksum,
      decisionHmac: input.decisionHmac,
    };
    if (input.name !== undefined) {
      updateSet.name = input.name;
    }
    if (input.payload !== undefined) {
      updateSet.payload = input.payload;
    }
    if (input.status !== undefined) {
      updateSet.status = input.status;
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
        { $set: updateSet },
        { new: true },
      )
      .lean<Growth2Batch16RecordDoc>()
      .exec();

    if (!updated) {
      throw new Growth2DomainError(
        409,
        "OPTIMISTIC_LOCK_CONFLICT",
        `Concurrent update conflict for record '${input.id}'`,
      );
    }

    return updated;
  }

  public async softDeleteCascade(
    tenantId: string,
    featureId: Growth2Batch16FeatureId,
    id: string,
  ): Promise<{ readonly deletedId: string; readonly eventsPurged: number }> {
    const existing = await this.recordModel
      .findOne({ tenantId, featureId, id, deletedAt: null })
      .lean<Growth2Batch16RecordDoc>()
      .exec();

    if (!existing || existing.status === "DELETED") {
      throw new Growth2DomainError(
        404,
        "RECORD_NOT_FOUND",
        `Record '${id}' not found for tenant`,
      );
    }

    const now = new Date();
    await this.recordModel
      .updateOne(
        { tenantId, featureId, id },
        {
          $set: {
            status: "DELETED",
            deletedAt: now,
            updatedAt: now,
            version: existing.version + 1,
          },
        },
      )
      .exec();

    // Immutable usage ledger entries are intentionally NOT deleted/refunded.
    const purgeResult = await this.eventModel
      .deleteMany({ tenantId, featureId, recordId: id })
      .exec();

    return {
      deletedId: id,
      eventsPurged: purgeResult.deletedCount ?? 0,
    };
  }

  public async getTenantUsageSummary(
    tenantId: string,
    featureId: Growth2Batch16FeatureId,
  ): Promise<{
    readonly totalUnitsConsumed: number;
    readonly ledgerEntries: number;
  }> {
    const entries = await this.ledgerModel
      .find({ tenantId, featureId })
      .lean<Growth2Batch16LedgerDoc[]>()
      .exec();

    const totalUnitsConsumed = entries.reduce(
      (acc, entry) => acc + entry.unitsConsumed,
      0,
    );
    return {
      totalUnitsConsumed,
      ledgerEntries: entries.length,
    };
  }
}
