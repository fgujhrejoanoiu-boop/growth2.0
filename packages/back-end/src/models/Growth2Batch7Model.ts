import mongoose, { Schema } from "mongoose";

export type Growth2Batch7FeatureId =
  | "R16-F31"
  | "R16-F32"
  | "R16-F33"
  | "R16-F34"
  | "R16-F35";

export type Growth2Batch7RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch7RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch7FeatureId;
  name: string;
  status: Growth2Batch7RecordStatus;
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

export interface Growth2Batch7LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch7FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch7CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch7FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch7RecordSchema = new Schema<Growth2Batch7RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F31", "R16-F32", "R16-F33", "R16-F34", "R16-F35"],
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
  { collection: "growth2_batch7_records", minimize: false },
);

growth2Batch7RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch7RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch7RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch7LedgerSchema = new Schema<Growth2Batch7LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F31", "R16-F32", "R16-F33", "R16-F34", "R16-F35"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch7_usage_ledger", minimize: false },
);

growth2Batch7LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch7LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch7CloudEventSchema = new Schema<Growth2Batch7CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F31", "R16-F32", "R16-F33", "R16-F34", "R16-F35"],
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
  { collection: "growth2_batch7_cloudevents", minimize: false },
);

growth2Batch7CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch7CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch7RecordModel =
  (mongoose.models.Growth2Batch7Record as
    | mongoose.Model<Growth2Batch7RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch7RecordDoc>(
    "Growth2Batch7Record",
    growth2Batch7RecordSchema,
  );

export const Growth2Batch7LedgerModel =
  (mongoose.models.Growth2Batch7Ledger as
    | mongoose.Model<Growth2Batch7LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch7LedgerDoc>(
    "Growth2Batch7Ledger",
    growth2Batch7LedgerSchema,
  );

export const Growth2Batch7CloudEventModel =
  (mongoose.models.Growth2Batch7CloudEvent as
    | mongoose.Model<Growth2Batch7CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch7CloudEventDoc>(
    "Growth2Batch7CloudEvent",
    growth2Batch7CloudEventSchema,
  );
