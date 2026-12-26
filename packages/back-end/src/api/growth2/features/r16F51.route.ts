import { z } from "zod";
import {
  analysisRoute,
  key,
  positive,
  probability,
  scalar,
} from "back-end/src/api/growth2/analysisRoute";
export const schema = z
  .object({
    name: z.string().trim().min(1).max(160),
    policyKey: key,
    propensityClip: positive.max(0.5),
    samples: z
      .array(
        z
          .object({
            decisionId: key,
            loggedPropensity: positive.max(1),
            targetPropensity: probability,
            reward: scalar,
            predictedReward: scalar,
            targetPrediction: scalar,
          })
          .strict(),
      )
      .min(2)
      .max(5000),
  })
  .strict();
export const example = {
  name: "Replay a candidate policy",
  policyKey: "checkout",
  propensityClip: 0.1,
  samples: [
    {
      decisionId: "choice0",
      loggedPropensity: 0.05,
      targetPropensity: 0.2,
      reward: 1,
      predictedReward: 0.25,
      targetPrediction: 0.3,
    },
    {
      decisionId: "choice1",
      loggedPropensity: 0.5,
      targetPropensity: 0.5,
      reward: 0,
      predictedReward: 0.25,
      targetPrediction: 0.3,
    },
    {
      decisionId: "choice2",
      loggedPropensity: 0.25,
      targetPropensity: 0,
      reward: 1,
      predictedReward: 0.25,
      targetPrediction: 0.3,
    },
  ],
};
export default analysisRoute({
  id: "R16-F51",
  schema,
  example,
  description:
    "Evaluate a candidate policy on unique logged decisions. Supply both the predicted reward of the logged action and the prediction under the target policy. Inspect overlap, clipping and effective sample size.",
});
