import type mongoose from "mongoose";
import {
  Growth2Batch6CloudEventDoc,
  Growth2Batch6CloudEventModel,
  Growth2Batch6FeatureId,
  Growth2Batch6LedgerDoc,
  Growth2Batch6LedgerModel,
  Growth2Batch6RecordDoc,
  Growth2Batch6RecordModel,
  Growth2Batch6RecordStatus,
} from "back-end/src/models/Growth2Batch6Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch6RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch6RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch6LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch6CloudEventDoc>;
}

export interface CreateBatch6RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch6FeatureId;
  readonly name: string;
  readonly status: Growth2Batch6RecordStatus;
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

export interface UpdateBatch6RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch6FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch6MongoRepository extends Growth2Repository<Growth2Batch6RecordDoc> {
  constructor(models?: Growth2Batch6RepositoryModels) {
    super(6, {
      records: models?.recordModel ?? Growth2Batch6RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch6LedgerModel,
      events: models?.eventModel ?? Growth2Batch6CloudEventModel,
    });
  }
}
