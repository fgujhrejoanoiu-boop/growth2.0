import { createHmac } from "node:crypto";
import {
  evaluateMcpToolInvocation,
  McpToolInvocationInput,
} from "../../src/services/growth2/r16F12McpToolContractEngine";

const TEST_SIGNING_SECRET = "unit-test-mcp-signing-secret-r16f12";

function buildBaseInput(
  overrides: Partial<McpToolInvocationInput> = {},
): McpToolInvocationInput {
  return {
    tenantId: "org_tenant_alpha",
    toolName: "experiments.getMetric",
    schemaVersion: "1.2.0",
    riskLevel: "read",
    requiredCapabilities: ["experiments:read"],
    grantedCapabilities: ["experiments:read", "experiments:write"],
    schemaProperties: [
      { name: "experimentId", type: "string", required: true },
      { name: "lookbackDays", type: "number", required: false },
      { name: "includeDrafts", type: "boolean", required: false },
    ],
    argumentsPayload: {
      experimentId: "exp_12345",
      lookbackDays: 14,
      includeDrafts: false,
    },
    ...overrides,
  };
}

describe("r16F12McpToolContractEngine", () => {
  it("approves valid read and write invocations with valid schema and capabilities", () => {
    const readResult = evaluateMcpToolInvocation(
      buildBaseInput(),
      TEST_SIGNING_SECRET,
    );
    expect(readResult.decision).toBe("approved");
    expect(readResult.degradedFallback).toBe(false);
    expect(readResult.schemaErrors).toEqual([]);
    expect(readResult.missingCapabilities).toEqual([]);
    expect(readResult.requiresHumanApproval).toBe(false);
    expect(readResult.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(readResult.contractSignature).toMatch(/^[a-f0-9]{64}$/);

    const writeResult = evaluateMcpToolInvocation(
      buildBaseInput({
        toolName: "experiments.updateConfig",
        riskLevel: "write",
        requiredCapabilities: ["experiments:write"],
        schemaProperties: [
          { name: "experimentId", type: "string", required: true },
          { name: "tags", type: "array", required: true },
          { name: "metadata", type: "object", required: false },
        ],
        argumentsPayload: {
          experimentId: "exp_12345",
          tags: ["pricing", "q4"],
          metadata: { owner: "growth" },
        },
      }),
      TEST_SIGNING_SECRET,
    );
    expect(writeResult.decision).toBe("approved");
    expect(writeResult.degradedFallback).toBe(false);
    expect(writeResult.schemaErrors).toEqual([]);
    expect(writeResult.missingCapabilities).toEqual([]);
  });

  it("rejects missing required argument, type mismatch, and unknown keys with rejected_schema", () => {
    const result = evaluateMcpToolInvocation(
      buildBaseInput({
        argumentsPayload: {
          lookbackDays: "fourteen",
          unexpectedField: true,
        },
      }),
      TEST_SIGNING_SECRET,
    );

    expect(result.decision).toBe("rejected_schema");
    expect(result.schemaErrors).toEqual([
      "Missing required argument: experimentId",
      'Invalid type for argument "lookbackDays": expected number',
      "Unknown argument not allowed by schema: unexpectedField",
    ]);
    expect(result.degradedFallback).toBe(false);
  });

  it("allows unknown keys when additionalPropertiesAllowed is true", () => {
    const result = evaluateMcpToolInvocation(
      buildBaseInput({
        additionalPropertiesAllowed: true,
        argumentsPayload: {
          experimentId: "exp_12345",
          extraKey: "allowed",
        },
      }),
      TEST_SIGNING_SECRET,
    );

    expect(result.decision).toBe("approved");
    expect(result.schemaErrors).toEqual([]);
  });

  it("rejects invocations with missing capabilities as rejected_capability", () => {
    const result = evaluateMcpToolInvocation(
      buildBaseInput({
        riskLevel: "write",
        requiredCapabilities: ["experiments:write", "experiments:admin"],
        grantedCapabilities: ["experiments:read"],
      }),
      TEST_SIGNING_SECRET,
    );

    expect(result.decision).toBe("rejected_capability");
    expect(result.missingCapabilities).toEqual([
      "experiments:write",
      "experiments:admin",
    ]);
  });

  it("requires humanApprovalToken for destructive tools (pending_approval vs approved)", () => {
    const pendingResult = evaluateMcpToolInvocation(
      buildBaseInput({
        toolName: "experiments.delete",
        riskLevel: "destructive",
        requiredCapabilities: ["experiments:delete"],
        grantedCapabilities: ["experiments:delete"],
      }),
      TEST_SIGNING_SECRET,
    );

    expect(pendingResult.decision).toBe("pending_approval");
    expect(pendingResult.requiresHumanApproval).toBe(true);

    const approvedResult = evaluateMcpToolInvocation(
      buildBaseInput({
        toolName: "experiments.delete",
        riskLevel: "destructive",
        requiredCapabilities: ["experiments:delete"],
        grantedCapabilities: ["experiments:delete"],
        humanApprovalToken: "hitl_token_98765",
      }),
      TEST_SIGNING_SECRET,
    );

    expect(approvedResult.decision).toBe("approved");
    expect(approvedResult.requiresHumanApproval).toBe(true);
  });

  it("allows read tools in degraded mode while denying write and destructive tools", () => {
    const readResult = evaluateMcpToolInvocation(
      buildBaseInput({ riskLevel: "read" }),
      TEST_SIGNING_SECRET,
      true,
    );
    expect(readResult.decision).toBe("approved");
    expect(readResult.degradedFallback).toBe(false);

    const writeResult = evaluateMcpToolInvocation(
      buildBaseInput({
        riskLevel: "write",
        requiredCapabilities: ["experiments:write"],
      }),
      TEST_SIGNING_SECRET,
      true,
    );
    expect(writeResult.decision).toBe("denied_degraded");
    expect(writeResult.degradedFallback).toBe(true);

    const destructiveResult = evaluateMcpToolInvocation(
      buildBaseInput({
        riskLevel: "destructive",
        requiredCapabilities: ["experiments:delete"],
        grantedCapabilities: ["experiments:delete"],
        humanApprovalToken: "hitl_token_98765",
      }),
      TEST_SIGNING_SECRET,
      true,
    );
    expect(destructiveResult.decision).toBe("denied_degraded");
    expect(destructiveResult.degradedFallback).toBe(true);
  });

  it("verifies HMAC-SHA256 contractSignature and rejects empty signing secrets", () => {
    const result = evaluateMcpToolInvocation(
      buildBaseInput(),
      TEST_SIGNING_SECRET,
    );

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(result.auditChecksum)
      .digest("hex");

    expect(result.contractSignature).toBe(expectedSignature);

    expect(() => evaluateMcpToolInvocation(buildBaseInput(), "   ")).toThrow(
      "signingSecret must be a non-empty string",
    );
  });
});
