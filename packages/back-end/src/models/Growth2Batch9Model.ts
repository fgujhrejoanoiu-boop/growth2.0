import mongoose, { Schema } from "mongoose";

export type Growth2Batch9FeatureId =
  | "R16-F41"
  | "R16-F42"
  | "R16-F43"
  | "R16-F44"
  | "R16-F45";

export type Growth2Batch9RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch9RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch9FeatureId;
  name: string;
  status: Growth2Batch9RecordStatus;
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

export interface Growth2Batch9LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch9FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch9CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch9FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch9RecordSchema = new Schema<Growth2Batch9RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F41", "R16-F42", "R16-F43", "R16-F44", "R16-F45"],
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
  { collection: "growth2_batch9_records", minimize: false },
);

growth2Batch9RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch9RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch9RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch9LedgerSchema = new Schema<Growth2Batch9LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F41", "R16-F42", "R16-F43", "R16-F44", "R16-F45"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch9_usage_ledger", minimize: false },
);

growth2Batch9LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch9LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch9CloudEventSchema = new Schema<Growth2Batch9CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F41", "R16-F42", "R16-F43", "R16-F44", "R16-F45"],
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
  { collection: "growth2_batch9_cloudevents", minimize: false },
);

growth2Batch9CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch9CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch9RecordModel =
  (mongoose.models.Growth2Batch9Record as
    | mongoose.Model<Growth2Batch9RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch9RecordDoc>(
    "Growth2Batch9Record",
    growth2Batch9RecordSchema,
  );

export const Growth2Batch9LedgerModel =
  (mongoose.models.Growth2Batch9Ledger as
    | mongoose.Model<Growth2Batch9LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch9LedgerDoc>(
    "Growth2Batch9Ledger",
    growth2Batch9LedgerSchema,
  );

export const Growth2Batch9CloudEventModel =
  (mongoose.models.Growth2Batch9CloudEvent as
    | mongoose.Model<Growth2Batch9CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch9CloudEventDoc>(
    "Growth2Batch9CloudEvent",
    growth2Batch9CloudEventSchema,
  );
