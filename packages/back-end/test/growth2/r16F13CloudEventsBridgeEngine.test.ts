import { createHash, createHmac } from "node:crypto";
import {
  CloudEventsBridgeInput,
  planDurableWorkflowDispatch,
} from "../../src/services/growth2/r16F13CloudEventsBridgeEngine";

const TEST_SECRET = "unit-test-hmac-secret-key-2026";

function buildBaseInput(
  overrides: Partial<CloudEventsBridgeInput> = {},
): CloudEventsBridgeInput {
  return {
    tenantId: "tenant_alpha",
    workflowKey: "exp_rollout_bridge",
    eventType: "growth2.workflow.step.ready",
    eventSource: "urn:growth2:durable-bridge",
    subject: "experiment/exp_12345",
    steps: [
      { id: "notify", action: "send_webhook" },
      { id: "validate", action: "check_guardrails" },
      { id: "publish", action: "commit_outbox" },
    ],
    dependencies: [
      { from: "validate", to: "publish" },
      { from: "publish", to: "notify" },
    ],
    payload: {
      experimentId: "exp_12345",
      phase: "ramp_50",
    },
    ...overrides,
  };
}

describe("r16F13CloudEventsBridgeEngine", () => {
  it("orders a valid DAG topologically and emits a CloudEvents 1.0 envelope", () => {
    const input = buildBaseInput();
    const result = planDurableWorkflowDispatch(input, TEST_SECRET);

    expect(result.orderedSteps.map((s) => s.id)).toEqual([
      "validate",
      "publish",
      "notify",
    ]);
    expect(result.dispatchState).toBe("ready_for_dispatch");
    expect(result.degraded).toBe(false);
    expect(result.attempt).toBe(0);
    expect(result.maxRetries).toBe(5);
    expect(result.nextRetryDelayMs).toBe(500);

    expect(result.envelope.specversion).toBe("1.0");
    expect(result.envelope.datacontenttype).toBe("application/json");
    expect(result.envelope.type).toBe(input.eventType);
    expect(result.envelope.source).toBe(input.eventSource);
    expect(result.envelope.subject).toBe(input.subject);
    expect(result.envelope.id).toMatch(/^evt_[a-f0-9]{24}$/);
    expect(Number.isNaN(Date.parse(result.envelope.time))).toBe(false);
    expect(result.envelope.data).toEqual(input.payload);
  });

  it("throws CYCLIC_DAG when workflow dependencies contain a cycle", () => {
    const cyclicInput = buildBaseInput({
      steps: [
        { id: "a", action: "step_a" },
        { id: "b", action: "step_b" },
        { id: "c", action: "step_c" },
      ],
      dependencies: [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
        { from: "c", to: "a" },
      ],
    });

    expect(() => planDurableWorkflowDispatch(cyclicInput, TEST_SECRET)).toThrow(
      /CYCLIC_DAG/,
    );
  });

  it("computes exponential retry backoff capped at 60000ms and dead-letters at maxRetries", () => {
    const attempt1 = planDurableWorkflowDispatch(
      buildBaseInput({ attempt: 1, maxRetries: 5 }),
      TEST_SECRET,
    );
    expect(attempt1.nextRetryDelayMs).toBe(1000);
    expect(attempt1.dispatchState).toBe("ready_for_dispatch");

    const attempt4 = planDurableWorkflowDispatch(
      buildBaseInput({ attempt: 4, maxRetries: 5 }),
      TEST_SECRET,
    );
    expect(attempt4.nextRetryDelayMs).toBe(8000);
    expect(attempt4.dispatchState).toBe("ready_for_dispatch");

    const deadLetter = planDurableWorkflowDispatch(
      buildBaseInput({ attempt: 5, maxRetries: 5 }),
      TEST_SECRET,
    );
    expect(deadLetter.nextRetryDelayMs).toBe(16000);
    expect(deadLetter.dispatchState).toBe("dead_letter");

    const capped = planDurableWorkflowDispatch(
      buildBaseInput({ attempt: 10, maxRetries: 12 }),
      TEST_SECRET,
    );
    expect(capped.nextRetryDelayMs).toBe(60000);
    expect(capped.dispatchState).toBe("ready_for_dispatch");
  });

  it("sets dispatchState to queued_degraded when degraded mode is enabled", () => {
    const degradedResult = planDurableWorkflowDispatch(
      buildBaseInput({ attempt: 1, maxRetries: 5 }),
      TEST_SECRET,
      true,
    );
    expect(degradedResult.dispatchState).toBe("queued_degraded");
    expect(degradedResult.degraded).toBe(true);

    const deadLetterOverridesDegraded = planDurableWorkflowDispatch(
      buildBaseInput({ attempt: 5, maxRetries: 5 }),
      TEST_SECRET,
      true,
    );
    expect(deadLetterOverridesDegraded.dispatchState).toBe("dead_letter");
  });

  it("produces deterministic partitionKey and verifiable SHA-256 checksum / HMAC-SHA256 signature", () => {
    const input = buildBaseInput();
    const first = planDurableWorkflowDispatch(input, TEST_SECRET);
    const second = planDurableWorkflowDispatch(input, TEST_SECRET);

    const expectedPartitionKey = createHash("sha256")
      .update(`${input.tenantId}:${input.workflowKey}:${input.subject}`, "utf8")
      .digest("hex")
      .slice(0, 16);

    expect(first.partitionKey).toBe(expectedPartitionKey);
    expect(second.partitionKey).toBe(expectedPartitionKey);
    expect(first.partitionKey).toMatch(/^[a-f0-9]{16}$/);

    expect(first.auditChecksum).toBe(second.auditChecksum);
    expect(first.auditChecksum).toMatch(/^[a-f0-9]{64}$/);

    const expectedSignature = createHmac("sha256", TEST_SECRET)
      .update(first.auditChecksum, "utf8")
      .digest("hex");

    expect(first.bridgeSignature).toBe(expectedSignature);
    expect(second.bridgeSignature).toBe(expectedSignature);

    const differentSecret = planDurableWorkflowDispatch(
      input,
      "another-signing-secret",
    );
    expect(differentSecret.bridgeSignature).not.toBe(first.bridgeSignature);
  });
});
