import { createHmac } from "node:crypto";
import {
  CrdtCollabInput,
  mergeCrdtDocumentState,
} from "../../src/services/growth2/r16F22CrdtCollabEngine";

const TEST_SECRET = "unit-test-collab-signing-key";

function makeBaseInput(overrides?: Partial<CrdtCollabInput>): CrdtCollabInput {
  return {
    tenantId: "tenant-1",
    documentId: "doc-42",
    nowEpochSec: 1_700_000_100,
    baseState: {
      title: { value: "Initial Title", lamport: 1, actorId: "actor-a" },
    },
    incomingOps: [],
    editors: [
      {
        actorId: "actor-a",
        lastHeartbeatEpochSec: 1_700_000_090,
        cursorField: "title",
      },
    ],
    ...overrides,
  };
}

describe("r16F22CrdtCollabEngine", () => {
  it("applies higher Lamport clock wins and tie-breaks deterministically by actorId", () => {
    const input = makeBaseInput({
      incomingOps: [
        {
          field: "title",
          value: "Stale Update",
          lamport: 1,
          actorId: "actor-0",
        },
        {
          field: "title",
          value: "Tie Winner B",
          lamport: 1,
          actorId: "actor-b",
        },
        {
          field: "title",
          value: "Newer Update",
          lamport: 3,
          actorId: "actor-a",
        },
        { field: "body", value: "Body A", lamport: 2, actorId: "actor-a" },
        { field: "body", value: "Body Z", lamport: 2, actorId: "actor-z" },
        { field: "body", value: "Body M", lamport: 2, actorId: "actor-m" },
      ],
    });

    const result = mergeCrdtDocumentState(input, TEST_SECRET);

    expect(result.mergedState.title).toEqual({
      value: "Newer Update",
      lamport: 3,
      actorId: "actor-a",
    });
    expect(result.mergedState.body).toEqual({
      value: "Body Z",
      lamport: 2,
      actorId: "actor-z",
    });
    expect(result.appliedOpCount).toBe(4);
    expect(result.conflictCount).toBe(4);
    expect(result.degradedFallback).toBe(false);
  });

  it("is commutative and yields identical stateDigest regardless of op order", () => {
    const opsForward = [
      { field: "summary", value: "Alpha", lamport: 5, actorId: "actor-a" },
      { field: "summary", value: "Beta", lamport: 5, actorId: "actor-b" },
      { field: "status", value: "draft", lamport: 2, actorId: "actor-c" },
      { field: "status", value: "published", lamport: 4, actorId: "actor-a" },
      { field: "owner", value: "u1", lamport: 1, actorId: "actor-x" },
    ];
    const opsReversed = [...opsForward].reverse();

    const forward = mergeCrdtDocumentState(
      makeBaseInput({ incomingOps: opsForward }),
      TEST_SECRET,
    );
    const reversed = mergeCrdtDocumentState(
      makeBaseInput({ incomingOps: opsReversed }),
      TEST_SECRET,
    );

    expect(forward.mergedState).toEqual(reversed.mergedState);
    expect(forward.stateDigest).toBe(reversed.stateDigest);
  });

  it("prunes stale editors beyond default and custom presence TTL", () => {
    const now = 1_700_000_100;
    const editors = [
      {
        actorId: "actor-fresh",
        lastHeartbeatEpochSec: now - 10,
        cursorField: "a",
      },
      {
        actorId: "actor-edge",
        lastHeartbeatEpochSec: now - 30,
        cursorField: "b",
      },
      {
        actorId: "actor-stale",
        lastHeartbeatEpochSec: now - 31,
        cursorField: "c",
      },
    ];

    const defaultTtlResult = mergeCrdtDocumentState(
      makeBaseInput({ nowEpochSec: now, editors }),
      TEST_SECRET,
    );
    expect(defaultTtlResult.activeEditors.map((e) => e.actorId)).toEqual([
      "actor-fresh",
      "actor-edge",
    ]);
    expect(defaultTtlResult.prunedEditorCount).toBe(1);

    const customTtlResult = mergeCrdtDocumentState(
      makeBaseInput({ nowEpochSec: now, editors, presenceTtlSec: 15 }),
      TEST_SECRET,
    );
    expect(customTtlResult.activeEditors.map((e) => e.actorId)).toEqual([
      "actor-fresh",
    ]);
    expect(customTtlResult.prunedEditorCount).toBe(2);
  });

  it("ignores incoming ops in degraded read-only fallback mode", () => {
    const baseState = {
      title: { value: "Frozen Title", lamport: 2, actorId: "actor-a" },
    };
    const result = mergeCrdtDocumentState(
      makeBaseInput({
        baseState,
        incomingOps: [
          {
            field: "title",
            value: "Should Not Apply",
            lamport: 99,
            actorId: "actor-z",
          },
          { field: "notes", value: "Ignored", lamport: 1, actorId: "actor-a" },
        ],
      }),
      TEST_SECRET,
      true,
    );

    expect(result.degradedFallback).toBe(true);
    expect(result.mergedState).toEqual(baseState);
    expect(result.appliedOpCount).toBe(0);
    expect(result.conflictCount).toBe(0);
  });

  it("produces a verifiable HMAC-SHA256 collabSignature", () => {
    const input = makeBaseInput({
      incomingOps: [
        {
          field: "title",
          value: "Signed Title",
          lamport: 2,
          actorId: "actor-b",
        },
      ],
    });

    const result = mergeCrdtDocumentState(input, TEST_SECRET);
    const expectedSignature = createHmac("sha256", TEST_SECRET)
      .update(`${result.stateDigest}:${result.auditChecksum}`, "utf8")
      .digest("hex");

    expect(result.stateDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.collabSignature).toBe(expectedSignature);

    const otherSecretResult = mergeCrdtDocumentState(input, "different-secret");
    expect(otherSecretResult.collabSignature).not.toBe(result.collabSignature);
  });
});
