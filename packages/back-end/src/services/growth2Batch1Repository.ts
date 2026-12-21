import crypto from "node:crypto";
import type mongoose from "mongoose";
import {
  Growth2Batch1CloudEventDoc,
  Growth2Batch1CloudEventModel,
  Growth2Batch1FeatureId,
  Growth2Batch1LedgerDoc,
  Growth2Batch1LedgerModel,
  Growth2Batch1RecordDoc,
  Growth2Batch1RecordModel,
  Growth2Batch1Status,
} from "back-end/src/models/Growth2Batch1Model";
import {
  canonicalJson,
  CloudEventEnvelope,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface Growth2Batch1Models {
  readonly recordModel: mongoose.Model<Growth2Batch1RecordDoc>;
  readonly ledgerModel: mongoose.Model<Growth2Batch1LedgerDoc>;
  readonly eventModel: mongoose.Model<Growth2Batch1CloudEventDoc>;
}

export interface CreateBatch1RecordParams {
  readonly id?: string;
  readonly tenantId: string;
  readonly featureId: Growth2Batch1FeatureId;
  readonly name: string;
  readonly status: Growth2Batch1Status;
  readonly idempotencyKey: string;
  readonly payload: Record<string, unknown>;
  readonly result: Record<string, unknown>;
  readonly auditChecksum: string;
  readonly decisionHmac: string;
  readonly serverLatencyMs: number;
  readonly createdBy: string;
  readonly tokensConsumed: number;
  readonly cloudEvent: CloudEventEnvelope;
}

export interface UpdateBatch1RecordParams {
  readonly tenantId: string;
  readonly featureId: Growth2Batch1FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: Growth2Batch1Status;
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

/**
 * Live Mongoose/MongoDB repository for Growth 2.0 Batch 1 (R16-F01..R16-F05).
 * Enforces composite tenant scoping, Idempotency-Key deduplication, optimistic locking (409),
 * immutable token-usage ledger (DELETE never refunds consumed budget), and cascading soft-delete.
 */
export class Growth2Batch1MongoRepository {
  private readonly recordModel: mongoose.Model<Growth2Batch1RecordDoc>;
  private readonly ledgerModel: mongoose.Model<Growth2Batch1LedgerDoc>;
  private readonly eventModel: mongoose.Model<Growth2Batch1CloudEventDoc>;

  constructor(models?: Growth2Batch1Models) {
    this.recordModel = models?.recordModel ?? Growth2Batch1RecordModel;
    this.ledgerModel = models?.ledgerModel ?? Growth2Batch1LedgerModel;
    this.eventModel = models?.eventModel ?? Growth2Batch1CloudEventModel;
  }

  public async createWithIdempotency(
    params: CreateBatch1RecordParams,
  ): Promise<{
    readonly record: Growth2Batch1RecordDoc;
    readonly idempotentReplay: boolean;
  }> {
    const existing = await this.recordModel
      .findOne({
        tenantId: params.tenantId,
        featureId: params.featureId,
        idempotencyKey: params.idempotencyKey,
      })
      .lean<Growth2Batch1RecordDoc>()
      .exec();

    if (existing) {
      if (existing.deletedAt !== null) {
        throw new Growth2DomainError(
          409,
          "DELETED_RECORD_CANNOT_RESURRECT",
          `Record '${existing.id}' was deleted and cannot be resurrected via idempotency replay`,
        );
      }
      const existingCanon = canonicalJson(existing.payload);
      const incomingCanon = canonicalJson(params.payload);
      if (existingCanon !== incomingCanon) {
        throw new Growth2DomainError(
          409,
          "IDEMPOTENCY_KEY_CONFLICT",
          `Idempotency-Key '${params.idempotencyKey}' already used with a different payload`,
        );
      }
      return { record: existing, idempotentReplay: true };
    }

    const recordId =
      params.id && params.id.trim().length > 0
        ? params.id.trim()
        : `${params.featureId.toLowerCase()}_${crypto.randomUUID()}`;

    const now = new Date();
    const createdDoc = await this.recordModel.create({
      id: recordId,
      tenantId: params.tenantId,
      featureId: params.featureId,
      name: params.name,
      status: params.status,
      version: 1,
      idempotencyKey: params.idempotencyKey,
      payload: params.payload,
      result: params.result,
      auditChecksum: params.auditChecksum,
      decisionHmac: params.decisionHmac,
      serverLatencyMs: params.serverLatencyMs,
      createdBy: params.createdBy,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    if (params.tokensConsumed > 0) {
      const entryId = `ldg_${crypto.randomUUID()}`;
      await this.ledgerModel.create({
        entryId,
        tenantId: params.tenantId,
        featureId: params.featureId,
        recordId,
        actorId: params.createdBy,
        tokensConsumed: params.tokensConsumed,
        entryChecksum: computeSha256Hex({
          entryId,
          tenantId: params.tenantId,
          featureId: params.featureId,
          recordId,
          tokensConsumed: params.tokensConsumed,
        }),
        recordedAt: now,
      });
    }

    await this.eventModel.create({
      eventId: params.cloudEvent.id,
      tenantId: params.tenantId,
      recordId,
      eventType: params.cloudEvent.type,
      source: params.cloudEvent.source,
      specversion: params.cloudEvent.specversion,
      data: params.cloudEvent.data,
      createdAt: now,
    });

    const plain =
      typeof (
        createdDoc as unknown as { toObject?: () => Growth2Batch1RecordDoc }
      ).toObject === "function"
        ? (
            createdDoc as unknown as { toObject: () => Growth2Batch1RecordDoc }
          ).toObject()
        : (createdDoc as unknown as Growth2Batch1RecordDoc);

    return { record: plain, idempotentReplay: false };
  }

  public async listActive(
    tenantId: string,
    featureId: Growth2Batch1FeatureId,
    options?: { status?: Growth2Batch1Status; limit?: number },
  ): Promise<Growth2Batch1RecordDoc[]> {
    const query: Record<string, unknown> = {
      tenantId,
      featureId,
      deletedAt: null,
    };
    if (options?.status) {
      query.status = options.status;
    }
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 100);
    return this.recordModel
      .find(query)
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean<Growth2Batch1RecordDoc[]>()
      .exec();
  }

  public async findActiveById(
    tenantId: string,
    featureId: Growth2Batch1FeatureId,
    id: string,
  ): Promise<Growth2Batch1RecordDoc | null> {
    return this.recordModel
      .findOne({
        tenantId,
        featureId,
        id,
        deletedAt: null,
      })
      .lean<Growth2Batch1RecordDoc>()
      .exec();
  }

  public async updateWithOptimisticLock(
    params: UpdateBatch1RecordParams,
  ): Promise<Growth2Batch1RecordDoc> {
    const current = await this.recordModel
      .findOne({
        tenantId: params.tenantId,
        featureId: params.featureId,
        id: params.id,
        deletedAt: null,
      })
      .lean<Growth2Batch1RecordDoc>()
      .exec();

    if (!current) {
      throw new Growth2DomainError(
        404,
        "RECORD_NOT_FOUND",
        `Record '${params.id}' not found for tenant '${params.tenantId}'`,
      );
    }

    if (current.version !== params.expectedVersion) {
      throw new Growth2DomainError(
        409,
        "OPTIMISTIC_LOCK_CONFLICT",
        `Expected version ${params.expectedVersion}, but current version is ${current.version}`,
      );
    }

    const updateSet: Record<string, unknown> = {
      auditChecksum: params.auditChecksum,
      decisionHmac: params.decisionHmac,
      updatedAt: new Date(),
    };
    if (params.name !== undefined) {
      updateSet.name = params.name;
    }
    if (params.payload !== undefined) {
      updateSet.payload = params.payload;
    }
    if (params.status !== undefined) {
      updateSet.status = params.status;
    }

    const updated = await this.recordModel
      .findOneAndUpdate(
        {
          tenantId: params.tenantId,
          featureId: params.featureId,
          id: params.id,
          version: params.expectedVersion,
          deletedAt: null,
        },
        {
          $set: updateSet,
          $inc: { version: 1 },
        },
        { new: true },
      )
      .lean<Growth2Batch1RecordDoc>()
      .exec();

    if (!updated) {
      throw new Growth2DomainError(
        409,
        "OPTIMISTIC_LOCK_CONFLICT",
        `Concurrent modification detected for record '${params.id}'`,
      );
    }

    return updated;
  }

  /**
   * Soft-deletes the record trace and cascades deletion to associated CloudEvents.
   * NEVER deletes or refunds immutable usage ledger entries.
   */
  public async softDeleteCascade(
    tenantId: string,
    featureId: Growth2Batch1FeatureId,
    id: string,
  ): Promise<{ readonly deleted: boolean; readonly id: string }> {
    const now = new Date();
    const updated = await this.recordModel
      .findOneAndUpdate(
        {
          tenantId,
          featureId,
          id,
          deletedAt: null,
        },
        {
          $set: {
            deletedAt: now,
            status: "ARCHIVED",
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        { new: true },
      )
      .lean<Growth2Batch1RecordDoc>()
      .exec();

    if (!updated) {
      throw new Growth2DomainError(
        404,
        "RECORD_NOT_FOUND",
        `Record '${id}' not found or already deleted`,
      );
    }

    await this.eventModel.deleteMany({ tenantId, recordId: id }).exec();

    return { deleted: true, id };
  }

  public async getTotalTokensConsumed(
    tenantId: string,
    featureId: Growth2Batch1FeatureId,
  ): Promise<number> {
    const entries = await this.ledgerModel
      .find({ tenantId, featureId })
      .lean<Growth2Batch1LedgerDoc[]>()
      .exec();
    let total = 0;
    for (const entry of entries) {
      total += entry.tokensConsumed;
    }
    return total;
  }
}
