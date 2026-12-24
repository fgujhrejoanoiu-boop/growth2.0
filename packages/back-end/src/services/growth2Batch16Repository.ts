import type mongoose from "mongoose";
import {
  Growth2Batch16CloudEventDoc,
  Growth2Batch16CloudEventModel,
  Growth2Batch16FeatureId,
  Growth2Batch16LedgerDoc,
  Growth2Batch16LedgerModel,
  Growth2Batch16RecordDoc,
  Growth2Batch16RecordModel,
  Growth2Batch16RecordStatus,
} from "back-end/src/models/Growth2Batch16Model";
import type { CloudEventEnvelope } from "back-end/src/services/growth2ProdRuntime";
import { Growth2Repository } from "back-end/src/services/growth2Repository";

export interface Growth2Batch16RepositoryModels {
  readonly recordModel?: mongoose.Model<Growth2Batch16RecordDoc>;
  readonly ledgerModel?: mongoose.Model<Growth2Batch16LedgerDoc>;
  readonly eventModel?: mongoose.Model<Growth2Batch16CloudEventDoc>;
}

export interface CreateBatch16RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch16FeatureId;
  readonly name: string;
  readonly status: Growth2Batch16RecordStatus;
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

export interface UpdateBatch16RecordInput {
  readonly tenantId: string;
  readonly featureId: Growth2Batch16FeatureId;
  readonly id: string;
  readonly expectedVersion: number;
  readonly name?: string;
  readonly payload?: Record<string, unknown>;
  readonly status?: "ACTIVE" | "ARCHIVED" | "DEGRADED_FALLBACK";
  readonly auditChecksum: string;
  readonly decisionHmac: string;
}

export class Growth2Batch16MongoRepository extends Growth2Repository<Growth2Batch16RecordDoc> {
  constructor(models?: Growth2Batch16RepositoryModels) {
    super(16, {
      records: models?.recordModel ?? Growth2Batch16RecordModel,
      ledger: models?.ledgerModel ?? Growth2Batch16LedgerModel,
      events: models?.eventModel ?? Growth2Batch16CloudEventModel,
    });
  }
}
