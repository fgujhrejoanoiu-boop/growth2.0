import { z } from "zod";

export const growth2Batch3FeatureIdSchema = z.enum([
  "R16-F11",
  "R16-F12",
  "R16-F13",
  "R16-F14",
  "R16-F15",
]);

export const growth2F11SpanSchema = z.object({
  spanId: z.string().min(1).max(64),
  operation: z.string().min(1).max(128),
  durationMs: z.number().nonnegative().finite(),
  isError: z.boolean(),
  costUnits: z.number().nonnegative().finite(),
});

export const growth2F11ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  serviceKey: z.string().min(1).max(128),
  baseHeadSampleRate: z.number().min(0).max(1),
  highLatencyThresholdMs: z.number().positive().finite(),
  costAnomalyThresholdUnits: z.number().positive().finite(),
  sloTargetAvailabilityPct: z.number().gt(90).lt(100).optional(),
  spans: z.array(growth2F11SpanSchema).min(1).max(500),
});

export const growth2F12SchemaPropertySchema = z.object({
  name: z.string().min(1).max(64),
  type: z.enum(["string", "number", "boolean", "object", "array"]),
  required: z.boolean(),
});

export const growth2F12ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  toolName: z.string().min(1).max(128),
  schemaVersion: z.string().min(1).max(32),
  riskLevel: z.enum(["read", "write", "destructive"]),
  requiredCapabilities: z.array(z.string().min(1).max(64)).max(50),
  grantedCapabilities: z.array(z.string().min(1).max(64)).max(50),
  schemaProperties: z.array(growth2F12SchemaPropertySchema).max(100),
  additionalPropertiesAllowed: z.boolean().optional(),
  argumentsPayload: z.record(z.string(), z.unknown()),
  humanApprovalToken: z.string().min(1).max(256).optional(),
});

export const growth2F13StepSchema = z.object({
  id: z.string().min(1).max(64),
  action: z.string().min(1).max(128),
});

export const growth2F13DepSchema = z.object({
  from: z.string().min(1).max(64),
  to: z.string().min(1).max(64),
});

export const growth2F13ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  workflowKey: z.string().min(1).max(128),
  eventType: z.string().min(1).max(160),
  eventSource: z.string().min(1).max(160),
  subject: z.string().min(1).max(160),
  attempt: z.number().int().min(0).max(20).optional(),
  maxRetries: z.number().int().min(1).max(20).optional(),
  steps: z.array(growth2F13StepSchema).min(1).max(100),
  dependencies: z.array(growth2F13DepSchema).max(200).optional(),
  payload: z.record(z.string(), z.unknown()),
});

export const growth2F14DocSchema = z.object({
  id: z.string().min(1).max(64),
  tenantId: z.string().min(1).max(128),
  text: z.string().min(1).max(4000),
  vector: z.array(z.number().finite()).min(1).max(256),
});

export const growth2F14ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  indexKey: z.string().min(1).max(128),
  queryText: z.string().min(1).max(1000),
  queryVector: z.array(z.number().finite()).min(1).max(256),
  topK: z.number().int().min(1).max(100).optional(),
  rrfK: z.number().int().min(1).max(500).optional(),
  documents: z.array(growth2F14DocSchema).max(500),
});

export const growth2F15EndpointSchema = z.object({
  method: z.string().min(1).max(16),
  path: z.string().min(1).max(256),
  requiredFields: z.array(z.string().min(1).max(64)).max(100),
});

export const growth2F15IdorProbeSchema = z.object({
  probeId: z.string().min(1).max(64),
  expectedStatus: z.number().int().min(100).max(599),
  actualStatus: z.number().int().min(100).max(599),
});

export const growth2F15ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  pipelineKey: z.string().min(1).max(128),
  baselineEndpoints: z.array(growth2F15EndpointSchema).max(200),
  candidateEndpoints: z.array(growth2F15EndpointSchema).max(200),
  idorProbes: z.array(growth2F15IdorProbeSchema).max(200),
  baselineP95Ms: z.number().nonnegative().finite(),
  candidateP95Ms: z.number().nonnegative().finite(),
  maxP95RegressionPct: z.number().nonnegative().max(1000).optional(),
  errorRatePct: z.number().min(0).max(100),
  maxErrorRatePct: z.number().min(0).max(100).optional(),
});
