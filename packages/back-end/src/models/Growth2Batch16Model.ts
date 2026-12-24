import mongoose, { Schema } from "mongoose";

export type Growth2Batch16FeatureId =
  | "R16-F76"
  | "R16-F77"
  | "R16-F78"
  | "R16-F79"
  | "R16-F80";

export type Growth2Batch16RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch16RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch16FeatureId;
  name: string;
  status: Growth2Batch16RecordStatus;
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

export interface Growth2Batch16LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch16FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch16CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch16FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch16RecordSchema = new Schema<Growth2Batch16RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F76", "R16-F77", "R16-F78", "R16-F79", "R16-F80"],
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
  { collection: "growth2_batch16_records", minimize: false },
);

growth2Batch16RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch16RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch16RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch16LedgerSchema = new Schema<Growth2Batch16LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F76", "R16-F77", "R16-F78", "R16-F79", "R16-F80"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch16_usage_ledger", minimize: false },
);

growth2Batch16LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch16LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch16CloudEventSchema = new Schema<Growth2Batch16CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F76", "R16-F77", "R16-F78", "R16-F79", "R16-F80"],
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
  { collection: "growth2_batch16_cloudevents", minimize: false },
);

growth2Batch16CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch16CloudEventSchema.index({
  tenantId: 1,
  recordId: 1,
  createdAt: -1,
});

export const Growth2Batch16RecordModel =
  (mongoose.models
    .Growth2Batch16Record as mongoose.Model<Growth2Batch16RecordDoc>) ||
  mongoose.model<Growth2Batch16RecordDoc>(
    "Growth2Batch16Record",
    growth2Batch16RecordSchema,
  );

export const Growth2Batch16LedgerModel =
  (mongoose.models
    .Growth2Batch16Ledger as mongoose.Model<Growth2Batch16LedgerDoc>) ||
  mongoose.model<Growth2Batch16LedgerDoc>(
    "Growth2Batch16Ledger",
    growth2Batch16LedgerSchema,
  );

export const Growth2Batch16CloudEventModel =
  (mongoose.models
    .Growth2Batch16CloudEvent as mongoose.Model<Growth2Batch16CloudEventDoc>) ||
  mongoose.model<Growth2Batch16CloudEventDoc>(
    "Growth2Batch16CloudEvent",
    growth2Batch16CloudEventSchema,
  );
