import { z } from "zod";
import {
  analysisRoute,
  count,
  key,
  positive,
  scalar,
} from "back-end/src/api/growth2/analysisRoute";
export const schema = z
  .object({
    name: z.string().trim().min(1).max(160),
    armId: key,
    windowVersion: key,
    horizonDays: count.max(365),
    accounts: z
      .array(
        z
          .object({
            accountId: key,
            days: positive.max(3650),
            converted: z.boolean(),
            value: scalar.min(0),
          })
          .strict(),
      )
      .min(2)
      .max(2000),
  })
  .strict();
export const example = {
  name: "Delayed trial revenue",
  armId: "annual",
  windowVersion: "cohort-1",
  horizonDays: 30,
  accounts: [
    { accountId: "a0", days: 5, converted: true, value: 10 },
    { accountId: "a1", days: 10, converted: true, value: 20 },
    { accountId: "a2", days: 12, converted: false, value: 0 },
    { accountId: "a3", days: 50, converted: true, value: 80 },
    { accountId: "a4", days: 30, converted: false, value: 0 },
  ],
};
export default analysisRoute({
  id: "R16-F53",
  schema,
  example,
  description:
    "Fit a right-censored Weibull model and compare Kaplan\u2013Meier conversion at a frozen horizon. Supply elapsed days to conversion or last observation. Later conversions do not enter this window.",
});
