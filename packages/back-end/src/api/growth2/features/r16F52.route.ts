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
    banditKey: key,
    marginVersion: key,
    minMargin: scalar,
    lambda: scalar.min(0).max(1000),
    step: positive.max(1),
    alpha: scalar.min(0).max(10),
    context: z.array(scalar).min(1).max(12),
    arms: z
      .array(
        z
          .object({
            armId: key,
            margin: scalar,
            marginError: scalar.min(0),
            history: z
              .array(
                z
                  .object({ x: z.array(scalar).min(1).max(12), reward: scalar })
                  .strict(),
              )
              .min(1)
              .max(500),
          })
          .strict(),
      )
      .min(1)
      .max(40),
  })
  .strict();
export const example = {
  name: "Margin protected checkout",
  banditKey: "checkout",
  marginVersion: "prices-7",
  minMargin: 0.2,
  lambda: 0,
  step: 0.1,
  alpha: 0.25,
  context: [1, 0.4],
  arms: [
    {
      armId: "safe",
      margin: 0.35,
      marginError: 0.02,
      history: [
        { x: [1, 0.2], reward: 0.2 },
        { x: [1, 0.6], reward: 0.2 },
      ],
    },
    {
      armId: "unsafe",
      margin: 0.21,
      marginError: 0.02,
      history: [
        { x: [1, 0.2], reward: 0.99 },
        { x: [1, 0.6], reward: 0.99 },
      ],
    },
  ],
};
export default analysisRoute({
  id: "R16-F52",
  schema,
  example,
  description:
    "Select an arm using ridge LinUCB with a conservative margin constraint. Submit a versioned margin snapshot, uncertainty bounds, contextual vectors and reward history. No feasible arm means no release.",
});
