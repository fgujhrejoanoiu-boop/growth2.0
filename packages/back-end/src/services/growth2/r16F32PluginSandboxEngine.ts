import { createHash, createHmac } from "node:crypto";

export type PluginHookPoint =
  | "on_flag_eval"
  | "on_experiment_assign"
  | "on_metric_ingest";

export type PluginAllowedCapability =
  | "read_flags"
  | "read_metrics"
  | "emit_webhook"
  | "transform_payload";

export type PluginSandboxDecision =
  | "executed_sandboxed"
  | "denied_capability_violation"
  | "degraded_plugins_disabled";

export interface PluginSandboxInput {
  tenantId: string;
  pluginId: string;
  hookPoint: PluginHookPoint;
  requestedCapabilities: ReadonlyArray<string>;
  memoryLimitMb?: number;
  payloadKeys: ReadonlyArray<string>;
}

export interface PluginSandboxOutput {
  tenantId: string;
  pluginId: string;
  hookPoint: PluginHookPoint;
  memoryLimitMb: number;
  grantedCapabilities: ReadonlyArray<PluginAllowedCapability>;
  deniedCapabilities: ReadonlyArray<string>;
  payloadKeys: ReadonlyArray<string>;
  sandboxDecision: PluginSandboxDecision;
  executed: boolean;
  degradedFallback: boolean;
  estimatedColdStartMs: number;
  slaMet: boolean;
  auditChecksum: string;
  pluginSignature: string;
}

export const ALLOWED_PLUGIN_CAPABILITIES: ReadonlyArray<PluginAllowedCapability> =
  Object.freeze([
    "read_flags",
    "read_metrics",
    "emit_webhook",
    "transform_payload",
  ]);

const ALLOWED_CAPABILITY_SET: ReadonlySet<string> = new Set<string>(
  ALLOWED_PLUGIN_CAPABILITIES,
);

const DEFAULT_MEMORY_LIMIT_MB = 64;
const MIN_MEMORY_LIMIT_MB = 16;
const MAX_MEMORY_LIMIT_MB = 256;
const EXECUTED_COLD_START_MS = 12;
const COLD_START_SLA_MS = 20;

function isAllowedCapability(
  capability: string,
): capability is PluginAllowedCapability {
  return ALLOWED_CAPABILITY_SET.has(capability);
}

function clampMemoryLimitMb(memoryLimitMb?: number): number {
  if (typeof memoryLimitMb !== "number" || !Number.isFinite(memoryLimitMb)) {
    return DEFAULT_MEMORY_LIMIT_MB;
  }
  return Math.min(
    MAX_MEMORY_LIMIT_MB,
    Math.max(MIN_MEMORY_LIMIT_MB, memoryLimitMb),
  );
}

function dedupeAndSort(items: ReadonlyArray<string>): string[] {
  return Array.from(new Set(items)).sort((a, b) => a.localeCompare(b));
}

function buildCanonicalAuditPayload(params: {
  tenantId: string;
  pluginId: string;
  hookPoint: PluginHookPoint;
  memoryLimitMb: number;
  grantedCapabilities: ReadonlyArray<PluginAllowedCapability>;
  deniedCapabilities: ReadonlyArray<string>;
  payloadKeys: ReadonlyArray<string>;
  sandboxDecision: PluginSandboxDecision;
  executed: boolean;
  degradedFallback: boolean;
  estimatedColdStartMs: number;
  slaMet: boolean;
}): string {
  return JSON.stringify(params);
}

export function evaluatePluginSandboxHook(
  input: PluginSandboxInput,
  signingSecret: string,
  degraded?: boolean,
): PluginSandboxOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("signingSecret must be a non-empty string");
  }

  const normalizedRequested = dedupeAndSort(input.requestedCapabilities);
  const grantedCapabilities: PluginAllowedCapability[] = [];
  const deniedCapabilities: string[] = [];

  for (const capability of normalizedRequested) {
    if (isAllowedCapability(capability)) {
      grantedCapabilities.push(capability);
    } else {
      deniedCapabilities.push(capability);
    }
  }

  const memoryLimitMb = clampMemoryLimitMb(input.memoryLimitMb);
  const payloadKeys = dedupeAndSort(input.payloadKeys);

  let sandboxDecision: PluginSandboxDecision;
  let executed: boolean;
  let degradedFallback: boolean;

  if (deniedCapabilities.length > 0) {
    sandboxDecision = "denied_capability_violation";
    executed = false;
    degradedFallback = false;
  } else if (degraded === true) {
    sandboxDecision = "degraded_plugins_disabled";
    executed = false;
    degradedFallback = true;
  } else {
    sandboxDecision = "executed_sandboxed";
    executed = true;
    degradedFallback = false;
  }

  const estimatedColdStartMs = executed ? EXECUTED_COLD_START_MS : 0;
  const slaMet = estimatedColdStartMs < COLD_START_SLA_MS;

  const canonicalPayload = buildCanonicalAuditPayload({
    tenantId: input.tenantId,
    pluginId: input.pluginId,
    hookPoint: input.hookPoint,
    memoryLimitMb,
    grantedCapabilities,
    deniedCapabilities,
    payloadKeys,
    sandboxDecision,
    executed,
    degradedFallback,
    estimatedColdStartMs,
    slaMet,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const pluginSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    tenantId: input.tenantId,
    pluginId: input.pluginId,
    hookPoint: input.hookPoint,
    memoryLimitMb,
    grantedCapabilities,
    deniedCapabilities,
    payloadKeys,
    sandboxDecision,
    executed,
    degradedFallback,
    estimatedColdStartMs,
    slaMet,
    auditChecksum,
    pluginSignature,
  };
}
