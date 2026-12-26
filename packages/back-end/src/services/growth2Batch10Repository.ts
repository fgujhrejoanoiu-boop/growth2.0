import type mongoose from "mongoose";
import {
  Growth2Batch10CloudEventDoc,
  Growth2Batch10CloudEventModel,
  Growth2Batch10FeatureId,
  Growth2Batch10LedgerDoc,
  Growth2Batch10LedgerModel,
  Growth2Batch10RecordDoc,
  Growth2Batch10RecordModel,
  Growth2Batch10RecordStatus,
} from "back-end/src/models/Growth2Batch10Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch10RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch10RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch10LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch10CloudEventDoc>;
}

export interface CreateBatch10RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch10FeatureId;
  readonly name: string;
  readonly status: Growth2Batch10RecordStatus;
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

export interface UpdateBatch10RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch10FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch10MongoRepository extends Growth2Repository<Growth2Batch10RecordDoc> {
  constructor(models?: Growth2Batch10RepositoryModels) {
    super(10, {
      records: models?.recordModel ?? Growth2Batch10RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch10LedgerModel,
      events: models?.eventModel ?? Growth2Batch10CloudEventModel,
    });
  }
}
