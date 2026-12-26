import crypto from "node:crypto";
import {
  computeHmacSha256Hex,
  computeSha256Hex,
  Growth2DomainError,
} from "back-end/src/services/growth2ProdRuntime";

export interface ClusterGraphRandomizerInput {
  readonly tenantId: string;
  readonly experimentKey: string;
  readonly clusters: ReadonlyArray<{
    readonly clusterId: string;
    readonly nodeCount: number;
  }>;
  readonly edges: ReadonlyArray<{
    readonly fromClusterId: string;
    readonly toClusterId: string;
    readonly weight: number;
  }>;
}

export interface ClusterGraphRandomizerOutput {
  readonly assignments: ReadonlyArray<{
    readonly clusterId: string;
    readonly hashedClusterId: string;
    readonly arm: "control" | "treatment";
  }>;
  readonly spilloverBiasPct: number;
  readonly spilloverSlaMet: boolean;
  readonly cupedBoostRecommended: boolean;
  readonly randomizationMode:
    | "cluster_graph_hashed"
    | "control_holdout_fallback";
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly randomizationSignature: string;
}

/**
 * R16-F46 Network-Spillover & Marketplace Cluster-Graph Randomizer.
 * Deterministically assigns marketplace clusters via SHA-256, measures cross-arm
 * cut-edge spillover bias (<10% SLA), and recommends CUPED++ boost on small cluster counts.
 */
export function randomizeClusterGraph(
  input: ClusterGraphRandomizerInput,
  signingSecret: string,
  degraded = false,
): ClusterGraphRandomizerOutput {
  if (input.clusters.length < 2) {
    throw new Growth2DomainError(
      400,
      "INSUFFICIENT_CLUSTERS",
      "At least 2 clusters are required for cluster-graph randomization",
    );
  }

  const ids = new Set(input.clusters.map((c) => c.clusterId));
  if (
    ids.size !== input.clusters.length ||
    input.clusters.some(
      (c) =>
        !c.clusterId.trim() ||
        !Number.isSafeInteger(c.nodeCount) ||
        c.nodeCount < 1,
    )
  ) {
    throw new Growth2DomainError(
      400,
      "INVALID_CLUSTER",
      "Unique populated clusters are required.",
    );
  }
  const pairs = new Set<string>();
  for (const e of input.edges) {
    const pair = JSON.stringify([e.fromClusterId, e.toClusterId].sort());
    if (
      pairs.has(pair) ||
      e.fromClusterId === e.toClusterId ||
      !Number.isFinite(e.weight) ||
      e.weight <= 0
    ) {
      throw new Growth2DomainError(
        400,
        "INVALID_EDGE",
        "Each edge must have distinct endpoints and a positive finite weight.",
      );
    }
    pairs.add(pair);
  }
  const armByCluster = new Map<string, "control" | "treatment">();
  const assignments = input.clusters.map((c) => {
    const hashedClusterId = crypto
      .createHash("sha256")
      .update(`${input.tenantId}:${input.experimentKey}:${c.clusterId}`)
      .digest("hex")
      .slice(0, 16);
    const firstByte = parseInt(hashedClusterId.slice(0, 2), 16);
    const arm: "control" | "treatment" = degraded
      ? "control"
      : firstByte % 2 === 0
        ? "control"
        : "treatment";
    armByCluster.set(c.clusterId, arm);
    return { clusterId: c.clusterId, hashedClusterId, arm };
  });

  let totalWeight = 0;
  let crossArmWeight = 0;
  for (const e of input.edges) {
    const a = armByCluster.get(e.fromClusterId);
    const b = armByCluster.get(e.toClusterId);
    if (!a || !b) {
      throw new Growth2DomainError(
        400,
        "UNKNOWN_EDGE_CLUSTER",
        "Edge references an unknown cluster.",
      );
    }
    totalWeight += e.weight;
    if (a !== b) {
      crossArmWeight += e.weight;
    }
  }

  const spilloverBiasPct =
    totalWeight > 0
      ? Number(((crossArmWeight / totalWeight) * 100).toFixed(4))
      : 0;
  const randomizationMode = degraded
    ? "control_holdout_fallback"
    : "cluster_graph_hashed";

  const auditChecksum = computeSha256Hex({
    tenantId: input.tenantId,
    experimentKey: input.experimentKey,
    assignments,
    spilloverBiasPct,
    randomizationMode,
  });
  const randomizationSignature = computeHmacSha256Hex(
    { auditChecksum, tenantId: input.tenantId },
    signingSecret,
  );

  return {
    assignments,
    spilloverBiasPct,
    spilloverSlaMet:
      !degraded &&
      totalWeight > 0 &&
      new Set(armByCluster.values()).size === 2 &&
      spilloverBiasPct < 10,
    cupedBoostRecommended: input.clusters.length < 20,
    randomizationMode,
    degradedFallback: degraded,
    auditChecksum,
    randomizationSignature,
  };
}
