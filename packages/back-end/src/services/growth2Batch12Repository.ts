import type mongoose from "mongoose";
import {
  Growth2Batch12CloudEventDoc,
  Growth2Batch12CloudEventModel,
  Growth2Batch12FeatureId,
  Growth2Batch12LedgerDoc,
  Growth2Batch12LedgerModel,
  Growth2Batch12RecordDoc,
  Growth2Batch12RecordModel,
  Growth2Batch12RecordStatus,
} from "back-end/src/models/Growth2Batch12Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch12RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch12RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch12LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch12CloudEventDoc>;
}

export interface CreateBatch12RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch12FeatureId;
  readonly name: string;
  readonly status: Growth2Batch12RecordStatus;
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

export interface UpdateBatch12RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch12FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch12MongoRepository extends Growth2Repository<Growth2Batch12RecordDoc> {
  constructor(models?: Growth2Batch12RepositoryModels) {
    super(12, {
      records: models?.recordModel ?? Growth2Batch12RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch12LedgerModel,
      events: models?.eventModel ?? Growth2Batch12CloudEventModel,
    });
  }
}
