import mongoose, { Schema } from "mongoose";

export type Growth2Batch12FeatureId =
  | "R16-F56"
  | "R16-F57"
  | "R16-F58"
  | "R16-F59"
  | "R16-F60";

export type Growth2Batch12RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch12RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch12FeatureId;
  name: string;
  status: Growth2Batch12RecordStatus;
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

export interface Growth2Batch12LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch12FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch12CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch12FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch12RecordSchema = new Schema<Growth2Batch12RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F56", "R16-F57", "R16-F58", "R16-F59", "R16-F60"],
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
  { collection: "growth2_batch12_records", minimize: false },
);

growth2Batch12RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch12RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch12RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch12LedgerSchema = new Schema<Growth2Batch12LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F56", "R16-F57", "R16-F58", "R16-F59", "R16-F60"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch12_usage_ledger", minimize: false },
);

growth2Batch12LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch12LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch12CloudEventSchema = new Schema<Growth2Batch12CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F56", "R16-F57", "R16-F58", "R16-F59", "R16-F60"],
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
  { collection: "growth2_batch12_cloudevents", minimize: false },
);

growth2Batch12CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch12CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch12RecordModel =
  (mongoose.models.Growth2Batch12Record as
    | mongoose.Model<Growth2Batch12RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch12RecordDoc>(
    "Growth2Batch12Record",
    growth2Batch12RecordSchema,
  );

export const Growth2Batch12LedgerModel =
  (mongoose.models.Growth2Batch12Ledger as
    | mongoose.Model<Growth2Batch12LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch12LedgerDoc>(
    "Growth2Batch12Ledger",
    growth2Batch12LedgerSchema,
  );

export const Growth2Batch12CloudEventModel =
  (mongoose.models.Growth2Batch12CloudEvent as
    | mongoose.Model<Growth2Batch12CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch12CloudEventDoc>(
    "Growth2Batch12CloudEvent",
    growth2Batch12CloudEventSchema,
  );
