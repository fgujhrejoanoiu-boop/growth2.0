import type mongoose from "mongoose";
import {
  Growth2Batch7CloudEventDoc,
  Growth2Batch7CloudEventModel,
  Growth2Batch7FeatureId,
  Growth2Batch7LedgerDoc,
  Growth2Batch7LedgerModel,
  Growth2Batch7RecordDoc,
  Growth2Batch7RecordModel,
  Growth2Batch7RecordStatus,
} from "back-end/src/models/Growth2Batch7Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch7RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch7RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch7LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch7CloudEventDoc>;
}

export interface CreateBatch7RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch7FeatureId;
  readonly name: string;
  readonly status: Growth2Batch7RecordStatus;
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

export interface UpdateBatch7RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch7FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch7MongoRepository extends Growth2Repository<Growth2Batch7RecordDoc> {
  constructor(models?: Growth2Batch7RepositoryModels) {
    super(7, {
      records: models?.recordModel ?? Growth2Batch7RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch7LedgerModel,
      events: models?.eventModel ?? Growth2Batch7CloudEventModel,
    });
  }
}
