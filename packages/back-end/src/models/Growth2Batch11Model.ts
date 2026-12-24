import mongoose, { Schema } from "mongoose";

export type Growth2Batch11FeatureId =
  | "R16-F51"
  | "R16-F52"
  | "R16-F53"
  | "R16-F54"
  | "R16-F55";

export type Growth2Batch11RecordStatus =
  | "ACTIVE"
  | "DEGRADED_FALLBACK"
  | "ARCHIVED"
  | "DELETED";

export interface Growth2Batch11RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch11FeatureId;
  name: string;
  status: Growth2Batch11RecordStatus;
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

export interface Growth2Batch11LedgerDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch11FeatureId;
  recordId: string;
  unitsConsumed: number;
  recordedAt: Date;
}

export interface Growth2Batch11CloudEventDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch11FeatureId;
  recordId: string;
  specversion: string;
  type: string;
  source: string;
  subject: string;
  time: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch11RecordSchema = new Schema<Growth2Batch11RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F51", "R16-F52", "R16-F53", "R16-F54", "R16-F55"],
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
  { collection: "growth2_batch11_records", minimize: false },
);

growth2Batch11RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch11RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch11RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  createdAt: -1,
});

const growth2Batch11LedgerSchema = new Schema<Growth2Batch11LedgerDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F51", "R16-F52", "R16-F53", "R16-F54", "R16-F55"],
    },
    recordId: { type: String, required: true },
    unitsConsumed: { type: Number, required: true, min: 0 },
    recordedAt: { type: Date, required: true },
  },
  { collection: "growth2_batch11_usage_ledger", minimize: false },
);

growth2Batch11LedgerSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch11LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch11CloudEventSchema = new Schema<Growth2Batch11CloudEventDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F51", "R16-F52", "R16-F53", "R16-F54", "R16-F55"],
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
  { collection: "growth2_batch11_cloudevents", minimize: false },
);

growth2Batch11CloudEventSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch11CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch11RecordModel =
  (mongoose.models.Growth2Batch11Record as
    | mongoose.Model<Growth2Batch11RecordDoc>
    | undefined) ??
  mongoose.model<Growth2Batch11RecordDoc>(
    "Growth2Batch11Record",
    growth2Batch11RecordSchema,
  );

export const Growth2Batch11LedgerModel =
  (mongoose.models.Growth2Batch11Ledger as
    | mongoose.Model<Growth2Batch11LedgerDoc>
    | undefined) ??
  mongoose.model<Growth2Batch11LedgerDoc>(
    "Growth2Batch11Ledger",
    growth2Batch11LedgerSchema,
  );

export const Growth2Batch11CloudEventModel =
  (mongoose.models.Growth2Batch11CloudEvent as
    | mongoose.Model<Growth2Batch11CloudEventDoc>
    | undefined) ??
  mongoose.model<Growth2Batch11CloudEventDoc>(
    "Growth2Batch11CloudEvent",
    growth2Batch11CloudEventSchema,
  );
