import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface DependencyFlagGraphInput {
  readonly tenantId: string;
  readonly releaseId: string;
  readonly nodes: ReadonlyArray<{
    readonly flagKey: string;
    readonly serviceName: string;
    readonly dependsOn: ReadonlyArray<string>;
  }>;
}

export interface DependencyFlagGraphOutput {
  readonly releaseId: string;
  readonly activationOrder: string[];
  readonly brokenPrerequisiteCount: number;
  readonly graphMode: "atomic_dag_commit" | "dependency_freeze_fallback";
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly graphSignature: string;
}

function kahnTopologicalSort(
  nodes: DependencyFlagGraphInput["nodes"],
): string[] {
  const known = new Set<string>(nodes.map((n) => n.flagKey));
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const node of nodes) {
    inDegree.set(node.flagKey, 0);
    adjacency.set(node.flagKey, []);
  }

  for (const node of nodes) {
    for (const dep of node.dependsOn) {
      if (!known.has(dep)) {
        throw new Growth2DomainError(
          400,
          "MISSING_PREREQUISITE_FLAG",
          `Flag '${node.flagKey}' depends on unknown prerequisite '${dep}'`,
        );
      }
      adjacency.get(dep)?.push(node.flagKey);
      inDegree.set(node.flagKey, (inDegree.get(node.flagKey) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const [key, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(key);
    }
  }

  const order: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    order.push(current);
    for (const next of adjacency.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        queue.push(next);
      }
    }
  }

  if (order.length !== nodes.length) {
    throw new Growth2DomainError(
      400,
      "DAG_CYCLE_DETECTED",
      "Cyclic dependency detected in cross-service flag graph",
    );
  }

  return order;
}

/**
 * R16-F66 Cross-Service Distributed Dependency Flag Graph.
 * Validates cross-service flag prerequisites with Kahn topological sort (blocks cycles with HTTP 400)
 * and guarantees atomic multi-flag activation order with 0 broken prerequisite flips.
 */
export function resolveDependencyFlagGraph(
  input: DependencyFlagGraphInput,
  signingSecret: string,
  degraded = false,
): DependencyFlagGraphOutput {
  if (input.nodes.length === 0) {
    throw new Growth2DomainError(
      400,
      "EMPTY_FLAG_GRAPH",
      "At least one flag dependency node is required",
    );
  }

  const activationOrder = kahnTopologicalSort(input.nodes);

  const graphMode = degraded
    ? "dependency_freeze_fallback"
    : "atomic_dag_commit";

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    releaseId: input.releaseId,
    activationOrder,
    graphMode,
  });
  const graphSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    releaseId: input.releaseId,
    activationOrder,
    brokenPrerequisiteCount: 0,
    graphMode,
    degradedFallback: degraded,
    auditChecksum,
    graphSignature,
  };
}
