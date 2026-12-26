import type mongoose from "mongoose";
import {
  Growth2Batch15CloudEventDoc,
  Growth2Batch15CloudEventModel,
  Growth2Batch15FeatureId,
  Growth2Batch15LedgerDoc,
  Growth2Batch15LedgerModel,
  Growth2Batch15RecordDoc,
  Growth2Batch15RecordModel,
  Growth2Batch15RecordStatus,
} from "back-end/src/models/Growth2Batch15Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch15RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch15RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch15LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch15CloudEventDoc>;
}

export interface CreateBatch15RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch15FeatureId;
  readonly name: string;
  readonly status: Growth2Batch15RecordStatus;
  readonly idempotencyKey: string;
  readonly requestHash?: string;
  readonly payload: Record<string, unknown>;
  readonly result: Record<string, unknown>;
  readonly auditChecksum: string;
  readonly decisionHmac: string;
  readonly serverLatencyMs: number;
  readonly createdBy: string;
  readonly unitsConsumed: number;
  readonly cloudEvent: CloudEventEnvelope;
}

export interface UpdateBatch15RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch15FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch15MongoRepository extends Growth2Repository<Growth2Batch15RecordDoc> {
  constructor(models?: Growth2Batch15RepositoryModels) {
    super(15, {
      records: models?.recordModel ?? Growth2Batch15RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch15LedgerModel,
      events: models?.eventModel ?? Growth2Batch15CloudEventModel,
    });
  }
}
