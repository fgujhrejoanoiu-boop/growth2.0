import { createHash, createHmac } from "node:crypto";

export interface RebacTuple {
  tenantId: string;
  subject: string;
  relation: string;
  object: string;
}

export interface ImpliedRelation {
  from: string;
  to: string;
}

export interface RebacCheckInput {
  tenantId: string;
  subject: string;
  relation: string;
  object: string;
  tuples: ReadonlyArray<RebacTuple>;
  impliedRelations?: ReadonlyArray<ImpliedRelation>;
}

export type RebacDecisionReason =
  | "direct_match"
  | "transitive_match"
  | "denied"
  | "degraded_fail_closed";

export interface RebacCheckOutput {
  allowed: boolean;
  reason: RebacDecisionReason;
  matchedPath: string[];
  crossTenantTuplesBlocked: number;
  degradedFallback: boolean;
  auditChecksum: string;
  proofSignature: string;
}

const MAX_BFS_DEPTH = 16;
const MAX_BFS_STEPS = 1024;

interface BfsNode {
  principal: string;
  path: string[];
  depth: number;
}

/**
 * Validates that impliedRelations forms a DAG using Kahn's algorithm.
 * Returns a forward adjacency map (from -> sorted unique list of direct `to` relations).
 * Throws an Error containing "CYCLIC_DAG" if any cycle (including self-loops) is detected.
 */
function buildAndValidateImpliedDag(
  impliedRelations: ReadonlyArray<ImpliedRelation>,
): Map<string, string[]> {
  const adjacency = new Map<string, Set<string>>();
  const inDegree = new Map<string, number>();

  const ensureNode = (node: string): void => {
    if (!adjacency.has(node)) {
      adjacency.set(node, new Set<string>());
    }
    if (!inDegree.has(node)) {
      inDegree.set(node, 0);
    }
  };

  for (const edge of impliedRelations) {
    ensureNode(edge.from);
    ensureNode(edge.to);

    const neighbors = adjacency.get(edge.from);
    if (neighbors && !neighbors.has(edge.to)) {
      neighbors.add(edge.to);
      inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const [node, degree] of inDegree.entries()) {
    if (degree === 0) {
      queue.push(node);
    }
  }

  let visitedCount = 0;
  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    visitedCount += 1;

    const neighbors = adjacency.get(current);
    if (!neighbors) {
      continue;
    }

    for (const next of neighbors) {
      const nextDegree = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDegree);
      if (nextDegree === 0) {
        queue.push(next);
      }
    }
  }

  if (visitedCount !== inDegree.size) {
    throw new Error("CYCLIC_DAG: impliedRelations contains a cycle");
  }

  const sortedAdjacency = new Map<string, string[]>();
  for (const [node, neighbors] of adjacency.entries()) {
    sortedAdjacency.set(node, Array.from(neighbors).sort());
  }

  return sortedAdjacency;
}

/**
 * Computes all implied relations reachable from startRelation, along with the
 * shortest implication chain for each reachable relation.
 */
function expandImpliedRelations(
  startRelation: string,
  dag: Map<string, string[]>,
): Array<{ relation: string; chain: string[] }> {
  const results: Array<{ relation: string; chain: string[] }> = [
    { relation: startRelation, chain: [] },
  ];
  const visited = new Set<string>([startRelation]);
  const queue: Array<{ relation: string; chain: string[] }> = [
    { relation: startRelation, chain: [] },
  ];

  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    const nextRelations = dag.get(current.relation);
    if (!nextRelations) {
      continue;
    }

    for (const next of nextRelations) {
      if (visited.has(next)) {
        continue;
      }
      visited.add(next);
      const nextChain = [...current.chain, `${current.relation}->${next}`];
      const entry = { relation: next, chain: nextChain };
      results.push(entry);
      queue.push(entry);
    }
  }

  return results;
}

function formatTupleStep(tuple: RebacTuple): string {
  return `${tuple.subject}#${tuple.relation}@${tuple.object}`;
}

