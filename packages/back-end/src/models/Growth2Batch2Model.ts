import mongoose, { Schema } from "mongoose";

export type Growth2Batch2FeatureId =
  | "R16-F06"
  | "R16-F07"
  | "R16-F08"
  | "R16-F09"
  | "R16-F10";

export type Growth2Batch2RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch2RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch2FeatureId;
  name: string;
  status: Growth2Batch2RecordStatus;
  idempotencyKey: string;
  requestHash?: string;
  version: number;
  payload: Record<string, unknown>;
  result: Record<string, unknown>;
  auditChecksum: string;
  decisionHmac: string;
  serverLatencyMs: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface Growth2Batch2LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch2FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch2CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch2FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch2RecordSchema = new Schema<Growth2Batch2RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F06", "R16-F07", "R16-F08", "R16-F09", "R16-F10"],
    },
    name: { type: String, required: true },
    status: {
      type: String,
      required: true,
      enum: ["ACTIVE", "DEGRADED_FALLBACK", "ARCHIVED", "DELETED"],
    },
    idempotencyKey: { type: String, required: true },
    requestHash: { type: String, immutable: true },
    version: { type: Number, required: true, min: 1 },
    payload: { type: Schema.Types.Mixed, required: true },
    result: { type: Schema.Types.Mixed, required: true },
    auditChecksum: { type: String, required: true },
    decisionHmac: { type: String, required: true },
    serverLatencyMs: { type: Number, required: true },
    createdBy: { type: String, required: true },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
    deletedAt: { type: Date, default: null },
  },
  { collection: "growth2_batch2_records", minimize: false },
);

growth2Batch2RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch2RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch2RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch2LedgerSchema = new Schema<Growth2Batch2LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F06", "R16-F07", "R16-F08", "R16-F09", "R16-F10"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch2_usage_ledger", minimize: false },
);

growth2Batch2LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch2LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch2CloudEventSchema = new Schema<Growth2Batch2CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F06", "R16-F07", "R16-F08", "R16-F09", "R16-F10"],
    },
    recordId: { type: String, required: true },
    specversion: { type: String, required: true },
    type: { type: String, required: true },
    source: { type: String, required: true },
    subject: { type: String, required: true },
    time: { type: String, required: true },
    data: { type: Schema.Types.Mixed, required: true },
    createdAt: { type: Date, required: true },
  },
  { collection: "growth2_batch2_cloudevents", minimize: false },
);

growth2Batch2CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch2CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch2RecordModel =
  (mongoose.models.Growth2Batch2Record as
    | mongoose.Model<Growth2Batch2RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch2RecordDoc>(
    "Growth2Batch2Record",
    growth2Batch2RecordSchema,
  );

export const Growth2Batch2LedgerModel =
  (mongoose.models.Growth2Batch2Ledger as
    | mongoose.Model<Growth2Batch2LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch2LedgerDoc>(
    "Growth2Batch2Ledger",
    growth2Batch2LedgerSchema,
  );

export const Growth2Batch2CloudEventModel =
  (mongoose.models.Growth2Batch2CloudEvent as
    | mongoose.Model<Growth2Batch2CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch2CloudEventDoc>(
    "Growth2Batch2CloudEvent",
    growth2Batch2CloudEventSchema,
  );
