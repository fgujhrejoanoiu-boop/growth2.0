import type mongoose from "mongoose";
import {
  Growth2Batch5CloudEventDoc,
  Growth2Batch5CloudEventModel,
  Growth2Batch5FeatureId,
  Growth2Batch5LedgerDoc,
  Growth2Batch5LedgerModel,
  Growth2Batch5RecordDoc,
  Growth2Batch5RecordModel,
  Growth2Batch5RecordStatus,
} from "back-end/src/models/Growth2Batch5Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch5RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch5RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch5LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch5CloudEventDoc>;
}

export interface CreateBatch5RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch5FeatureId;
  readonly name: string;
  readonly status: Growth2Batch5RecordStatus;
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

export interface UpdateBatch5RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch5FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch5MongoRepository extends Growth2Repository<Growth2Batch5RecordDoc> {
  constructor(models?: Growth2Batch5RepositoryModels) {
    super(5, {
      records: models?.recordModel ?? Growth2Batch5RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch5LedgerModel,
      events: models?.eventModel ?? Growth2Batch5CloudEventModel,
    });
  }
}
