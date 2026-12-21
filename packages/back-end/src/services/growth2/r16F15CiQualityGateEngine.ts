import { createHash, createHmac } from "node:crypto";

export interface EndpointContractSpec {
  method: string;
  path: string;
  requiredFields: ReadonlyArray<string>;
}

export interface IdorProbeResult {
  probeId: string;
  expectedStatus: number;
  actualStatus: number;
}

export interface CiQualitySnapshotInput {
  tenantId: string;
  pipelineKey: string;
  baselineEndpoints: ReadonlyArray<EndpointContractSpec>;
  candidateEndpoints: ReadonlyArray<EndpointContractSpec>;
  idorProbes: ReadonlyArray<IdorProbeResult>;
  baselineP95Ms: number;
  candidateP95Ms: number;
  maxP95RegressionPct?: number;
  errorRatePct: number;
  maxErrorRatePct?: number;
}

export type CiQualityVerdict = "pass" | "degraded_hold" | "fail";

export interface CiQualitySnapshotOutput {
  tenantId: string;
  pipelineKey: string;
  breakingDrifts: string[];
  failedIdorProbes: string[];
  p95RegressionPct: number;
  maxP95RegressionPct: number;
  errorRatePct: number;
  maxErrorRatePct: number;
  blockingReasons: string[];
  verdict: CiQualityVerdict;
  degraded: boolean;
  auditChecksum: string;
  snapshotSignature: string;
}

const DEFAULT_MAX_P95_REGRESSION_PCT = 15;
const DEFAULT_MAX_ERROR_RATE_PCT = 0.5;

function normalizeEndpointKey(method: string, path: string): string {
  return `${method.trim().toUpperCase()} ${path.trim()}`;
}

export function evaluateCiQualitySnapshot(
  input: CiQualitySnapshotInput,
  signingSecret: string,
  degraded = false,
): CiQualitySnapshotOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("signingSecret must be a non-empty string");
  }

  const maxP95RegressionPct =
    input.maxP95RegressionPct ?? DEFAULT_MAX_P95_REGRESSION_PCT;
  const maxErrorRatePct = input.maxErrorRatePct ?? DEFAULT_MAX_ERROR_RATE_PCT;
  const isDegraded = degraded === true;

  const candidateEndpointMap = new Map<string, Set<string>>();
  for (const endpoint of input.candidateEndpoints) {
    const key = normalizeEndpointKey(endpoint.method, endpoint.path);
    const fields = candidateEndpointMap.get(key) ?? new Set<string>();
    for (const field of endpoint.requiredFields) {
      fields.add(field.trim());
    }
    candidateEndpointMap.set(key, fields);
  }

  const breakingDrifts: string[] = [];
  for (const baseline of input.baselineEndpoints) {
    const key = normalizeEndpointKey(baseline.method, baseline.path);
    const candidateFields = candidateEndpointMap.get(key);

    if (!candidateFields) {
      breakingDrifts.push(`Missing endpoint in candidate: ${key}`);
      continue;
    }

    const baselineFields = new Set(
      baseline.requiredFields.map((field) => field.trim()),
    );
    for (const candidateField of candidateFields) {
      if (!baselineFields.has(candidateField)) {
        breakingDrifts.push(
          `New required field added on ${key}: ${candidateField}`,
        );
      }
    }
  }
  breakingDrifts.sort();

  const failedIdorProbes: string[] = [];
  for (const probe of input.idorProbes) {
    if (probe.actualStatus !== probe.expectedStatus) {
      failedIdorProbes.push(
        `${probe.probeId} (expected ${probe.expectedStatus}, got ${probe.actualStatus})`,
      );
    }
  }
  failedIdorProbes.sort();

  const p95RegressionPct =
    input.baselineP95Ms > 0
      ? ((input.candidateP95Ms - input.baselineP95Ms) / input.baselineP95Ms) *
        100
      : 0;

  const blockingReasons: string[] = [];
  for (const drift of breakingDrifts) {
    blockingReasons.push(`Contract drift: ${drift}`);
  }
  for (const failure of failedIdorProbes) {
    blockingReasons.push(`IDOR probe failed: ${failure}`);
  }
  if (p95RegressionPct > maxP95RegressionPct) {
    blockingReasons.push(
      `P95 latency regression ${p95RegressionPct.toFixed(2)}% exceeds limit ${maxP95RegressionPct}%`,
    );
  }
  if (input.errorRatePct > maxErrorRatePct) {
    blockingReasons.push(
      `Error rate ${input.errorRatePct}% exceeds limit ${maxErrorRatePct}%`,
    );
  }

  let verdict: CiQualityVerdict = "pass";
  if (blockingReasons.length > 0) {
    verdict = "fail";
  } else if (isDegraded) {
    verdict = "degraded_hold";
  }

  const auditPayload = {
    tenantId: input.tenantId,
    pipelineKey: input.pipelineKey,
    breakingDrifts,
    failedIdorProbes,
    p95RegressionPct,
    maxP95RegressionPct,
    errorRatePct: input.errorRatePct,
    maxErrorRatePct,
    blockingReasons,
    verdict,
    degraded: isDegraded,
  };

  const auditChecksum = createHash("sha256")
    .update(JSON.stringify(auditPayload), "utf8")
    .digest("hex");

  const snapshotSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    tenantId: input.tenantId,
    pipelineKey: input.pipelineKey,
    breakingDrifts,
    failedIdorProbes,
    p95RegressionPct,
    maxP95RegressionPct,
    errorRatePct: input.errorRatePct,
    maxErrorRatePct,
    blockingReasons,
    verdict,
    degraded: isDegraded,
    auditChecksum,
    snapshotSignature,
  };
}
