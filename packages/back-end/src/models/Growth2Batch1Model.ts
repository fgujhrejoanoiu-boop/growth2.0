import mongoose from "mongoose";

export type Growth2Batch1FeatureId =
  | "R16-F01"
  | "R16-F02"
  | "R16-F03"
  | "R16-F04"
  | "R16-F05";

export type Growth2Batch1Status = "ACTIVE" | "DEGRADED_FALLBACK" | "ARCHIVED";

export interface Growth2Batch1RecordDoc {
  id: string;
  tenantId: string;
  featureId: Growth2Batch1FeatureId;
  name: string;
  status: Growth2Batch1Status;
  version: number;
  idempotencyKey: string;
  requestHash?: string;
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

export interface Growth2Batch1LedgerDoc {
  entryId: string;
  tenantId: string;
  featureId: Growth2Batch1FeatureId;
  recordId: string;
  actorId: string;
  tokensConsumed: number;
  entryChecksum: string;
  recordedAt: Date;
}

export interface Growth2Batch1CloudEventDoc {
  eventId: string;
  tenantId: string;
  recordId: string;
  eventType: string;
  source: string;
  specversion: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

const growth2Batch1RecordSchema = new mongoose.Schema<Growth2Batch1RecordDoc>(
  {
    id: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F01", "R16-F02", "R16-F03", "R16-F04", "R16-F05"],
    },
    name: { type: String, required: true },
    status: {
      type: String,
      required: true,
      enum: ["ACTIVE", "ARCHIVED", "DEGRADED_FALLBACK"],
    },
    version: { type: Number, required: true },
    idempotencyKey: { type: String, required: true },
    requestHash: { type: String, immutable: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    result: { type: mongoose.Schema.Types.Mixed, required: true },
    auditChecksum: { type: String, required: true },
    decisionHmac: { type: String, required: true },
    serverLatencyMs: { type: Number, required: true },
    createdBy: { type: String, required: true },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    minimize: false,
    collection: "growth2_batch1_records",
  },
);

growth2Batch1RecordSchema.index({ tenantId: 1, id: 1 }, { unique: true });
growth2Batch1RecordSchema.index(
  { tenantId: 1, featureId: 1, idempotencyKey: 1 },
  { unique: true },
);
growth2Batch1RecordSchema.index({
  tenantId: 1,
  featureId: 1,
  deletedAt: 1,
  updatedAt: -1,
});

const growth2Batch1LedgerSchema = new mongoose.Schema<Growth2Batch1LedgerDoc>(
  {
    entryId: { type: String, required: true },
    tenantId: { type: String, required: true },
    featureId: {
      type: String,
      required: true,
      enum: ["R16-F01", "R16-F02", "R16-F03", "R16-F04", "R16-F05"],
    },
    recordId: { type: String, required: true },
    actorId: { type: String, required: true },
    tokensConsumed: { type: Number, required: true },
    entryChecksum: { type: String, required: true },
    recordedAt: { type: Date, required: true },
  },
  {
    collection: "growth2_batch1_usage_ledger",
  },
);

growth2Batch1LedgerSchema.index({ tenantId: 1, entryId: 1 }, { unique: true });
growth2Batch1LedgerSchema.index({ tenantId: 1, featureId: 1, recordedAt: -1 });

const growth2Batch1CloudEventSchema =
  new mongoose.Schema<Growth2Batch1CloudEventDoc>(
    {
      eventId: { type: String, required: true },
      tenantId: { type: String, required: true },
      recordId: { type: String, required: true },
      eventType: { type: String, required: true },
      source: { type: String, required: true },
      specversion: { type: String, required: true },
      data: { type: mongoose.Schema.Types.Mixed, required: true },
      createdAt: { type: Date, required: true },
    },
    {
      collection: "growth2_batch1_cloudevents",
    },
  );

growth2Batch1CloudEventSchema.index(
  { tenantId: 1, eventId: 1 },
  { unique: true },
);
growth2Batch1CloudEventSchema.index({ tenantId: 1, recordId: 1 });

export const Growth2Batch1RecordModel: mongoose.Model<Growth2Batch1RecordDoc> =
  (mongoose.models
    .Growth2Batch1Record as mongoose.Model<Growth2Batch1RecordDoc>) ||
  mongoose.model<Growth2Batch1RecordDoc>(
    "Growth2Batch1Record",
    growth2Batch1RecordSchema,
  );

export const Growth2Batch1LedgerModel: mongoose.Model<Growth2Batch1LedgerDoc> =
  (mongoose.models
    .Growth2Batch1Ledger as mongoose.Model<Growth2Batch1LedgerDoc>) ||
  mongoose.model<Growth2Batch1LedgerDoc>(
    "Growth2Batch1Ledger",
    growth2Batch1LedgerSchema,
  );

export const Growth2Batch1CloudEventModel: mongoose.Model<Growth2Batch1CloudEventDoc> =
  (mongoose.models
    .Growth2Batch1CloudEvent as mongoose.Model<Growth2Batch1CloudEventDoc>) ||
  mongoose.model<Growth2Batch1CloudEventDoc>(
    "Growth2Batch1CloudEvent",
    growth2Batch1CloudEventSchema,
  );
