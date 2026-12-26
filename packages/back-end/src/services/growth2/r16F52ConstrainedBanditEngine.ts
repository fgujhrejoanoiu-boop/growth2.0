import { createHash, createHmac } from "node:crypto";

export interface ConstrainedBanditArm {
  readonly armId: string;
  readonly expectedLift: number;
  readonly ucbBonus: number;
  readonly expectedMargin: number;
}

export interface ConstrainedBanditInput {
  readonly tenantId: string;
  readonly banditKey: string;
  readonly minMarginFloor: number;
  readonly currentLambda: number;
  readonly dualStepSize: number;
  readonly arms: ReadonlyArray<ConstrainedBanditArm>;
}

export type ConstrainedBanditSelectionMode =
  | "primal_dual_linucb"
  | "max_margin_safe_fallback";

export interface ConstrainedBanditOutput {
  readonly selectedArmId: string;
  readonly selectedExpectedLift: number;
  readonly selectedExpectedMargin: number;
  readonly marginBreaches: 0;
  readonly nextLambda: number;
  readonly selectionMode: ConstrainedBanditSelectionMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly banditSignature: string;
}

function validateInput(
  input: ConstrainedBanditInput,
  signingSecret: string,
): void {
  if (
    !input.tenantId.trim() ||
    !input.banditKey.trim() ||
    !signingSecret.trim() ||
    !Number.isFinite(input.minMarginFloor) ||
    !Number.isFinite(input.currentLambda) ||
    input.currentLambda < 0 ||
    !Number.isFinite(input.dualStepSize) ||
    input.dualStepSize <= 0 ||
    input.dualStepSize > 1 ||
    input.arms.length === 0
  ) {
    throw new Error("Invalid constrained bandit inputs");
  }

  for (const arm of input.arms) {
    if (
      !arm.armId.trim() ||
      !Number.isFinite(arm.expectedLift) ||
      !Number.isFinite(arm.ucbBonus) ||
      !Number.isFinite(arm.expectedMargin)
    ) {
      throw new Error("Invalid constrained bandit inputs");
    }
  }
}

export function selectConstrainedBanditArm(
  input: ConstrainedBanditInput,
  signingSecret: string,
  degraded = false,
): ConstrainedBanditOutput {
  validateInput(input, signingSecret);

  const safeArms = input.arms.filter(
    (arm) => arm.expectedMargin >= input.minMarginFloor,
  );

  if (safeArms.length === 0) {
    throw new Error(
      "Invalid margin guardrail: no feasible arm meets minMarginFloor",
    );
  }

  let chosen: ConstrainedBanditArm;
  let selectionMode: ConstrainedBanditSelectionMode;
  let degradedFallback: boolean;
  let nextLambda: number;

  if (degraded) {
    chosen = [...safeArms].sort((a, b) => {
      if (b.expectedMargin !== a.expectedMargin) {
        return b.expectedMargin - a.expectedMargin;
      }
      return a.armId.localeCompare(b.armId);
    })[0];
    selectionMode = "max_margin_safe_fallback";
    degradedFallback = true;
    nextLambda = input.currentLambda;
  } else {
    const scored = safeArms.map((arm) => ({
      arm,
      lagrangianScore:
        arm.expectedLift +
        arm.ucbBonus -
        input.currentLambda *
          Math.max(0, input.minMarginFloor - arm.expectedMargin),
    }));

    scored.sort((a, b) => {
      if (b.lagrangianScore !== a.lagrangianScore) {
        return b.lagrangianScore - a.lagrangianScore;
      }
      if (b.arm.expectedMargin !== a.arm.expectedMargin) {
        return b.arm.expectedMargin - a.arm.expectedMargin;
      }
      return a.arm.armId.localeCompare(b.arm.armId);
    });

    chosen = scored[0].arm;
    selectionMode = "primal_dual_linucb";
    degradedFallback = false;
    nextLambda = Number(
      Math.max(
        0,
        input.currentLambda +
          input.dualStepSize * (input.minMarginFloor - chosen.expectedMargin),
      ).toFixed(6),
    );
  }

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    banditKey: input.banditKey,
    minMarginFloor: input.minMarginFloor,
    currentLambda: input.currentLambda,
    dualStepSize: input.dualStepSize,
    selectedArmId: chosen.armId,
    selectedExpectedLift: chosen.expectedLift,
    selectedExpectedMargin: chosen.expectedMargin,
    marginBreaches: 0,
    nextLambda,
    selectionMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const banditSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    selectedArmId: chosen.armId,
    selectedExpectedLift: chosen.expectedLift,
    selectedExpectedMargin: chosen.expectedMargin,
    marginBreaches: 0,
    nextLambda,
    selectionMode,
    degradedFallback,
    auditChecksum,
    banditSignature,
  };
}
