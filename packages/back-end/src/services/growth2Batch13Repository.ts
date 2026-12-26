import type mongoose from "mongoose";
import {
  Growth2Batch13CloudEventDoc,
  Growth2Batch13CloudEventModel,
  Growth2Batch13FeatureId,
  Growth2Batch13LedgerDoc,
  Growth2Batch13LedgerModel,
  Growth2Batch13RecordDoc,
  Growth2Batch13RecordModel,
  Growth2Batch13RecordStatus,
} from "back-end/src/models/Growth2Batch13Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch13RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch13RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch13LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch13CloudEventDoc>;
}

export interface CreateBatch13RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch13FeatureId;
  readonly name: string;
  readonly status: Growth2Batch13RecordStatus;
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

export interface UpdateBatch13RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch13FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch13MongoRepository extends Growth2Repository<Growth2Batch13RecordDoc> {
  constructor(models?: Growth2Batch13RepositoryModels) {
    super(13, {
      records: models?.recordModel ?? Growth2Batch13RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch13LedgerModel,
      events: models?.eventModel ?? Growth2Batch13CloudEventModel,
    });
  }
}
