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
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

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

export class Growth2Batch2MongoRepository extends Growth2Repository<Growth2Batch2RecordDoc> {
  constructor(models?: Growth2Batch2RepositoryModels) {
    super(2, {
      records: models?.recordModel ?? Growth2Batch2RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch2LedgerModel,
      events: models?.eventModel ?? Growth2Batch2CloudEventModel,
    });
  }
}
