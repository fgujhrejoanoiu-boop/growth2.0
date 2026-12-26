import type mongoose from "mongoose";
import {
  Growth2Batch1CloudEventDoc,
  Growth2Batch1CloudEventModel,
  Growth2Batch1FeatureId,
  Growth2Batch1LedgerDoc,
  Growth2Batch1LedgerModel,
  Growth2Batch1RecordDoc,
  Growth2Batch1RecordModel,
  Growth2Batch1Status,
} from "back-end/src/models/Growth2Batch1Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch1Models {
  readonly recordModel: mongoose.Model<Growth2Batch1RecordDoc>;
  readonly ledgerModel: mongoose.Model<Growth2Batch1LedgerDoc>;
  readonly eventModel: mongoose.Model<Growth2Batch1CloudEventDoc>;
}

export interface CreateBatch1RecordParams {
  readonly id?: string;
  readonly tenantId: string;
  readonly featureId: Growth2Batch1FeatureId;
  readonly name: string;
  readonly status: Growth2Batch1Status;
  readonly idempotencyKey: string;
  readonly requestHash?: string;
  readonly payload: Record<string, unknown>;
  readonly result: Record<string, unknown>;
  readonly auditChecksum: string;
  readonly decisionHmac: string;
  readonly serverLatencyMs: number;
  readonly createdBy: string;
  readonly tokensConsumed: number;
  readonly cloudEvent: CloudEventEnvelope;
}

export interface UpdateBatch1RecordParams {
  readonly tenantId: string;
  readonly featureId: Growth2Batch1FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: Growth2Batch1Status;
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch1MongoRepository extends Growth2Repository<Growth2Batch1RecordDoc> {
  constructor(models?: Growth2Batch1Models) {
    super(1, {
      records: models?.recordModel ?? Growth2Batch1RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch1LedgerModel,
      events: models?.eventModel ?? Growth2Batch1CloudEventModel,
    });
  }
}
