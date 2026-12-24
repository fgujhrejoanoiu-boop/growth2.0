import mongoose, { Schema } from "mongoose";

export type Growth2Batch5FeatureId =
  | "R16-F21"
  | "R16-F22"
  | "R16-F23"
  | "R16-F24"
  | "R16-F25";

export type Growth2Batch5RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch5RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch5FeatureId;
  name: string;
  status: Growth2Batch5RecordStatus;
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

export interface Growth2Batch5LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch5FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch5CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch5FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch5RecordSchema = new Schema<Growth2Batch5RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F21", "R16-F22", "R16-F23", "R16-F24", "R16-F25"],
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
  { collection: "growth2_batch5_records", minimize: false },
);

growth2Batch5RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch5RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch5RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch5LedgerSchema = new Schema<Growth2Batch5LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F21", "R16-F22", "R16-F23", "R16-F24", "R16-F25"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch5_usage_ledger", minimize: false },
);

growth2Batch5LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch5LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch5CloudEventSchema = new Schema<Growth2Batch5CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F21", "R16-F22", "R16-F23", "R16-F24", "R16-F25"],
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
  { collection: "growth2_batch5_cloudevents", minimize: false },
);

growth2Batch5CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch5CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch5RecordModel =
  (mongoose.models.Growth2Batch5Record as
    | mongoose.Model<Growth2Batch5RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch5RecordDoc>(
    "Growth2Batch5Record",
    growth2Batch5RecordSchema,
  );

export const Growth2Batch5LedgerModel =
  (mongoose.models.Growth2Batch5Ledger as
    | mongoose.Model<Growth2Batch5LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch5LedgerDoc>(
    "Growth2Batch5Ledger",
    growth2Batch5LedgerSchema,
  );

export const Growth2Batch5CloudEventModel =
  (mongoose.models.Growth2Batch5CloudEvent as
    | mongoose.Model<Growth2Batch5CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch5CloudEventDoc>(
    "Growth2Batch5CloudEvent",
    growth2Batch5CloudEventSchema,
  );
