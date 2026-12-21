import { createHash, createHmac } from "node:crypto";

export interface LightRagGraphEdge {
  source: string;
  target: string;
  relation: string;
  weight: number;
}

export interface LightRagGraphInput {
  tenantId: string;
  queryText: string;
  seedEntityIds: ReadonlyArray<string>;
  maxHops?: number;
  edges: ReadonlyArray<LightRagGraphEdge>;
}

export interface LightRagDiscoveredFact {
  entityId: string;
  hop: number;
  score: number;
  viaRelation: string;
}

export interface LightRagGraphOutput {
  tenantId: string;
  queryText: string;
  effectiveMaxHops: number;
  degradedFallback: boolean;
  facts: LightRagDiscoveredFact[];
  cyclesAvoided: number;
  auditChecksum: string;
  graphSignature: string;
}

interface BfsQueueEntry {
  entityId: string;
  hop: number;
}

const MIN_HOPS = 1;
const MAX_HOPS = 3;
const DEFAULT_HOPS = 2;

export function executeLightRagMultiHopQuery(
  input: LightRagGraphInput,
  signingSecret: string,
  degraded?: boolean,
): LightRagGraphOutput {
  if (!Array.isArray(input.seedEntityIds) || input.seedEntityIds.length === 0) {
    throw new Error(
      "Invalid seedEntityIds: must contain at least one entity ID.",
    );
  }

  if (typeof signingSecret !== "string" || signingSecret.trim().length === 0) {
    throw new Error("Invalid signingSecret: must be a non-empty string.");
  }

  const degradedFallback = degraded === true;
  const effectiveMaxHops = degradedFallback
    ? MIN_HOPS
    : Math.min(MAX_HOPS, Math.max(MIN_HOPS, input.maxHops ?? DEFAULT_HOPS));

  const adjacency = new Map<string, LightRagGraphEdge[]>();
  for (const edge of input.edges) {
    const existing = adjacency.get(edge.source);
    if (existing) {
      existing.push(edge);
    } else {
      adjacency.set(edge.source, [edge]);
    }
  }

  const visited = new Set<string>();
  const queue: BfsQueueEntry[] = [];

  for (const seedId of input.seedEntityIds) {
    if (!visited.has(seedId)) {
      visited.add(seedId);
      queue.push({ entityId: seedId, hop: 0 });
    }
  }

  const facts: LightRagDiscoveredFact[] = [];
  let cyclesAvoided = 0;
  let head = 0;

  while (head < queue.length) {
    const current = queue[head];
    head += 1;

    if (current.hop >= effectiveMaxHops) {
      continue;
    }

    const outgoingEdges = adjacency.get(current.entityId);
    if (!outgoingEdges) {
      continue;
    }

    const nextHop = current.hop + 1;
    for (const edge of outgoingEdges) {
      if (visited.has(edge.target)) {
        cyclesAvoided += 1;
        continue;
      }

      visited.add(edge.target);
      const score = Number((edge.weight / nextHop).toFixed(4));
      facts.push({
        entityId: edge.target,
        hop: nextHop,
        score,
        viaRelation: edge.relation,
      });
      queue.push({ entityId: edge.target, hop: nextHop });
    }
  }

  facts.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.entityId.localeCompare(b.entityId);
  });

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    queryText: input.queryText,
    effectiveMaxHops,
    degradedFallback,
    cyclesAvoided,
    facts,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");

  const graphSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    tenantId: input.tenantId,
    queryText: input.queryText,
    effectiveMaxHops,
    degradedFallback,
    facts,
    cyclesAvoided,
    auditChecksum,
    graphSignature,
  };
}
