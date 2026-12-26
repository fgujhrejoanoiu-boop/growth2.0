import type mongoose from "mongoose";
import {
  Growth2Batch3CloudEventDoc,
  Growth2Batch3CloudEventModel,
  Growth2Batch3FeatureId,
  Growth2Batch3LedgerDoc,
  Growth2Batch3LedgerModel,
  Growth2Batch3RecordDoc,
  Growth2Batch3RecordModel,
  Growth2Batch3RecordStatus,
} from "back-end/src/models/Growth2Batch3Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch3RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch3RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch3LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch3CloudEventDoc>;
}

export interface CreateBatch3RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch3FeatureId;
  readonly name: string;
  readonly status: Growth2Batch3RecordStatus;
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

export interface UpdateBatch3RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch3FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch3MongoRepository extends Growth2Repository<Growth2Batch3RecordDoc> {
  constructor(models?: Growth2Batch3RepositoryModels) {
    super(3, {
      records: models?.recordModel ?? Growth2Batch3RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch3LedgerModel,
      events: models?.eventModel ?? Growth2Batch3CloudEventModel,
    });
  }
}
