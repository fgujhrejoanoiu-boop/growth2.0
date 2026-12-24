import mongoose, { Schema } from "mongoose";

export type Growth2Batch13FeatureId =
  | "R16-F61"
  | "R16-F62"
  | "R16-F63"
  | "R16-F64"
  | "R16-F65";

export type Growth2Batch13RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch13RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch13FeatureId;
  name: string;
  status: Growth2Batch13RecordStatus;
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

export interface Growth2Batch13LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch13FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch13CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch13FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch13RecordSchema = new Schema<Growth2Batch13RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F61", "R16-F62", "R16-F63", "R16-F64", "R16-F65"],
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
  { collection: "growth2_batch13_records", minimize: false },
);

growth2Batch13RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch13RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch13RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch13LedgerSchema = new Schema<Growth2Batch13LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F61", "R16-F62", "R16-F63", "R16-F64", "R16-F65"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch13_usage_ledger", minimize: false },
);

growth2Batch13LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch13LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch13CloudEventSchema = new Schema<Growth2Batch13CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F61", "R16-F62", "R16-F63", "R16-F64", "R16-F65"],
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
  { collection: "growth2_batch13_cloudevents", minimize: false },
);

growth2Batch13CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch13CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch13RecordModel =
  (mongoose.models.Growth2Batch13Record as
    | mongoose.Model<Growth2Batch13RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch13RecordDoc>(
    "Growth2Batch13Record",
    growth2Batch13RecordSchema,
  );

export const Growth2Batch13LedgerModel =
  (mongoose.models.Growth2Batch13Ledger as
    | mongoose.Model<Growth2Batch13LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch13LedgerDoc>(
    "Growth2Batch13Ledger",
    growth2Batch13LedgerSchema,
  );

export const Growth2Batch13CloudEventModel =
  (mongoose.models.Growth2Batch13CloudEvent as
    | mongoose.Model<Growth2Batch13CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch13CloudEventDoc>(
    "Growth2Batch13CloudEvent",
    growth2Batch13CloudEventSchema,
  );
