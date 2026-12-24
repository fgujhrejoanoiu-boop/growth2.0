import { createHash, createHmac } from "node:crypto";

export type ImporterSourcePlatform =
  | "launchdarkly"
  | "optimizely"
  | "split"
  | "csv";

export type OnboardingImportState =
  | "validation_failed"
  | "degraded_preview"
  | "validated_dry_run"
  | "ready_to_import";

export interface ImporterTemplateItem {
  key: string;
  rolloutPct: number;
  enabled: boolean;
  environment: string;
}

export interface ImporterTemplateInput {
  tenantId: string;
  sourcePlatform: ImporterSourcePlatform;
  templateId: string;
  dryRun?: boolean;
  items: ReadonlyArray<ImporterTemplateItem>;
}

export interface ImporterTemplateOutput {
  onboardingState: OnboardingImportState;
  validItemCount: number;
  invalidItemCount: number;
  duplicateKeys: string[];
  validationErrors: string[];
  degradedFallback: boolean;
  auditChecksum: string;
  importSignature: string;
}

export function evaluateOnboardingImportPlan(
  input: ImporterTemplateInput,
  signingSecret: string,
  degraded: boolean = false,
): ImporterTemplateOutput {
  if (signingSecret.trim().length === 0) {
    throw new Error("signingSecret must be a non-empty string");
  }

  const dryRun = input.dryRun ?? false;
  const validationErrors: string[] = [];
  const keyCounts = new Map<string, number>();

  for (const item of input.items) {
    const trimmedKey = item.key.trim();
    if (trimmedKey.length > 0) {
      keyCounts.set(trimmedKey, (keyCounts.get(trimmedKey) ?? 0) + 1);
    }
  }

  const duplicateKeySet = new Set<string>();
  for (const [key, count] of keyCounts.entries()) {
    if (count > 1) {
      duplicateKeySet.add(key);
    }
  }

  const duplicateKeys = Array.from(duplicateKeySet).sort();
  let validItemCount = 0;
  let invalidItemCount = 0;

  for (let i = 0; i < input.items.length; i += 1) {
    const item = input.items[i];
    const trimmedKey = item.key.trim();
    const trimmedEnvironment = item.environment.trim();
    let itemInvalid = false;

    if (trimmedKey.length === 0) {
      validationErrors.push(`Item[${i}]: key must be a non-empty string`);
      itemInvalid = true;
    } else if (duplicateKeySet.has(trimmedKey)) {
      validationErrors.push(`Item[${i}]: duplicate key "${trimmedKey}"`);
      itemInvalid = true;
    }

    if (
      !Number.isFinite(item.rolloutPct) ||
      item.rolloutPct < 0 ||
      item.rolloutPct > 100
    ) {
      validationErrors.push(
        `Item[${i}]: rolloutPct must be within [0, 100] (received ${item.rolloutPct})`,
      );
      itemInvalid = true;
    }

    if (trimmedEnvironment.length === 0) {
      validationErrors.push(
        `Item[${i}]: environment must be a non-empty string`,
      );
      itemInvalid = true;
    }

    if (itemInvalid) {
      invalidItemCount += 1;
    } else {
      validItemCount += 1;
    }
  }

  let onboardingState: OnboardingImportState;
  let degradedFallback = false;

  if (validationErrors.length > 0) {
    onboardingState = "validation_failed";
  } else if (degraded === true) {
    onboardingState = "degraded_preview";
    degradedFallback = true;
  } else if (dryRun === true) {
    onboardingState = "validated_dry_run";
  } else {
    onboardingState = "ready_to_import";
  }

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    sourcePlatform: input.sourcePlatform,
    templateId: input.templateId,
    dryRun,
    onboardingState,
    validItemCount,
    invalidItemCount,
    duplicateKeys,
    validationErrors,
    degradedFallback,
    items: input.items.map((item) => ({
      key: item.key.trim(),
      rolloutPct: item.rolloutPct,
      enabled: item.enabled,
      environment: item.environment.trim(),
    })),
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const importSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    onboardingState,
    validItemCount,
    invalidItemCount,
    duplicateKeys,
    validationErrors,
    degradedFallback,
    auditChecksum,
    importSignature,
  };
}
