import type mongoose from "mongoose";
import {
  Growth2Batch14CloudEventDoc,
  Growth2Batch14CloudEventModel,
  Growth2Batch14FeatureId,
  Growth2Batch14LedgerDoc,
  Growth2Batch14LedgerModel,
  Growth2Batch14RecordDoc,
  Growth2Batch14RecordModel,
  Growth2Batch14RecordStatus,
} from "back-end/src/models/Growth2Batch14Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch14RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch14RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch14LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch14CloudEventDoc>;
}

export interface CreateBatch14RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch14FeatureId;
  readonly name: string;
  readonly status: Growth2Batch14RecordStatus;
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

export interface UpdateBatch14RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch14FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch14MongoRepository extends Growth2Repository<Growth2Batch14RecordDoc> {
  constructor(models?: Growth2Batch14RepositoryModels) {
    super(14, {
      records: models?.recordModel ?? Growth2Batch14RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch14LedgerModel,
      events: models?.eventModel ?? Growth2Batch14CloudEventModel,
    });
  }
}
