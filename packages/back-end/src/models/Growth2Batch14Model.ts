import mongoose, { Schema } from "mongoose";

export type Growth2Batch14FeatureId =
  | "R16-F66"
  | "R16-F67"
  | "R16-F68"
  | "R16-F69"
  | "R16-F70";

export type Growth2Batch14RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch14RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch14FeatureId;
  name: string;
  status: Growth2Batch14RecordStatus;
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

export interface Growth2Batch14LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch14FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch14CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch14FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch14RecordSchema = new Schema<Growth2Batch14RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F66", "R16-F67", "R16-F68", "R16-F69", "R16-F70"],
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
  { collection: "growth2_batch14_records", minimize: false },
);

growth2Batch14RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch14RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch14RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch14LedgerSchema = new Schema<Growth2Batch14LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F66", "R16-F67", "R16-F68", "R16-F69", "R16-F70"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch14_usage_ledger", minimize: false },
);

growth2Batch14LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch14LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch14CloudEventSchema = new Schema<Growth2Batch14CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F66", "R16-F67", "R16-F68", "R16-F69", "R16-F70"],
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
  { collection: "growth2_batch14_cloudevents", minimize: false },
);

growth2Batch14CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch14CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch14RecordModel =
  (mongoose.models.Growth2Batch14Record as
    | mongoose.Model<Growth2Batch14RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch14RecordDoc>(
    "Growth2Batch14Record",
    growth2Batch14RecordSchema,
  );

export const Growth2Batch14LedgerModel =
  (mongoose.models.Growth2Batch14Ledger as
    | mongoose.Model<Growth2Batch14LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch14LedgerDoc>(
    "Growth2Batch14Ledger",
    growth2Batch14LedgerSchema,
  );

export const Growth2Batch14CloudEventModel =
  (mongoose.models.Growth2Batch14CloudEvent as
    | mongoose.Model<Growth2Batch14CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch14CloudEventDoc>(
    "Growth2Batch14CloudEvent",
    growth2Batch14CloudEventSchema,
  );
