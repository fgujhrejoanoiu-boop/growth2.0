import { createHash, createHmac } from "node:crypto";

export type DlpMode = "redact" | "block" | "audit";

export type DlpCategory = "API_SECRET" | "PAYMENT_CARD" | "US_SSN" | "EMAIL";

export interface AiModelCandidate {
  provider: string;
  model: string;
  costPer1kTokens: number;
  p99LatencyMs: number;
  qualityScore: number;
  healthy: boolean;
}

export interface AiRouterDlpInput {
  tenantId: string;
  routeKey: string;
  prompt: string;
  dlpMode: DlpMode;
  maxCostPer1kTokens: number;
  maxLatencyMs: number;
  candidates: ReadonlyArray<AiModelCandidate>;
}

export interface DlpFinding {
  category: DlpCategory;
  count: number;
}

export interface AiRouterDlpOutput {
  blockedByDlp: boolean;
  dlpFindings: DlpFinding[];
  sanitizedPrompt: string;
  selectedProvider: string | null;
  selectedModel: string | null;
  paretoFrontier: AiModelCandidate[];
  degradedFallback: boolean;
  auditChecksum: string;
  routingSignature: string;
}

interface DlpRule {
  category: DlpCategory;
  createPattern: () => RegExp;
}

const DLP_RULES: ReadonlyArray<DlpRule> = [
  {
    category: "API_SECRET",
    createPattern: () =>
      /\b(?:sk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|Bearer [A-Za-z0-9._-]{16,})\b/g,
  },
  {
    category: "PAYMENT_CARD",
    createPattern: () => /\b(?:\d{4}[-\s]?){3}\d{4}\b/g,
  },
  {
    category: "US_SSN",
    createPattern: () => /\b\d{3}-\d{2}-\d{4}\b/g,
  },
  {
    category: "EMAIL",
    createPattern: () => /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
];

function scanAndRedactPrompt(prompt: string): {
  sanitizedPrompt: string;
  dlpFindings: DlpFinding[];
} {
  let sanitizedPrompt = prompt;
  const dlpFindings: DlpFinding[] = [];

  for (const rule of DLP_RULES) {
    const pattern = rule.createPattern();
    let count = 0;
    sanitizedPrompt = sanitizedPrompt.replace(pattern, () => {
      count += 1;
      return `[REDACTED:${rule.category}]`;
    });
    if (count > 0) {
      dlpFindings.push({ category: rule.category, count });
    }
  }

  return { sanitizedPrompt, dlpFindings };
}

function dominates(a: AiModelCandidate, b: AiModelCandidate): boolean {
  const noWorse =
    a.costPer1kTokens <= b.costPer1kTokens &&
    a.p99LatencyMs <= b.p99LatencyMs &&
    a.qualityScore >= b.qualityScore;
  const strictlyBetter =
    a.costPer1kTokens < b.costPer1kTokens ||
    a.p99LatencyMs < b.p99LatencyMs ||
    a.qualityScore > b.qualityScore;
  return noWorse && strictlyBetter;
}

function compareCandidatesDeterministically(
  a: AiModelCandidate,
  b: AiModelCandidate,
): number {
  if (a.costPer1kTokens !== b.costPer1kTokens) {
    return a.costPer1kTokens - b.costPer1kTokens;
  }
  if (a.p99LatencyMs !== b.p99LatencyMs) {
    return a.p99LatencyMs - b.p99LatencyMs;
  }
  if (a.qualityScore !== b.qualityScore) {
    return b.qualityScore - a.qualityScore;
  }
  if (a.provider !== b.provider) {
    return a.provider.localeCompare(b.provider);
  }
  return a.model.localeCompare(b.model);
}

function computeParetoFrontier(
  candidates: ReadonlyArray<AiModelCandidate>,
): AiModelCandidate[] {
  const frontier = candidates.filter(
    (candidate, i) =>
      !candidates.some((other, j) => i !== j && dominates(other, candidate)),
  );
  return frontier.slice().sort(compareCandidatesDeterministically);
}

function selectOptimalFromFrontier(
  frontier: ReadonlyArray<AiModelCandidate>,
): AiModelCandidate {
  let minCost = frontier[0].costPer1kTokens;
  let maxCost = frontier[0].costPer1kTokens;
  let minLatency = frontier[0].p99LatencyMs;
  let maxLatency = frontier[0].p99LatencyMs;

  for (const candidate of frontier) {
    if (candidate.costPer1kTokens < minCost)
      minCost = candidate.costPer1kTokens;
    if (candidate.costPer1kTokens > maxCost)
      maxCost = candidate.costPer1kTokens;
    if (candidate.p99LatencyMs < minLatency)
      minLatency = candidate.p99LatencyMs;
    if (candidate.p99LatencyMs > maxLatency)
      maxLatency = candidate.p99LatencyMs;
  }

  const costRange = maxCost - minCost;
  const latencyRange = maxLatency - minLatency;

  let best = frontier[0];
  let bestUtility = -Infinity;

  for (const candidate of frontier) {
    const normCost =
      costRange === 0 ? 0 : (candidate.costPer1kTokens - minCost) / costRange;
    const normLatency =
      latencyRange === 0
        ? 0
        : (candidate.p99LatencyMs - minLatency) / latencyRange;
    const utility =
      0.5 * candidate.qualityScore - 0.25 * normCost - 0.25 * normLatency;

    if (
      utility > bestUtility ||
      (utility === bestUtility &&
        compareCandidatesDeterministically(candidate, best) < 0)
    ) {
      bestUtility = utility;
      best = candidate;
    }
  }

  return best;
}

function computeAuditAndSignature(
  input: AiRouterDlpInput,
  blockedByDlp: boolean,
  dlpFindings: ReadonlyArray<DlpFinding>,
  sanitizedPrompt: string,
  selectedProvider: string | null,
  selectedModel: string | null,
  degradedFallback: boolean,
  paretoFrontier: ReadonlyArray<AiModelCandidate>,
  signingSecret: string,
): { auditChecksum: string; routingSignature: string } {
  const sanitizedPromptHash = createHash("sha256")
    .update(sanitizedPrompt, "utf8")
    .digest("hex");

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    routeKey: input.routeKey,
    dlpMode: input.dlpMode,
    blockedByDlp,
    dlpFindings,
    sanitizedPromptHash,
    selectedProvider,
    selectedModel,
    degradedFallback,
    paretoFrontier: paretoFrontier.map((c) => ({
      provider: c.provider,
      model: c.model,
      costPer1kTokens: c.costPer1kTokens,
      p99LatencyMs: c.p99LatencyMs,
      qualityScore: c.qualityScore,
    })),
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");
  const routingSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return { auditChecksum, routingSignature };
}

export function routeAiPromptWithDlp(
  input: AiRouterDlpInput,
  signingSecret: string,
  degraded = false,
): AiRouterDlpOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("A non-empty signingSecret is required for AI routing");
  }

  const { sanitizedPrompt, dlpFindings } = scanAndRedactPrompt(input.prompt);
  const totalFindings = dlpFindings.reduce(
    (sum, finding) => sum + finding.count,
    0,
  );

  if (input.dlpMode === "block" && totalFindings > 0) {
    const { auditChecksum, routingSignature } = computeAuditAndSignature(
      input,
      true,
      dlpFindings,
      sanitizedPrompt,
      null,
      null,
      false,
      [],
      signingSecret,
    );
    return {
      blockedByDlp: true,
      dlpFindings,
      sanitizedPrompt,
      selectedProvider: null,
      selectedModel: null,
      paretoFrontier: [],
      degradedFallback: false,
      auditChecksum,
      routingSignature,
    };
  }

  const eligible = input.candidates.filter(
    (candidate) =>
      candidate.healthy &&
      candidate.costPer1kTokens <= input.maxCostPer1kTokens &&
      candidate.p99LatencyMs <= input.maxLatencyMs,
  );

  if (eligible.length === 0) {
    throw new Error(
      "No eligible healthy AI candidates within configured cost and latency budgets",
    );
  }

  const paretoFrontier = computeParetoFrontier(eligible);
  const degradedFallback = degraded === true;
  const winner = degradedFallback
    ? eligible.slice().sort(compareCandidatesDeterministically)[0]
    : selectOptimalFromFrontier(paretoFrontier);

  const { auditChecksum, routingSignature } = computeAuditAndSignature(
    input,
    false,
    dlpFindings,
    sanitizedPrompt,
    winner.provider,
    winner.model,
    degradedFallback,
    paretoFrontier,
    signingSecret,
  );

  return {
    blockedByDlp: false,
    dlpFindings,
    sanitizedPrompt,
    selectedProvider: winner.provider,
    selectedModel: winner.model,
    paretoFrontier,
    degradedFallback,
    auditChecksum,
    routingSignature,
  };
}
