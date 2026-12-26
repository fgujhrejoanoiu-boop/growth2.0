import type mongoose from "mongoose";
import {
  Growth2Batch9CloudEventDoc,
  Growth2Batch9CloudEventModel,
  Growth2Batch9FeatureId,
  Growth2Batch9LedgerDoc,
  Growth2Batch9LedgerModel,
  Growth2Batch9RecordDoc,
  Growth2Batch9RecordModel,
  Growth2Batch9RecordStatus,
} from "back-end/src/models/Growth2Batch9Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch9RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch9RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch9LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch9CloudEventDoc>;
}

export interface CreateBatch9RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch9FeatureId;
  readonly name: string;
  readonly status: Growth2Batch9RecordStatus;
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

export interface UpdateBatch9RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch9FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch9MongoRepository extends Growth2Repository<Growth2Batch9RecordDoc> {
  constructor(models?: Growth2Batch9RepositoryModels) {
    super(9, {
      records: models?.recordModel ?? Growth2Batch9RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch9LedgerModel,
      events: models?.eventModel ?? Growth2Batch9CloudEventModel,
    });
  }
}
