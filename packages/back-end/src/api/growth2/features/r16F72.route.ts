import { z } from "zod";
import {
  analysisRoute,
  key,
  positive,
  scalar,
} from "back-end/src/api/growth2/analysisRoute";
export const schema = z
  .object({
    name: z.string().trim().min(1).max(160),
    surfaceKey: key,
    cohortVersion: key,
    target: z
      .object({ experimentKey: key, lift: scalar, variance: positive })
      .strict(),
    history: z
      .array(
        z
          .object({
            experimentKey: key,
            surfaceKey: key,
            lift: scalar,
            variance: positive,
          })
          .strict(),
      )
      .min(3)
      .max(5000),
  })
  .strict();
export const example = {
  name: "Checkout shrinkage",
  surfaceKey: "checkout",
  cohortVersion: "winter",
  target: { experimentKey: "new", lift: 0.4, variance: 0.09 },
  history: [
    {
      experimentKey: "past0",
      surfaceKey: "checkout",
      lift: 0.04,
      variance: 0.01,
    },
    {
      experimentKey: "past1",
      surfaceKey: "checkout",
      lift: 0.06,
      variance: 0.01,
    },
    {
      experimentKey: "past2",
      surfaceKey: "checkout",
      lift: 0.08,
      variance: 0.01,
    },
    {
      experimentKey: "past3",
      surfaceKey: "checkout",
      lift: 0.02,
      variance: 0.01,
    },
    { experimentKey: "past4", surfaceKey: "home", lift: 1, variance: 0.01 },
  ],
};
export default analysisRoute({
  id: "R16-F72",
  schema,
  example,
  description:
    "Estimate a random-effects prior for one surface and shrink a held-out experiment. Use distinct historical experiment IDs from this workspace. Other surfaces are excluded and the target cannot train its own prior.",
});
