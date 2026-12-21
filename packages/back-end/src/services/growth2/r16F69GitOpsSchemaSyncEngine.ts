import { createHash, createHmac } from "node:crypto";

export type GitOpsResourceKind = "flag" | "metric";

export type GitOpsSyncMode =
  | "gitops_declarative_apply"
  | "read_only_lock_fallback";

export interface GitOpsSchemaResource {
  readonly key: string;
  readonly kind: GitOpsResourceKind;
  readonly schemaHash: string;
}

export interface GitOpsSchemaSyncInput {
  readonly tenantId: string;
  readonly gitCommitSha: string;
  readonly desiredResources: ReadonlyArray<GitOpsSchemaResource>;
  readonly liveResources: ReadonlyArray<GitOpsSchemaResource>;
}

export interface GitOpsSchemaSyncOutput {
  readonly gitCommitSha: string;
  readonly addedKeys: ReadonlyArray<string>;
  readonly driftedKeys: ReadonlyArray<string>;
  readonly removedKeys: ReadonlyArray<string>;
  readonly driftCount: number;
  readonly uiLockedKeys: ReadonlyArray<string>;
  readonly syncMode: GitOpsSyncMode;
  readonly degradedFallback: boolean;
  readonly auditChecksum: string;
  readonly syncSignature: string;
}

function buildResourceId(resource: GitOpsSchemaResource): string {
  return `${resource.kind}:${resource.key}`;
}

export function reconcileGitOpsSchemaSync(
  input: GitOpsSchemaSyncInput,
  signingSecret: string,
  degraded?: boolean,
): GitOpsSchemaSyncOutput {
  if (
    !input.gitCommitSha ||
    input.gitCommitSha.trim().length === 0 ||
    !Array.isArray(input.desiredResources) ||
    input.desiredResources.length === 0
  ) {
    throw new Error(
      "Invalid GitOps schema sync inputs: gitCommitSha and desiredResources must be non-empty",
    );
  }

  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error(
      "Invalid GitOps schema sync inputs: signingSecret must be non-empty",
    );
  }

  const desiredMap = new Map<string, GitOpsSchemaResource>();
  for (const resource of input.desiredResources) {
    desiredMap.set(buildResourceId(resource), resource);
  }

  const liveMap = new Map<string, GitOpsSchemaResource>();
  for (const resource of input.liveResources) {
    liveMap.set(buildResourceId(resource), resource);
  }

  const addedKeys: string[] = [];
  const driftedKeys: string[] = [];
  const removedKeys: string[] = [];

  for (const [resourceId, desiredResource] of desiredMap.entries()) {
    const liveResource = liveMap.get(resourceId);
    if (!liveResource) {
      addedKeys.push(resourceId);
    } else if (liveResource.schemaHash !== desiredResource.schemaHash) {
      driftedKeys.push(resourceId);
    }
  }

  for (const resourceId of liveMap.keys()) {
    if (!desiredMap.has(resourceId)) {
      removedKeys.push(resourceId);
    }
  }

  addedKeys.sort();
  driftedKeys.sort();
  removedKeys.sort();

  const driftCount = addedKeys.length + driftedKeys.length + removedKeys.length;
  const uiLockedKeys = input.desiredResources.map((r) => r.key);
  const degradedFallback = Boolean(degraded);
  const syncMode: GitOpsSyncMode = degradedFallback
    ? "read_only_lock_fallback"
    : "gitops_declarative_apply";

  const auditPayload = JSON.stringify({
    tenantId: input.tenantId,
    gitCommitSha: input.gitCommitSha,
    addedKeys,
    driftedKeys,
    removedKeys,
    driftCount,
    uiLockedKeys,
    syncMode,
    degradedFallback,
  });

  const auditChecksum = createHash("sha256")
    .update(auditPayload, "utf8")
    .digest("hex");

  const syncSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    gitCommitSha: input.gitCommitSha,
    addedKeys,
    driftedKeys,
    removedKeys,
    driftCount,
    uiLockedKeys,
    syncMode,
    degradedFallback,
    auditChecksum,
    syncSignature,
  };
}
