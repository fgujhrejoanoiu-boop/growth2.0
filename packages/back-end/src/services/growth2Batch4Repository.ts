import type mongoose from "mongoose";
import {
  Growth2Batch4CloudEventDoc,
  Growth2Batch4CloudEventModel,
  Growth2Batch4FeatureId,
  Growth2Batch4LedgerDoc,
  Growth2Batch4LedgerModel,
  Growth2Batch4RecordDoc,
  Growth2Batch4RecordModel,
  Growth2Batch4RecordStatus,
} from "back-end/src/models/Growth2Batch4Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch4RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch4RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch4LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch4CloudEventDoc>;
}

export interface CreateBatch4RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch4FeatureId;
  readonly name: string;
  readonly status: Growth2Batch4RecordStatus;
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

export interface UpdateBatch4RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch4FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch4MongoRepository extends Growth2Repository<Growth2Batch4RecordDoc> {
  constructor(models?: Growth2Batch4RepositoryModels) {
    super(4, {
      records: models?.recordModel ?? Growth2Batch4RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch4LedgerModel,
      events: models?.eventModel ?? Growth2Batch4CloudEventModel,
    });
  }
}
