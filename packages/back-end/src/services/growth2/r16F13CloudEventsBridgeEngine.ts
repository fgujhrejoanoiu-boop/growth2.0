import { createHash, createHmac } from "node:crypto";

export interface WorkflowStep {
  readonly id: string;
  readonly action: string;
}

export interface WorkflowDependency {
  readonly from: string;
  readonly to: string;
}

export interface CloudEventsBridgeInput {
  readonly tenantId: string;
  readonly workflowKey: string;
  readonly eventType: string;
  readonly eventSource: string;
  readonly subject: string;
  readonly attempt?: number;
  readonly maxRetries?: number;
  readonly steps: ReadonlyArray<WorkflowStep>;
  readonly dependencies?: ReadonlyArray<WorkflowDependency>;
  readonly payload: Record<string, unknown>;
}

export type CloudEventDispatchState =
  | "ready_for_dispatch"
  | "queued_degraded"
  | "dead_letter";

export interface CloudEventEnvelope {
  readonly specversion: "1.0";
  readonly id: string;
  readonly type: string;
  readonly source: string;
  readonly subject: string;
  readonly time: string;
  readonly datacontenttype: "application/json";
  readonly data: Record<string, unknown>;
}

export interface CloudEventsBridgeOutput {
  readonly partitionKey: string;
  readonly orderedSteps: ReadonlyArray<WorkflowStep>;
  readonly attempt: number;
  readonly maxRetries: number;
  readonly nextRetryDelayMs: number;
  readonly dispatchState: CloudEventDispatchState;
  readonly degraded: boolean;
  readonly envelope: CloudEventEnvelope;
  readonly auditChecksum: string;
  readonly bridgeSignature: string;
}

const DEFAULT_ATTEMPT = 0;
const DEFAULT_MAX_RETRIES = 5;
const BASE_RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 60_000;

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const entries = sortedKeys.map(
    (key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`,
  );
  return `{${entries.join(",")}}`;
}

function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

function topologicalSortSteps(
  steps: ReadonlyArray<WorkflowStep>,
  dependencies: ReadonlyArray<WorkflowDependency>,
): WorkflowStep[] {
  if (steps.length === 0) {
    throw new Error("INVALID_WORKFLOW: steps must be non-empty");
  }

  const stepById = new Map<string, WorkflowStep>();
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const step of steps) {
    if (!step.id || step.id.trim().length === 0) {
      throw new Error("INVALID_WORKFLOW: step id must be non-empty");
    }
    if (stepById.has(step.id)) {
      throw new Error(`INVALID_WORKFLOW: duplicate step id "${step.id}"`);
    }
    stepById.set(step.id, step);
    inDegree.set(step.id, 0);
    adjacency.set(step.id, []);
  }

  for (const dep of dependencies) {
    if (!stepById.has(dep.from)) {
      throw new Error(
        `INVALID_WORKFLOW: dependency source step "${dep.from}" not found`,
      );
    }
    if (!stepById.has(dep.to)) {
      throw new Error(
        `INVALID_WORKFLOW: dependency target step "${dep.to}" not found`,
      );
    }
    adjacency.get(dep.from)?.push(dep.to);
    inDegree.set(dep.to, (inDegree.get(dep.to) ?? 0) + 1);
  }

  const readyQueue: string[] = [];
  for (const [id, degree] of inDegree.entries()) {
    if (degree === 0) {
      readyQueue.push(id);
    }
  }
  readyQueue.sort();

  const ordered: WorkflowStep[] = [];
  while (readyQueue.length > 0) {
    const currentId = readyQueue.shift();
    if (currentId === undefined) {
      break;
    }
    const currentStep = stepById.get(currentId);
    if (currentStep) {
      ordered.push(currentStep);
    }
    const neighbors = adjacency.get(currentId) ?? [];
    for (const neighborId of neighbors) {
      const nextDegree = (inDegree.get(neighborId) ?? 0) - 1;
      inDegree.set(neighborId, nextDegree);
      if (nextDegree === 0) {
        readyQueue.push(neighborId);
        readyQueue.sort();
      }
    }
  }

  if (ordered.length !== steps.length) {
    throw new Error("CYCLIC_DAG: workflow steps contain a dependency cycle");
  }

  return ordered;
}

export function planDurableWorkflowDispatch(
  input: CloudEventsBridgeInput,
  signingSecret: string,
  degraded = false,
): CloudEventsBridgeOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("INVALID_SECRET: signingSecret must be a non-empty string");
  }

  const attempt = input.attempt ?? DEFAULT_ATTEMPT;
  const maxRetries = input.maxRetries ?? DEFAULT_MAX_RETRIES;
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new Error("INVALID_RETRY: attempt must be a non-negative integer");
  }
  if (!Number.isInteger(maxRetries) || maxRetries < 0) {
    throw new Error("INVALID_RETRY: maxRetries must be a non-negative integer");
  }

  const orderedSteps = topologicalSortSteps(
    input.steps,
    input.dependencies ?? [],
  );

  const partitionKey = sha256Hex(
    `${input.tenantId}:${input.workflowKey}:${input.subject}`,
  ).slice(0, 16);

  const nextRetryDelayMs = Math.min(
    MAX_RETRY_DELAY_MS,
    BASE_RETRY_DELAY_MS * Math.pow(2, attempt),
  );

  let dispatchState: CloudEventDispatchState;
  if (attempt >= maxRetries) {
    dispatchState = "dead_letter";
  } else if (degraded === true) {
    dispatchState = "queued_degraded";
  } else {
    dispatchState = "ready_for_dispatch";
  }

  const eventId = `evt_${sha256Hex(
    `${partitionKey}:${input.eventType}:${input.eventSource}:${attempt}`,
  ).slice(0, 24)}`;

  const envelope: CloudEventEnvelope = {
    specversion: "1.0",
    id: eventId,
    type: input.eventType,
    source: input.eventSource,
    subject: input.subject,
    time: new Date().toISOString(),
    datacontenttype: "application/json",
    data: input.payload,
  };

  const auditChecksum = sha256Hex(
    stableStringify({
      partitionKey,
      orderedStepIds: orderedSteps.map((s) => s.id),
      attempt,
      maxRetries,
      nextRetryDelayMs,
      dispatchState,
      degraded,
      envelope: {
        specversion: envelope.specversion,
        id: envelope.id,
        type: envelope.type,
        source: envelope.source,
        subject: envelope.subject,
        datacontenttype: envelope.datacontenttype,
        data: envelope.data,
      },
    }),
  );

  const bridgeSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    partitionKey,
    orderedSteps,
    attempt,
    maxRetries,
    nextRetryDelayMs,
    dispatchState,
    degraded,
    envelope,
    auditChecksum,
    bridgeSignature,
  };
}
