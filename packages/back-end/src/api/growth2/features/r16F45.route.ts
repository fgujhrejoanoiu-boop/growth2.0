import { z } from "zod";
import {
  analysisRoute,
  count,
  key,
  probability,
  scalar,
} from "back-end/src/api/growth2/analysisRoute";
export const schema = z
  .object({
    name: z.string().trim().min(1).max(160),
    studyKey: key,
    folds: count.min(2).max(10),
    confounding: probability,
    observations: z
      .array(
        z
          .object({
            unit: key,
            treatment: z.union([z.literal(0), z.literal(1)]),
            outcome: scalar,
            covariates: z.array(scalar).min(1).max(16),
          })
          .strict(),
      )
      .min(12)
      .max(5000),
  })
  .strict();
export const example = {
  name: "Adjusted checkout lift",
  studyKey: "checkout",
  folds: 3,
  confounding: 0.1,
  observations: [
    { unit: "u0", treatment: 0, outcome: 0.0, covariates: [0] },
    { unit: "u1", treatment: 1, outcome: 2.0, covariates: [0] },
    { unit: "u2", treatment: 0, outcome: 1.5, covariates: [1] },
    { unit: "u3", treatment: 1, outcome: 3.5, covariates: [1] },
    { unit: "u4", treatment: 0, outcome: 3.0, covariates: [2] },
    { unit: "u5", treatment: 1, outcome: 5.0, covariates: [2] },
    { unit: "u6", treatment: 0, outcome: 4.5, covariates: [3] },
    { unit: "u7", treatment: 1, outcome: 6.5, covariates: [3] },
    { unit: "u8", treatment: 0, outcome: 6.0, covariates: [4] },
    { unit: "u9", treatment: 1, outcome: 8.0, covariates: [4] },
    { unit: "u10", treatment: 0, outcome: 7.5, covariates: [5] },
    { unit: "u11", treatment: 1, outcome: 9.5, covariates: [5] },
    { unit: "u12", treatment: 0, outcome: 9.0, covariates: [6] },
    { unit: "u13", treatment: 1, outcome: 11.0, covariates: [6] },
    { unit: "u14", treatment: 0, outcome: 10.5, covariates: [7] },
    { unit: "u15", treatment: 1, outcome: 12.5, covariates: [7] },
    { unit: "u16", treatment: 0, outcome: 12.0, covariates: [8] },
    { unit: "u17", treatment: 1, outcome: 14.0, covariates: [8] },
    { unit: "u18", treatment: 0, outcome: 13.5, covariates: [9] },
    { unit: "u19", treatment: 1, outcome: 15.5, covariates: [9] },
    { unit: "u20", treatment: 0, outcome: 15.0, covariates: [10] },
    { unit: "u21", treatment: 1, outcome: 17.0, covariates: [10] },
    { unit: "u22", treatment: 0, outcome: 16.5, covariates: [11] },
    { unit: "u23", treatment: 1, outcome: 18.5, covariates: [11] },
  ],
};
export default analysisRoute({
  id: "R16-F45",
  schema,
  example,
  description:
    "Estimate an adjusted treatment effect with out-of-fold predictions. Use one pseudonymous study unit per row. The sensitivity interval allows the specified residual correlation.",
});
