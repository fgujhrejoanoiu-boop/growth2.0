import mongoose, { Schema } from "mongoose";

export type Growth2Batch4FeatureId =
  | "R16-F16"
  | "R16-F17"
  | "R16-F18"
  | "R16-F19"
  | "R16-F20";

export type Growth2Batch4RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch4RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch4FeatureId;
  name: string;
  status: Growth2Batch4RecordStatus;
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

export interface Growth2Batch4LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch4FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch4CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch4FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch4RecordSchema = new Schema<Growth2Batch4RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F16", "R16-F17", "R16-F18", "R16-F19", "R16-F20"],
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
  { collection: "growth2_batch4_records", minimize: false },
);

growth2Batch4RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch4RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch4RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch4LedgerSchema = new Schema<Growth2Batch4LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F16", "R16-F17", "R16-F18", "R16-F19", "R16-F20"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch4_usage_ledger", minimize: false },
);

growth2Batch4LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch4LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch4CloudEventSchema = new Schema<Growth2Batch4CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F16", "R16-F17", "R16-F18", "R16-F19", "R16-F20"],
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
  { collection: "growth2_batch4_cloudevents", minimize: false },
);

growth2Batch4CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch4CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch4RecordModel =
  (mongoose.models.Growth2Batch4Record as
    | mongoose.Model<Growth2Batch4RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch4RecordDoc>(
    "Growth2Batch4Record",
    growth2Batch4RecordSchema,
  );

export const Growth2Batch4LedgerModel =
  (mongoose.models.Growth2Batch4Ledger as
    | mongoose.Model<Growth2Batch4LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch4LedgerDoc>(
    "Growth2Batch4Ledger",
    growth2Batch4LedgerSchema,
  );

export const Growth2Batch4CloudEventModel =
  (mongoose.models.Growth2Batch4CloudEvent as
    | mongoose.Model<Growth2Batch4CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch4CloudEventDoc>(
    "Growth2Batch4CloudEvent",
    growth2Batch4CloudEventSchema,
  );
