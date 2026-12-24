import { createHash, createHmac } from "node:crypto";
import {
  evaluateFlagAuditFreezeWindow,
  FlagAuditFreezeInput,
} from "../../src/services/growth2/r16F67FlagAuditFreezeEngine";

describe("r16F67FlagAuditFreezeEngine", () => {
  const testSigningSecret = "unit-test-ephemeral-signing-key";

  it("blocks flag changes during freeze window without break-glass ticket", () => {
    const input: FlagAuditFreezeInput = {
      tenantId: "tenant-1",
      flagKey: "checkout-v2",
      previousMerkleRoot: "genesis-root-0001",
      inFreezeWindow: true,
      approvers: ["alice@example.com", "bob@example.com"],
    };

    const result = evaluateFlagAuditFreezeWindow(input, testSigningSecret);

    expect(result.allowed).toBe(false);
    expect(result.decision).toBe("BLOCKED_FREEZE_WINDOW");
    expect(result.auditPath).toBe("freeze_window_enforced");
    expect(result.approverCount).toBe(2);
    expect(result.degradedFallback).toBe(false);
  });

  it("allows break-glass during freeze window with ticket and 2 distinct approvers", () => {
    const input: FlagAuditFreezeInput = {
      tenantId: "tenant-1",
      flagKey: "checkout-v2",
      previousMerkleRoot: "genesis-root-0001",
      inFreezeWindow: true,
      approvers: ["alice@example.com", "bob@example.com"],
      breakGlassTicketId: "INC-4242",
    };

    const result = evaluateFlagAuditFreezeWindow(input, testSigningSecret);

    expect(result.allowed).toBe(true);
    expect(result.decision).toBe("ALLOWED_BREAK_GLASS");
    expect(result.auditPath).toBe("break_glass_dual_approval");
    expect(result.approverCount).toBe(2);
    expect(result.degradedFallback).toBe(false);
  });

  it("blocks duplicate single approver both outside and inside freeze window", () => {
    const standardInput: FlagAuditFreezeInput = {
      tenantId: "tenant-1",
      flagKey: "billing-banner",
      previousMerkleRoot: "root-abc",
      inFreezeWindow: false,
      approvers: ["alice@example.com", "  alice@example.com  ", ""],
    };

    const standardResult = evaluateFlagAuditFreezeWindow(
      standardInput,
      testSigningSecret,
    );

    expect(standardResult.allowed).toBe(false);
    expect(standardResult.decision).toBe("BLOCKED_DUAL_APPROVAL_REQUIRED");
    expect(standardResult.auditPath).toBe("dual_approval_required");
    expect(standardResult.approverCount).toBe(1);

    const freezeInput: FlagAuditFreezeInput = {
      ...standardInput,
      inFreezeWindow: true,
      breakGlassTicketId: "INC-9999",
    };

    const freezeResult = evaluateFlagAuditFreezeWindow(
      freezeInput,
      testSigningSecret,
    );

    expect(freezeResult.allowed).toBe(false);
    expect(freezeResult.decision).toBe("BLOCKED_FREEZE_WINDOW");
    expect(freezeResult.auditPath).toBe("freeze_window_enforced");
    expect(freezeResult.approverCount).toBe(1);
  });

  it("allows standard change outside freeze window with 2 distinct approvers", () => {
    const input: FlagAuditFreezeInput = {
      tenantId: "tenant-2",
      flagKey: "search-ranking",
      previousMerkleRoot: "root-xyz",
      inFreezeWindow: false,
      approvers: ["carol@example.com", "dave@example.com"],
    };

    const result = evaluateFlagAuditFreezeWindow(input, testSigningSecret);

    expect(result.allowed).toBe(true);
    expect(result.decision).toBe("ALLOWED_STANDARD");
    expect(result.auditPath).toBe("standard_dual_approval");
    expect(result.approverCount).toBe(2);
    expect(result.degradedFallback).toBe(false);
  });

  it("always blocks in degraded mode even with valid break-glass and 2 approvers", () => {
    const input: FlagAuditFreezeInput = {
      tenantId: "tenant-1",
      flagKey: "payments-switch",
      previousMerkleRoot: "root-prev",
      inFreezeWindow: true,
      approvers: ["alice@example.com", "bob@example.com"],
      breakGlassTicketId: "INC-1001",
    };

    const result = evaluateFlagAuditFreezeWindow(
      input,
      testSigningSecret,
      true,
    );

    expect(result.allowed).toBe(false);
    expect(result.decision).toBe("BLOCKED_DEGRADED_FREEZE");
    expect(result.auditPath).toBe("strict_freeze_block_fallback");
    expect(result.degradedFallback).toBe(true);
    expect(result.approverCount).toBe(2);
  });

  it("throws on empty flagKey or previousMerkleRoot", () => {
    expect(() =>
      evaluateFlagAuditFreezeWindow(
        {
          tenantId: "tenant-1",
          flagKey: "   ",
          previousMerkleRoot: "root-1",
          inFreezeWindow: false,
          approvers: ["a", "b"],
        },
        testSigningSecret,
      ),
    ).toThrow("Invalid flag audit freeze inputs");

    expect(() =>
      evaluateFlagAuditFreezeWindow(
        {
          tenantId: "tenant-1",
          flagKey: "flag-a",
          previousMerkleRoot: "",
          inFreezeWindow: false,
          approvers: ["a", "b"],
        },
        testSigningSecret,
      ),
    ).toThrow("Invalid flag audit freeze inputs");
  });

  it("computes deterministic SHA-256 Merkle chain, auditChecksum, and HMAC-SHA256 auditSignature", () => {
    const firstInput: FlagAuditFreezeInput = {
      tenantId: "tenant-crypto",
      flagKey: "feature-alpha",
      previousMerkleRoot: "genesis",
      inFreezeWindow: false,
      approvers: [" alice ", "bob", "alice"],
    };

    const first = evaluateFlagAuditFreezeWindow(firstInput, testSigningSecret);

    const expectedFirstMerkle = createHash("sha256")
      .update(
        "genesis:tenant-crypto:feature-alpha:ALLOWED_STANDARD:alice,bob",
        "utf8",
      )
      .digest("hex");

    expect(first.nextMerkleRoot).toBe(expectedFirstMerkle);
    expect(first.nextMerkleRoot).toMatch(/^[0-9a-f]{64}$/);
    expect(first.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(first.auditSignature).toMatch(/^[0-9a-f]{64}$/);

    const canonicalFirstPayload = JSON.stringify({
      flagKey: first.flagKey,
      allowed: first.allowed,
      decision: first.decision,
      auditPath: first.auditPath,
      approverCount: first.approverCount,
      nextMerkleRoot: first.nextMerkleRoot,
      degradedFallback: first.degradedFallback,
    });

    const expectedChecksum = createHash("sha256")
      .update(canonicalFirstPayload, "utf8")
      .digest("hex");
    const expectedSignature = createHmac("sha256", testSigningSecret)
      .update(canonicalFirstPayload, "utf8")
      .digest("hex");

    expect(first.auditChecksum).toBe(expectedChecksum);
    expect(first.auditSignature).toBe(expectedSignature);

    // Chain a second event onto first.nextMerkleRoot
    const secondInput: FlagAuditFreezeInput = {
      tenantId: "tenant-crypto",
      flagKey: "feature-alpha",
      previousMerkleRoot: first.nextMerkleRoot,
      inFreezeWindow: true,
      approvers: ["alice", "bob"],
    };

    const second = evaluateFlagAuditFreezeWindow(
      secondInput,
      testSigningSecret,
    );
    const expectedSecondMerkle = createHash("sha256")
      .update(
        `${first.nextMerkleRoot}:tenant-crypto:feature-alpha:BLOCKED_FREEZE_WINDOW:alice,bob`,
        "utf8",
      )
      .digest("hex");

    expect(second.nextMerkleRoot).toBe(expectedSecondMerkle);
    expect(second.nextMerkleRoot).not.toBe(first.nextMerkleRoot);
  });
});
