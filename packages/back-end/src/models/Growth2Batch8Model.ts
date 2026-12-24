import mongoose, { Schema } from "mongoose";

export type Growth2Batch8FeatureId =
  | "R16-F36"
  | "R16-F37"
  | "R16-F38"
  | "R16-F39"
  | "R16-F40";

export type Growth2Batch8RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch8RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch8FeatureId;
  name: string;
  status: Growth2Batch8RecordStatus;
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

export interface Growth2Batch8LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch8FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch8CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch8FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch8RecordSchema = new Schema<Growth2Batch8RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F36", "R16-F37", "R16-F38", "R16-F39", "R16-F40"],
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
  { collection: "growth2_batch8_records", minimize: false },
);

growth2Batch8RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch8RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch8RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch8LedgerSchema = new Schema<Growth2Batch8LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F36", "R16-F37", "R16-F38", "R16-F39", "R16-F40"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch8_usage_ledger", minimize: false },
);

growth2Batch8LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch8LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch8CloudEventSchema = new Schema<Growth2Batch8CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F36", "R16-F37", "R16-F38", "R16-F39", "R16-F40"],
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
  { collection: "growth2_batch8_cloudevents", minimize: false },
);

growth2Batch8CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch8CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch8RecordModel =
  (mongoose.models.Growth2Batch8Record as
    | mongoose.Model<Growth2Batch8RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch8RecordDoc>(
    "Growth2Batch8Record",
    growth2Batch8RecordSchema,
  );

export const Growth2Batch8LedgerModel =
  (mongoose.models.Growth2Batch8Ledger as
    | mongoose.Model<Growth2Batch8LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch8LedgerDoc>(
    "Growth2Batch8Ledger",
    growth2Batch8LedgerSchema,
  );

export const Growth2Batch8CloudEventModel =
  (mongoose.models.Growth2Batch8CloudEvent as
    | mongoose.Model<Growth2Batch8CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch8CloudEventDoc>(
    "Growth2Batch8CloudEvent",
    growth2Batch8CloudEventSchema,
  );
