import { z } from "zod";
import { computeHmacSha256Hex } from "back-end/src/services/growth2ProdRuntime";
import {
  analysisRoute,
  count,
  key,
} from "back-end/src/api/growth2/analysisRoute";
export const schema = z
  .object({
    name: z.string().trim().min(1).max(160),
    sessionKey: key,
    method: z.enum(["draft", "probabilistic"]),
    topK: count.max(100),
    rankers: z
      .array(
        z.object({ id: key, items: z.array(key).min(1).max(100) }).strict(),
      )
      .min(2)
      .max(8),
    clicks: z.array(key).max(500),
  })
  .strict();
export const example = {
  name: "Search session",
  sessionKey: "session-350",
  method: "probabilistic",
  topK: 4,
  rankers: [
    { id: "control", items: ["a", "b", "c"] },
    { id: "candidate", items: ["a", "d", "b"] },
  ],
  clicks: ["a", "a", "d"],
};
export default analysisRoute({
  id: "R16-F48",
  schema,
  example,
  prepare: (data, tenant, secret) => ({
    ...data,
    draftSeed: computeHmacSha256Hex(
      [tenant, data.sessionKey, data.method, data.rankers, data.topK],
      secret,
    ),
  }),
  description:
    "Mix ranked lists using balanced team draft or probabilistic multileaving. Replay the same session and lists with clicked items to attribute each observed click once. No raw session key is retained.",
});
