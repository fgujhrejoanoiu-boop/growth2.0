import type mongoose from "mongoose";
import {
  Growth2Batch8CloudEventDoc,
  Growth2Batch8CloudEventModel,
  Growth2Batch8FeatureId,
  Growth2Batch8LedgerDoc,
  Growth2Batch8LedgerModel,
  Growth2Batch8RecordDoc,
  Growth2Batch8RecordModel,
  Growth2Batch8RecordStatus,
} from "back-end/src/models/Growth2Batch8Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch8RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch8RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch8LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch8CloudEventDoc>;
}

export interface CreateBatch8RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch8FeatureId;
  readonly name: string;
  readonly status: Growth2Batch8RecordStatus;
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

export interface UpdateBatch8RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch8FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch8MongoRepository extends Growth2Repository<Growth2Batch8RecordDoc> {
  constructor(models?: Growth2Batch8RepositoryModels) {
    super(8, {
      records: models?.recordModel ?? Growth2Batch8RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch8LedgerModel,
      events: models?.eventModel ?? Growth2Batch8CloudEventModel,
    });
  }
}
