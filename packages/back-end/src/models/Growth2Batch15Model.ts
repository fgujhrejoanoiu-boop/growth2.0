import mongoose, { Schema } from "mongoose";

export type Growth2Batch15FeatureId =
  | "R16-F71"
  | "R16-F72"
  | "R16-F73"
  | "R16-F74"
  | "R16-F75";

export type Growth2Batch15RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch15RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch15FeatureId;
  name: string;
  status: Growth2Batch15RecordStatus;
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

export interface Growth2Batch15LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch15FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch15CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch15FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch15RecordSchema = new Schema<Growth2Batch15RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F71", "R16-F72", "R16-F73", "R16-F74", "R16-F75"],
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
  { collection: "growth2_batch15_records", minimize: false },
);

growth2Batch15RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch15RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch15RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch15LedgerSchema = new Schema<Growth2Batch15LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F71", "R16-F72", "R16-F73", "R16-F74", "R16-F75"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch15_usage_ledger", minimize: false },
);

growth2Batch15LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch15LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch15CloudEventSchema = new Schema<Growth2Batch15CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F71", "R16-F72", "R16-F73", "R16-F74", "R16-F75"],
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
  { collection: "growth2_batch15_cloudevents", minimize: false },
);

growth2Batch15CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch15CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch15RecordModel =
  (mongoose.models.Growth2Batch15Record as
    | mongoose.Model<Growth2Batch15RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch15RecordDoc>(
    "Growth2Batch15Record",
    growth2Batch15RecordSchema,
  );

export const Growth2Batch15LedgerModel =
  (mongoose.models.Growth2Batch15Ledger as
    | mongoose.Model<Growth2Batch15LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch15LedgerDoc>(
    "Growth2Batch15Ledger",
    growth2Batch15LedgerSchema,
  );

export const Growth2Batch15CloudEventModel =
  (mongoose.models.Growth2Batch15CloudEvent as
    | mongoose.Model<Growth2Batch15CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch15CloudEventDoc>(
    "Growth2Batch15CloudEvent",
    growth2Batch15CloudEventSchema,
  );