function buildAuditEnvelope(
  input: RebacCheckInput,
  allowed: boolean,
  reason: RebacDecisionReason,
  matchedPath: string[],
  crossTenantTuplesBlocked: number,
  degradedFallback: boolean,
  signingSecret: string,
): RebacCheckOutput {
  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    subject: input.subject,
    relation: input.relation,
    object: input.object,
    allowed,
    reason,
    matchedPath,
    crossTenantTuplesBlocked,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload)
    .digest("hex");

  const proofSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum)
    .digest("hex");

  return {
    allowed,
    reason,
    matchedPath,
    crossTenantTuplesBlocked,
    degradedFallback,
    auditChecksum,
    proofSignature,
  };
}

/**
 * Evaluates a tenant-isolated ReBAC permission check with DAG-validated relation
 * implication, bounded BFS traversal over subject-set group memberships, fail-closed
 * degraded mode, and SHA-256 / HMAC-SHA256 audit attestation.
 */
export function evaluateRebacPermission(
  input: RebacCheckInput,
  signingSecret: string,
  degraded?: boolean,
): RebacCheckOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error(
      "INVALID_SIGNING_SECRET: signingSecret must be a non-empty string",
    );
  }

  const impliedDag = buildAndValidateImpliedDag(input.impliedRelations ?? []);

  let crossTenantTuplesBlocked = 0;
  const tenantTuples: RebacTuple[] = [];

  for (const tuple of input.tuples) {
    if (tuple.tenantId !== input.tenantId) {
      crossTenantTuplesBlocked += 1;
      continue;
    }
    tenantTuples.push(tuple);
  }

  if (degraded === true) {
    return buildAuditEnvelope(
      input,
      false,
      "degraded_fail_closed",
      [],
      crossTenantTuplesBlocked,
      true,
      signingSecret,
    );
  }

  const directMatch = tenantTuples.find(
    (tuple) =>
      tuple.subject === input.subject &&
      tuple.relation === input.relation &&
      tuple.object === input.object,
  );

  if (directMatch) {
    return buildAuditEnvelope(
      input,
      true,
      "direct_match",
      [formatTupleStep(directMatch)],
      crossTenantTuplesBlocked,
      false,
      signingSecret,
    );
  }

  const tuplesBySubject = new Map<string, RebacTuple[]>();
  for (const tuple of tenantTuples) {
    const existing = tuplesBySubject.get(tuple.subject);
    if (existing) {
      existing.push(tuple);
    } else {
      tuplesBySubject.set(tuple.subject, [tuple]);
    }
  }

  const queue: BfsNode[] = [{ principal: input.subject, path: [], depth: 0 }];
  const visitedPrincipals = new Set<string>([input.subject]);

  let head = 0;
  let steps = 0;

  while (head < queue.length && steps < MAX_BFS_STEPS) {
    const current = queue[head++];
    steps += 1;

    const outgoing = tuplesBySubject.get(current.principal);
    if (!outgoing) {
      continue;
    }

    for (const tuple of outgoing) {
      const tupleStep = formatTupleStep(tuple);
      const expanded = expandImpliedRelations(tuple.relation, impliedDag);

      for (const candidate of expanded) {
        if (
          tuple.object === input.object &&
          candidate.relation === input.relation
        ) {
          const matchedPath = [...current.path, tupleStep, ...candidate.chain];
          return buildAuditEnvelope(
            input,
            true,
            "transitive_match",
            matchedPath,
            crossTenantTuplesBlocked,
            false,
            signingSecret,
          );
        }

        const nextPrincipal = `${tuple.object}#${candidate.relation}`;
        if (
          current.depth < MAX_BFS_DEPTH &&
          !visitedPrincipals.has(nextPrincipal)
        ) {
          visitedPrincipals.add(nextPrincipal);
          queue.push({
            principal: nextPrincipal,
            path: [...current.path, tupleStep, ...candidate.chain],
            depth: current.depth + 1,
          });
        }
      }
    }
  }

  return buildAuditEnvelope(
    input,
    false,
    "denied",
    [],
    crossTenantTuplesBlocked,
    false,
    signingSecret,
  );
}
