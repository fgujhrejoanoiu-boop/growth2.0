import mongoose, { Schema } from "mongoose";

export type Growth2Batch6FeatureId =
  | "R16-F26"
  | "R16-F27"
  | "R16-F28"
  | "R16-F29"
  | "R16-F30";

export type Growth2Batch6RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch6RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch6FeatureId;
  name: string;
  status: Growth2Batch6RecordStatus;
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

export interface Growth2Batch6LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch6FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch6CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch6FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch6RecordSchema = new Schema<Growth2Batch6RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F26", "R16-F27", "R16-F28", "R16-F29", "R16-F30"],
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
  { collection: "growth2_batch6_records", minimize: false },
);

growth2Batch6RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch6RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch6RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch6LedgerSchema = new Schema<Growth2Batch6LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F26", "R16-F27", "R16-F28", "R16-F29", "R16-F30"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch6_usage_ledger", minimize: false },
);

growth2Batch6LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch6LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch6CloudEventSchema = new Schema<Growth2Batch6CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F26", "R16-F27", "R16-F28", "R16-F29", "R16-F30"],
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
  { collection: "growth2_batch6_cloudevents", minimize: false },
);

growth2Batch6CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch6CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch6RecordModel =
  (mongoose.models.Growth2Batch6Record as
    | mongoose.Model<Growth2Batch6RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch6RecordDoc>(
    "Growth2Batch6Record",
    growth2Batch6RecordSchema,
  );

export const Growth2Batch6LedgerModel =
  (mongoose.models.Growth2Batch6Ledger as
    | mongoose.Model<Growth2Batch6LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch6LedgerDoc>(
    "Growth2Batch6Ledger",
    growth2Batch6LedgerSchema,
  );

export const Growth2Batch6CloudEventModel =
  (mongoose.models.Growth2Batch6CloudEvent as
    | mongoose.Model<Growth2Batch6CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch6CloudEventDoc>(
    "Growth2Batch6CloudEvent",
    growth2Batch6CloudEventSchema,
  );
