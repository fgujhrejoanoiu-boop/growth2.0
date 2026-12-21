import { createHash, createHmac } from "node:crypto";

export interface CrdtFieldEntry {
  value: string;
  lamport: number;
  actorId: string;
}

export interface CrdtOperation {
  field: string;
  value: string;
  lamport: number;
  actorId: string;
}

export interface CrdtEditorPresence {
  actorId: string;
  lastHeartbeatEpochSec: number;
  cursorField: string;
}

export interface CrdtCollabInput {
  tenantId: string;
  documentId: string;
  presenceTtlSec?: number;
  nowEpochSec: number;
  baseState: Record<string, CrdtFieldEntry>;
  incomingOps: ReadonlyArray<CrdtOperation>;
  editors: ReadonlyArray<CrdtEditorPresence>;
}

export interface CrdtCollabOutput {
  tenantId: string;
  documentId: string;
  mergedState: Record<string, CrdtFieldEntry>;
  appliedOpCount: number;
  conflictCount: number;
  activeEditors: ReadonlyArray<CrdtEditorPresence>;
  prunedEditorCount: number;
  degradedFallback: boolean;
  stateDigest: string;
  auditChecksum: string;
  collabSignature: string;
}

const DEFAULT_PRESENCE_TTL_SEC = 30;

function canonicalizeRecord<T>(record: Record<string, T>): Record<string, T> {
  const sorted: Record<string, T> = {};
  const keys = Object.keys(record).sort();
  for (const key of keys) {
    sorted[key] = record[key];
  }
  return sorted;
}

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function hmacSha256Hex(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

export function mergeCrdtDocumentState(
  input: CrdtCollabInput,
  signingSecret: string,
  degraded = false,
): CrdtCollabOutput {
  if (!signingSecret) {
    throw new Error("signingSecret must be a non-empty string");
  }

  const presenceTtlSec = input.presenceTtlSec ?? DEFAULT_PRESENCE_TTL_SEC;

  const activeEditors: CrdtEditorPresence[] = [];
  let prunedEditorCount = 0;

  for (const editor of input.editors) {
    if (input.nowEpochSec - editor.lastHeartbeatEpochSec > presenceTtlSec) {
      prunedEditorCount += 1;
    } else {
      activeEditors.push({
        actorId: editor.actorId,
        lastHeartbeatEpochSec: editor.lastHeartbeatEpochSec,
        cursorField: editor.cursorField,
      });
    }
  }

  const mergedState: Record<string, CrdtFieldEntry> = {};
  for (const key of Object.keys(input.baseState)) {
    const entry = input.baseState[key];
    mergedState[key] = {
      value: entry.value,
      lamport: entry.lamport,
      actorId: entry.actorId,
    };
  }

  let appliedOpCount = 0;
  let conflictCount = 0;
  const degradedFallback = degraded === true;

  if (!degradedFallback) {
    for (const op of input.incomingOps) {
      const current = mergedState[op.field];
      const shouldReplace =
        !current ||
        op.lamport > current.lamport ||
        (op.lamport === current.lamport && op.actorId > current.actorId);

      if (current && op.lamport <= current.lamport) {
        conflictCount += 1;
      }

      if (shouldReplace) {
        mergedState[op.field] = {
          value: op.value,
          lamport: op.lamport,
          actorId: op.actorId,
        };
        appliedOpCount += 1;
      }
    }
  }

  const canonicalState = canonicalizeRecord(mergedState);
  const stateDigest = sha256Hex(JSON.stringify(canonicalState));

  const sortedActiveEditors = [...activeEditors].sort((a, b) =>
    a.actorId < b.actorId ? -1 : a.actorId > b.actorId ? 1 : 0,
  );

  const auditPayload = JSON.stringify({
    activeEditors: sortedActiveEditors,
    appliedOpCount,
    conflictCount,
    degradedFallback,
    documentId: input.documentId,
    nowEpochSec: input.nowEpochSec,
    presenceTtlSec,
    prunedEditorCount,
    stateDigest,
    tenantId: input.tenantId,
  });

  const auditChecksum = sha256Hex(auditPayload);
  const collabSignature = hmacSha256Hex(
    `${stateDigest}:${auditChecksum}`,
    signingSecret,
  );

  return {
    tenantId: input.tenantId,
    documentId: input.documentId,
    mergedState: canonicalState,
    appliedOpCount,
    conflictCount,
    activeEditors,
    prunedEditorCount,
    degradedFallback,
    stateDigest,
    auditChecksum,
    collabSignature,
  };
}
