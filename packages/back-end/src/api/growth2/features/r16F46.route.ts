import { z } from "zod";
import { computeHmacSha256Hex } from "back-end/src/services/growth2ProdRuntime";
import {
  analysisRoute,
  count,
  key,
  positive,
} from "back-end/src/api/growth2/analysisRoute";
export const schema = z
  .object({
    name: z.string().trim().min(1).max(160),
    experimentKey: key,
    clusters: z
      .array(z.object({ clusterId: key, nodeCount: count.max(1e8) }).strict())
      .min(2)
      .max(500),
    edges: z
      .array(
        z
          .object({ fromClusterId: key, toClusterId: key, weight: positive })
          .strict(),
      )
      .min(1)
      .max(2000),
  })
  .strict();
export const example = {
  name: "Marketplace regions",
  experimentKey: "distribution",
  clusters: [
    { clusterId: "n1", nodeCount: 100 },
    { clusterId: "n2", nodeCount: 100 },
    { clusterId: "s1", nodeCount: 100 },
    { clusterId: "s2", nodeCount: 100 },
  ],
  edges: [
    { fromClusterId: "n1", toClusterId: "n2", weight: 100 },
    { fromClusterId: "s1", toClusterId: "s2", weight: 100 },
    { fromClusterId: "n1", toClusterId: "s1", weight: 1 },
  ],
};
export default analysisRoute({
  id: "R16-F46",
  schema,
  example,
  prepare: (data, tenant, secret) => ({
    ...data,
    assignmentKey: computeHmacSha256Hex([tenant, data.experimentKey], secret),
  }),
  description:
    "Partition a weighted marketplace graph. Only scoped hashes leave the worker. The cut fraction measures exposure across arms, not causal bias. Use the assignment digest when recording exposure.",
});
