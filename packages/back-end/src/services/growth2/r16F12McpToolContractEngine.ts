import { createHash, createHmac } from "node:crypto";

export type McpToolRiskLevel = "read" | "write" | "destructive";

export type McpSchemaPropertyType =
  | "string"
  | "number"
  | "boolean"
  | "object"
  | "array";

export interface McpSchemaProperty {
  name: string;
  type: McpSchemaPropertyType;
  required: boolean;
}

export type McpToolInvocationDecision =
  | "approved"
  | "pending_approval"
  | "rejected_schema"
  | "rejected_capability"
  | "denied_degraded";

export interface McpToolInvocationInput {
  tenantId: string;
  toolName: string;
  schemaVersion: string;
  riskLevel: McpToolRiskLevel;
  requiredCapabilities: ReadonlyArray<string>;
  grantedCapabilities: ReadonlyArray<string>;
  schemaProperties: ReadonlyArray<McpSchemaProperty>;
  additionalPropertiesAllowed?: boolean;
  argumentsPayload: Record<string, unknown>;
  humanApprovalToken?: string;
}

export interface McpToolInvocationOutput {
  tenantId: string;
  toolName: string;
  schemaVersion: string;
  riskLevel: McpToolRiskLevel;
  decision: McpToolInvocationDecision;
  degradedFallback: boolean;
  schemaErrors: ReadonlyArray<string>;
  missingCapabilities: ReadonlyArray<string>;
  requiresHumanApproval: boolean;
  auditChecksum: string;
  contractSignature: string;
}

function matchesSchemaType(
  value: unknown,
  expectedType: McpSchemaPropertyType,
): boolean {
  switch (expectedType) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "array":
      return Array.isArray(value);
    case "object":
      return (
        typeof value === "object" && value !== null && !Array.isArray(value)
      );
  }
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = canonicalizeValue(record[key]);
    }
    return sorted;
  }
  return value;
}

function validateArguments(
  argumentsPayload: Record<string, unknown>,
  schemaProperties: ReadonlyArray<McpSchemaProperty>,
  additionalPropertiesAllowed: boolean,
): string[] {
  const schemaErrors: string[] = [];
  const allowedKeys = new Set<string>();

  for (const prop of schemaProperties) {
    allowedKeys.add(prop.name);
    const hasKey = Object.prototype.hasOwnProperty.call(
      argumentsPayload,
      prop.name,
    );
    const value = hasKey ? argumentsPayload[prop.name] : undefined;

    if (!hasKey || value === undefined) {
      if (prop.required) {
        schemaErrors.push(`Missing required argument: ${prop.name}`);
      }
      continue;
    }

    if (!matchesSchemaType(value, prop.type)) {
      schemaErrors.push(
        `Invalid type for argument "${prop.name}": expected ${prop.type}`,
      );
    }
  }

  if (!additionalPropertiesAllowed) {
    for (const key of Object.keys(argumentsPayload)) {
      if (!allowedKeys.has(key)) {
        schemaErrors.push(`Unknown argument not allowed by schema: ${key}`);
      }
    }
  }

  return schemaErrors;
}

export function evaluateMcpToolInvocation(
  input: McpToolInvocationInput,
  signingSecret: string,
  degraded = false,
): McpToolInvocationOutput {
  if (signingSecret.trim().length === 0) {
    throw new Error("signingSecret must be a non-empty string");
  }

  const additionalPropertiesAllowed =
    input.additionalPropertiesAllowed ?? false;
  const schemaErrors = validateArguments(
    input.argumentsPayload,
    input.schemaProperties,
    additionalPropertiesAllowed,
  );

  const grantedSet = new Set<string>(input.grantedCapabilities);
  const missingCapabilities = input.requiredCapabilities.filter(
    (capability) => !grantedSet.has(capability),
  );

  const hasHumanApprovalToken =
    typeof input.humanApprovalToken === "string" &&
    input.humanApprovalToken.trim().length > 0;
  const requiresHumanApproval = input.riskLevel === "destructive";

  let decision: McpToolInvocationDecision;
  let degradedFallback = false;

  if (schemaErrors.length > 0) {
    decision = "rejected_schema";
  } else if (missingCapabilities.length > 0) {
    decision = "rejected_capability";
  } else if (degraded === true && input.riskLevel !== "read") {
    decision = "denied_degraded";
    degradedFallback = true;
  } else if (requiresHumanApproval && !hasHumanApprovalToken) {
    decision = "pending_approval";
  } else {
    decision = "approved";
  }

  const auditPayload = canonicalizeValue({
    tenantId: input.tenantId,
    toolName: input.toolName,
    schemaVersion: input.schemaVersion,
    riskLevel: input.riskLevel,
    decision,
    degradedFallback,
    schemaErrors,
    missingCapabilities,
    requiresHumanApproval,
    hasHumanApprovalToken,
    argumentsPayload: input.argumentsPayload,
  });

  const auditChecksum = createHash("sha256")
    .update(JSON.stringify(auditPayload))
    .digest("hex");

  const contractSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    tenantId: input.tenantId,
    toolName: input.toolName,
    schemaVersion: input.schemaVersion,
    riskLevel: input.riskLevel,
    decision,
    degradedFallback,
    schemaErrors,
    missingCapabilities,
    requiresHumanApproval,
    auditChecksum,
    contractSignature,
  };
}
