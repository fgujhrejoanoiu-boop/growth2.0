import { z } from "zod";
import {
  analysisRoute,
  key,
  scalar,
} from "back-end/src/api/growth2/analysisRoute";
export const schema = z
  .object({
    name: z.string().trim().min(1).max(160),
    experimentKey: key,
    assignments: z
      .array(
        z
          .object({
            unit: key,
            assigned: z.union([z.literal(0), z.literal(1)]),
          })
          .strict(),
      )
      .min(6)
      .max(5000),
    observations: z
      .array(
        z
          .object({
            unit: key,
            exposed: z.union([z.literal(0), z.literal(1)]),
            outcome: scalar,
          })
          .strict(),
      )
      .min(6)
      .max(5000),
  })
  .strict();
export const example = {
  name: "Adoption and lift",
  experimentKey: "adoption",
  assignments: [
    { unit: "u0", assigned: 0 },
    { unit: "u1", assigned: 1 },
    { unit: "u2", assigned: 0 },
    { unit: "u3", assigned: 1 },
    { unit: "u4", assigned: 0 },
    { unit: "u5", assigned: 1 },
    { unit: "u6", assigned: 0 },
    { unit: "u7", assigned: 1 },
    { unit: "u8", assigned: 0 },
    { unit: "u9", assigned: 1 },
    { unit: "u10", assigned: 0 },
    { unit: "u11", assigned: 1 },
    { unit: "u12", assigned: 0 },
    { unit: "u13", assigned: 1 },
    { unit: "u14", assigned: 0 },
    { unit: "u15", assigned: 1 },
    { unit: "u16", assigned: 0 },
    { unit: "u17", assigned: 1 },
    { unit: "u18", assigned: 0 },
    { unit: "u19", assigned: 1 },
    { unit: "u20", assigned: 0 },
    { unit: "u21", assigned: 1 },
    { unit: "u22", assigned: 0 },
    { unit: "u23", assigned: 1 },
  ],
  observations: [
    { unit: "u0", exposed: 0, outcome: 0 },
    { unit: "u1", exposed: 0, outcome: 0 },
    { unit: "u2", exposed: 0, outcome: 1 },
    { unit: "u3", exposed: 1, outcome: 5 },
    { unit: "u4", exposed: 0, outcome: 0 },
    { unit: "u5", exposed: 1, outcome: 4 },
    { unit: "u6", exposed: 0, outcome: 1 },
    { unit: "u7", exposed: 1, outcome: 5 },
    { unit: "u8", exposed: 0, outcome: 0 },
    { unit: "u9", exposed: 1, outcome: 4 },
    { unit: "u10", exposed: 0, outcome: 1 },
    { unit: "u11", exposed: 1, outcome: 5 },
    { unit: "u12", exposed: 0, outcome: 0 },
    { unit: "u13", exposed: 1, outcome: 4 },
    { unit: "u14", exposed: 0, outcome: 1 },
    { unit: "u15", exposed: 1, outcome: 5 },
    { unit: "u16", exposed: 0, outcome: 0 },
    { unit: "u17", exposed: 1, outcome: 4 },
    { unit: "u18", exposed: 0, outcome: 1 },
    { unit: "u19", exposed: 1, outcome: 5 },
    { unit: "u20", exposed: 0, outcome: 0 },
    { unit: "u21", exposed: 1, outcome: 4 },
    { unit: "u22", exposed: 0, outcome: 1 },
    { unit: "u23", exposed: 1, outcome: 5 },
  ],
};
export default analysisRoute({
  id: "R16-F49",
  schema,
  example,
  description:
    "Join randomized assignment and observed exposure by unit. The first-stage F statistic must exceed 10. Weak or negative compliance retains the intent-to-treat estimate and suppresses the CACE interval.",
});
