import { createHash, createHmac } from "node:crypto";
import {
  evaluateRebacPermission,
  RebacCheckInput,
} from "../../src/services/growth2/r16F09RebacIsolationEngine";

const TEST_SIGNING_SECRET = "test-rebac-hmac-secret-key-v1";

describe("r16F09RebacIsolationEngine", () => {
  it("grants direct permission match with valid SHA-256 checksum and HMAC-SHA256 proof signature", () => {
    const input: RebacCheckInput = {
      tenantId: "org_alpha",
      subject: "user:alice",
      relation: "edit",
      object: "experiment:exp_1",
      tuples: [
        {
          tenantId: "org_alpha",
          subject: "user:alice",
          relation: "edit",
          object: "experiment:exp_1",
        },
      ],
    };

    const result = evaluateRebacPermission(input, TEST_SIGNING_SECRET);

    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("direct_match");
    expect(result.matchedPath).toEqual(["user:alice#edit@experiment:exp_1"]);
    expect(result.crossTenantTuplesBlocked).toBe(0);
    expect(result.degradedFallback).toBe(false);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.proofSignature).toMatch(/^[0-9a-f]{64}$/);

    const expectedChecksum = createHash("sha256")
      .update(
        JSON.stringify({
          tenantId: input.tenantId,
          subject: input.subject,
          relation: input.relation,
          object: input.object,
          allowed: true,
          reason: "direct_match",
          matchedPath: ["user:alice#edit@experiment:exp_1"],
          crossTenantTuplesBlocked: 0,
          degradedFallback: false,
        }),
      )
      .digest("hex");

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(expectedChecksum)
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.proofSignature).toBe(expectedSignature);
  });

  it("grants transitive permission via impliedRelations chain (admin -> edit -> view)", () => {
    const input: RebacCheckInput = {
      tenantId: "org_alpha",
      subject: "user:alice",
      relation: "view",
      object: "experiment:exp_1",
      tuples: [
        {
          tenantId: "org_alpha",
          subject: "user:alice",
          relation: "admin",
          object: "experiment:exp_1",
        },
      ],
      impliedRelations: [
        { from: "admin", to: "edit" },
        { from: "edit", to: "view" },
      ],
    };

    const result = evaluateRebacPermission(input, TEST_SIGNING_SECRET);

    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("transitive_match");
    expect(result.matchedPath).toEqual([
      "user:alice#admin@experiment:exp_1",
      "admin->edit",
      "edit->view",
    ]);
    expect(result.crossTenantTuplesBlocked).toBe(0);
    expect(result.degradedFallback).toBe(false);
  });

  it("grants transitive permission via subject-set group membership combined with impliedRelations", () => {
    const input: RebacCheckInput = {
      tenantId: "org_alpha",
      subject: "user:bob",
      relation: "view",
      object: "experiment:exp_42",
      tuples: [
        {
          tenantId: "org_alpha",
          subject: "user:bob",
          relation: "member",
          object: "group:backend",
        },
        {
          tenantId: "org_alpha",
          subject: "group:backend#member",
          relation: "member",
          object: "group:eng",
        },
        {
          tenantId: "org_alpha",
          subject: "group:eng#member",
          relation: "edit",
          object: "experiment:exp_42",
        },
      ],
      impliedRelations: [
        { from: "admin", to: "edit" },
        { from: "edit", to: "view" },
      ],
    };

    const result = evaluateRebacPermission(input, TEST_SIGNING_SECRET);

    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("transitive_match");
    expect(result.matchedPath).toEqual([
      "user:bob#member@group:backend",
      "group:backend#member#member@group:eng",
      "group:eng#member#edit@experiment:exp_42",
      "edit->view",
    ]);
    expect(result.crossTenantTuplesBlocked).toBe(0);
    expect(result.degradedFallback).toBe(false);
  });

  it("strictly blocks cross-tenant tuples and denies cross-tenant access", () => {
    const input: RebacCheckInput = {
      tenantId: "org_alpha",
      subject: "user:eve",
      relation: "admin",
      object: "experiment:exp_secret",
      tuples: [
        {
          tenantId: "org_beta",
          subject: "user:eve",
          relation: "admin",
          object: "experiment:exp_secret",
        },
        {
          tenantId: "org_gamma",
          subject: "user:eve",
          relation: "member",
          object: "group:eng",
        },
        {
          tenantId: "org_alpha",
          subject: "group:eng#member",
          relation: "admin",
          object: "experiment:exp_secret",
        },
      ],
    };

    const result = evaluateRebacPermission(input, TEST_SIGNING_SECRET);

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("denied");
    expect(result.matchedPath).toEqual([]);
    expect(result.crossTenantTuplesBlocked).toBe(2);
    expect(result.degradedFallback).toBe(false);
  });

  it("rejects cyclic impliedRelations with CYCLIC_DAG error", () => {
    const input: RebacCheckInput = {
      tenantId: "org_alpha",
      subject: "user:alice",
      relation: "view",
      object: "experiment:exp_1",
      tuples: [],
      impliedRelations: [
        { from: "admin", to: "edit" },
        { from: "edit", to: "view" },
        { from: "view", to: "admin" },
      ],
    };

    expect(() => evaluateRebacPermission(input, TEST_SIGNING_SECRET)).toThrow(
      "CYCLIC_DAG",
    );
  });

  it("rejects self-loop impliedRelations with CYCLIC_DAG error", () => {
    const input: RebacCheckInput = {
      tenantId: "org_alpha",
      subject: "user:alice",
      relation: "view",
      object: "experiment:exp_1",
      tuples: [],
      impliedRelations: [{ from: "edit", to: "edit" }],
    };

    expect(() => evaluateRebacPermission(input, TEST_SIGNING_SECRET)).toThrow(
      "CYCLIC_DAG",
    );
  });

  it("fails closed when degraded is true even if a direct match tuple exists", () => {
    const input: RebacCheckInput = {
      tenantId: "org_alpha",
      subject: "user:alice",
      relation: "admin",
      object: "experiment:exp_1",
      tuples: [
        {
          tenantId: "org_alpha",
          subject: "user:alice",
          relation: "admin",
          object: "experiment:exp_1",
        },
        {
          tenantId: "org_beta",
          subject: "user:alice",
          relation: "admin",
          object: "experiment:exp_2",
        },
      ],
    };

    const result = evaluateRebacPermission(input, TEST_SIGNING_SECRET, true);

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("degraded_fail_closed");
    expect(result.matchedPath).toEqual([]);
    expect(result.crossTenantTuplesBlocked).toBe(1);
    expect(result.degradedFallback).toBe(true);
    expect(result.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.proofSignature).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces distinct HMAC-SHA256 proof signatures for different signing secrets", () => {
    const input: RebacCheckInput = {
      tenantId: "org_alpha",
      subject: "user:alice",
      relation: "view",
      object: "experiment:exp_1",
      tuples: [
        {
          tenantId: "org_alpha",
          subject: "user:alice",
          relation: "view",
          object: "experiment:exp_1",
        },
      ],
    };

    const resultA = evaluateRebacPermission(input, "secret-key-alpha");
    const resultB = evaluateRebacPermission(input, "secret-key-beta");

    expect(resultA.auditChecksum).toBe(resultB.auditChecksum);
    expect(resultA.proofSignature).not.toBe(resultB.proofSignature);

    const recomputedB = createHmac("sha256", "secret-key-beta")
      .update(resultB.auditChecksum)
      .digest("hex");
    expect(resultB.proofSignature).toBe(recomputedB);
  });

  it("denies permission cleanly when no matching tuple exists", () => {
    const input: RebacCheckInput = {
      tenantId: "org_alpha",
      subject: "user:carol",
      relation: "delete",
      object: "experiment:exp_1",
      tuples: [
        {
          tenantId: "org_alpha",
          subject: "user:carol",
          relation: "view",
          object: "experiment:exp_1",
        },
      ],
      impliedRelations: [
        { from: "admin", to: "edit" },
        { from: "edit", to: "view" },
      ],
    };

    const result = evaluateRebacPermission(input, TEST_SIGNING_SECRET);

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("denied");
    expect(result.matchedPath).toEqual([]);
    expect(result.crossTenantTuplesBlocked).toBe(0);
    expect(result.degradedFallback).toBe(false);
  });
});
