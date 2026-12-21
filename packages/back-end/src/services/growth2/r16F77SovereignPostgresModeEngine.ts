import { createHash, timingSafeEqual } from "node:crypto";
import { Growth2DomainError } from "back-end/src/services/growth2ProdRuntime";

export interface DualReadCollectionSample {
  readonly collectionName: string;
  readonly mongoRowCount: number;
  readonly postgresRowCount: number;
  readonly mongoDigestHex: string;
  readonly postgresDigestHex: string;
}

export interface SovereignPostgresInput {
  readonly tenantId: string;
  readonly deploymentName: string;
  readonly adapterEngine: "prisma" | "drizzle";
  readonly rlsEnabled: boolean;
  readonly mongoDisabled: boolean;
  readonly samples: readonly DualReadCollectionSample[];
}

export interface CollectionParityReport {
  readonly collectionName: string;
  readonly mongoRowCount: number;
  readonly postgresRowCount: number;
  readonly digestMatch: boolean;
  readonly parityPct: number;
}

export interface SovereignPostgresResult {
  readonly deploymentName: string;
  readonly adapterEngine: "prisma" | "drizzle";
  readonly rlsPolicyStatement: string;
  readonly rlsEnforced: boolean;
  readonly zeroMongoReady: boolean;
  readonly overallParityPct: number;
  readonly mismatchedCollections: readonly string[];
  readonly collectionReports: readonly CollectionParityReport[];
  readonly cutoverDecision:
    | "CUTOVER_READY"
    | "DUAL_READ_HOLD"
    | "BLOCKED_RLS_DISABLED";
  readonly verificationHash: string;
}

function compareHexDigestsSafely(
  mongoDigestHex: string,
  postgresDigestHex: string,
): boolean {
  const left = Buffer.from(mongoDigestHex.trim().toLowerCase(), "utf8");
  const right = Buffer.from(postgresDigestHex.trim().toLowerCase(), "utf8");
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

export function evaluateSovereignPostgresMode(
  input: SovereignPostgresInput,
): SovereignPostgresResult {
  if (input.samples.length === 0) {
    throw new Growth2DomainError(
      400,
      "VALIDATION_ERROR",
      "At least one dual-read collection sample is required",
    );
  }

  for (const sample of input.samples) {
    if (sample.mongoRowCount < 0 || sample.postgresRowCount < 0) {
      throw new Growth2DomainError(
        400,
        "VALIDATION_ERROR",
        `Negative row count detected for collection "${sample.collectionName}"`,
      );
    }
  }

  const sanitizedTenantId = input.tenantId.replace(/[';]/g, "");
  const rlsPolicyStatement = `SET LOCAL app.current_tenant_id = '${sanitizedTenantId}';`;

  const collectionReports: CollectionParityReport[] = [];
  const mismatchedCollections: string[] = [];
  let paritySum = 0;

  for (const sample of input.samples) {
    const digestMatch = compareHexDigestsSafely(
      sample.mongoDigestHex,
      sample.postgresDigestHex,
    );
    const countsMatch = sample.mongoRowCount === sample.postgresRowCount;

    const parityPct =
      countsMatch && digestMatch
        ? 100
        : sample.mongoRowCount === 0 && sample.postgresRowCount === 0
          ? 100
          : Number(
              (
                (Math.min(sample.mongoRowCount, sample.postgresRowCount) /
                  Math.max(sample.mongoRowCount, sample.postgresRowCount, 1)) *
                (digestMatch ? 100 : 50)
              ).toFixed(2),
            );

    if (!countsMatch || !digestMatch) {
      mismatchedCollections.push(sample.collectionName);
    }

    paritySum += parityPct;
    collectionReports.push({
      collectionName: sample.collectionName,
      mongoRowCount: sample.mongoRowCount,
      postgresRowCount: sample.postgresRowCount,
      digestMatch,
      parityPct,
    });
  }

  const overallParityPct = Number(
    (paritySum / collectionReports.length).toFixed(2),
  );

  let cutoverDecision: SovereignPostgresResult["cutoverDecision"];
  if (!input.rlsEnabled) {
    cutoverDecision = "BLOCKED_RLS_DISABLED";
  } else if (mismatchedCollections.length === 0 && overallParityPct === 100) {
    cutoverDecision = "CUTOVER_READY";
  } else {
    cutoverDecision = "DUAL_READ_HOLD";
  }

  const zeroMongoReady =
    cutoverDecision === "CUTOVER_READY" && input.mongoDisabled;

  const verificationPayload = JSON.stringify({
    tenantId: input.tenantId,
    deploymentName: input.deploymentName,
    adapterEngine: input.adapterEngine,
    cutoverDecision,
    overallParityPct,
    mismatchedCollections,
  });

  const verificationHash = createHash("sha256")
    .update(verificationPayload)
    .digest("hex");

  return {
    deploymentName: input.deploymentName,
    adapterEngine: input.adapterEngine,
    rlsPolicyStatement,
    rlsEnforced: input.rlsEnabled,
    zeroMongoReady,
    overallParityPct,
    mismatchedCollections,
    collectionReports,
    cutoverDecision,
    verificationHash,
  };
}
