import mongoose, { Schema } from "mongoose";

export type Growth2Batch10FeatureId =
  | "R16-F46"
  | "R16-F47"
  | "R16-F48"
  | "R16-F49"
  | "R16-F50";

export type Growth2Batch10RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch10RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch10FeatureId;
  name: string;
  status: Growth2Batch10RecordStatus;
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

export interface Growth2Batch10LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch10FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch10CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch10FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch10RecordSchema = new Schema<Growth2Batch10RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F46", "R16-F47", "R16-F48", "R16-F49", "R16-F50"],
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
  { collection: "growth2_batch10_records", minimize: false },
);

growth2Batch10RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch10RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch10RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch10LedgerSchema = new Schema<Growth2Batch10LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F46", "R16-F47", "R16-F48", "R16-F49", "R16-F50"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch10_usage_ledger", minimize: false },
);

growth2Batch10LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch10LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch10CloudEventSchema = new Schema<Growth2Batch10CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F46", "R16-F47", "R16-F48", "R16-F49", "R16-F50"],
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
  { collection: "growth2_batch10_cloudevents", minimize: false },
);

growth2Batch10CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch10CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch10RecordModel =
  (mongoose.models.Growth2Batch10Record as
    | mongoose.Model<Growth2Batch10RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch10RecordDoc>(
    "Growth2Batch10Record",
    growth2Batch10RecordSchema,
  );

export const Growth2Batch10LedgerModel =
  (mongoose.models.Growth2Batch10Ledger as
    | mongoose.Model<Growth2Batch10LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch10LedgerDoc>(
    "Growth2Batch10Ledger",
    growth2Batch10LedgerSchema,
  );

export const Growth2Batch10CloudEventModel =
  (mongoose.models.Growth2Batch10CloudEvent as
    | mongoose.Model<Growth2Batch10CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch10CloudEventDoc>(
    "Growth2Batch10CloudEvent",
    growth2Batch10CloudEventSchema,
  );
