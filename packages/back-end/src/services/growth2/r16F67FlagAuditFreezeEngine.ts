import { createHash, createHmac } from "node:crypto";

export type FlagAuditFreezeDecision =
  | "BLOCKED_DEGRADED_FREEZE"
  | "ALLOWED_BREAK_GLASS"
  | "BLOCKED_FREEZE_WINDOW"
  | "BLOCKED_DUAL_APPROVAL_REQUIRED"
  | "ALLOWED_STANDARD";

export type FlagAuditFreezeAuditPath =
  | "strict_freeze_block_fallback"
  | "break_glass_dual_approval"
  | "freeze_window_enforced"
  | "dual_approval_required"
  | "standard_dual_approval";

export interface FlagAuditFreezeInput {
  tenantId: string;
  flagKey: string;
  previousMerkleRoot: string;
  inFreezeWindow: boolean;
  approvers: ReadonlyArray<string>;
  breakGlassTicketId?: string;
}

export interface FlagAuditFreezeOutput {
  flagKey: string;
  allowed: boolean;
  decision: FlagAuditFreezeDecision;
  auditPath: FlagAuditFreezeAuditPath;
  approverCount: number;
  nextMerkleRoot: string;
  degradedFallback: boolean;
  auditChecksum: string;
  auditSignature: string;
}

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function hmacSha256Hex(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

export function evaluateFlagAuditFreezeWindow(
  input: FlagAuditFreezeInput,
  signingSecret: string,
  degraded?: boolean,
): FlagAuditFreezeOutput {
  const trimmedFlagKey =
    typeof input.flagKey === "string" ? input.flagKey.trim() : "";
  const trimmedPreviousMerkleRoot =
    typeof input.previousMerkleRoot === "string"
      ? input.previousMerkleRoot.trim()
      : "";

  if (!trimmedFlagKey || !trimmedPreviousMerkleRoot) {
    throw new Error(
      "Invalid flag audit freeze inputs: flagKey and previousMerkleRoot must be non-empty",
    );
  }

  const uniqueApprovers = Array.from(
    new Set(input.approvers.map((a) => a.trim()).filter(Boolean)),
  );
  const degradedFallback = Boolean(degraded);

  let allowed: boolean;
  let decision: FlagAuditFreezeDecision;
  let auditPath: FlagAuditFreezeAuditPath;

  if (degraded === true) {
    allowed = false;
    decision = "BLOCKED_DEGRADED_FREEZE";
    auditPath = "strict_freeze_block_fallback";
  } else if (input.inFreezeWindow) {
    if (
      input.breakGlassTicketId &&
      input.breakGlassTicketId.trim().length > 0 &&
      uniqueApprovers.length >= 2
    ) {
      allowed = true;
      decision = "ALLOWED_BREAK_GLASS";
      auditPath = "break_glass_dual_approval";
    } else {
      allowed = false;
      decision = "BLOCKED_FREEZE_WINDOW";
      auditPath = "freeze_window_enforced";
    }
  } else if (uniqueApprovers.length < 2) {
    allowed = false;
    decision = "BLOCKED_DUAL_APPROVAL_REQUIRED";
    auditPath = "dual_approval_required";
  } else {
    allowed = true;
    decision = "ALLOWED_STANDARD";
    auditPath = "standard_dual_approval";
  }

  const merklePayload = `${input.previousMerkleRoot}:${input.tenantId}:${input.flagKey}:${decision}:${uniqueApprovers.join(",")}`;
  const nextMerkleRoot = sha256Hex(merklePayload);

  const canonicalAuditPayload = JSON.stringify({
    flagKey: input.flagKey,
    allowed,
    decision,
    auditPath,
    approverCount: uniqueApprovers.length,
    nextMerkleRoot,
    degradedFallback,
  });

  const auditChecksum = sha256Hex(canonicalAuditPayload);
  const auditSignature = hmacSha256Hex(canonicalAuditPayload, signingSecret);

  return {
    flagKey: input.flagKey,
    allowed,
    decision,
    auditPath,
    approverCount: uniqueApprovers.length,
    nextMerkleRoot,
    degradedFallback,
    auditChecksum,
    auditSignature,
  };
}
