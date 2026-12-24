import type mongoose from "mongoose";
import {
  Growth2Batch11CloudEventDoc,
  Growth2Batch11CloudEventModel,
  Growth2Batch11FeatureId,
  Growth2Batch11LedgerDoc,
  Growth2Batch11LedgerModel,
  Growth2Batch11RecordDoc,
  Growth2Batch11RecordModel,
  Growth2Batch11RecordStatus,
} from "back-end/src/models/Growth2Batch11Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch11RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch11RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch11LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch11CloudEventDoc>;
}

export interface CreateBatch11RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch11FeatureId;
  readonly name: string;
  readonly status: Growth2Batch11RecordStatus;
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

export interface UpdateBatch11RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch11FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch11MongoRepository extends Growth2Repository<Growth2Batch11RecordDoc> {
  constructor(models?: Growth2Batch11RepositoryModels) {
    super(11, {
      records: models?.recordModel ?? Growth2Batch11RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch11LedgerModel,
      events: models?.eventModel ?? Growth2Batch11CloudEventModel,
    });
  }
}
