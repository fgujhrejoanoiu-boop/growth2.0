import mongoose, { Schema } from "mongoose";

export type Growth2Batch3FeatureId =
  | "R16-F11"
  | "R16-F12"
  | "R16-F13"
  | "R16-F14"
  | "R16-F15";

export type Growth2Batch3RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch3RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch3FeatureId;
  name: string;
  status: Growth2Batch3RecordStatus;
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

export interface Growth2Batch3LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch3FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch3CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch3FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch3RecordSchema = new Schema<Growth2Batch3RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F11", "R16-F12", "R16-F13", "R16-F14", "R16-F15"],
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
  { collection: "growth2_batch3_records", minimize: false },
);

growth2Batch3RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch3RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch3RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch3LedgerSchema = new Schema<Growth2Batch3LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F11", "R16-F12", "R16-F13", "R16-F14", "R16-F15"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch3_usage_ledger", minimize: false },
);

growth2Batch3LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch3LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch3CloudEventSchema = new Schema<Growth2Batch3CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F11", "R16-F12", "R16-F13", "R16-F14", "R16-F15"],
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
  { collection: "growth2_batch3_cloudevents", minimize: false },
);

growth2Batch3CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch3CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch3RecordModel =
  (mongoose.models.Growth2Batch3Record as
    | mongoose.Model<Growth2Batch3RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch3RecordDoc>(
    "Growth2Batch3Record",
    growth2Batch3RecordSchema,
  );

export const Growth2Batch3LedgerModel =
  (mongoose.models.Growth2Batch3Ledger as
    | mongoose.Model<Growth2Batch3LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch3LedgerDoc>(
    "Growth2Batch3Ledger",
    growth2Batch3LedgerSchema,
  );

export const Growth2Batch3CloudEventModel =
  (mongoose.models.Growth2Batch3CloudEvent as
    | mongoose.Model<Growth2Batch3CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch3CloudEventDoc>(
    "Growth2Batch3CloudEvent",
    growth2Batch3CloudEventSchema,
  );
