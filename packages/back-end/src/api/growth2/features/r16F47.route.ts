import { z } from "zod";
import {
  analysisRoute,
  key,
  scalar,
} from "back-end/src/api/growth2/analysisRoute";
export const schema = z
  .object({
    name: z.string().trim().min(1).max(160),
    treatedRegion: key,
    pre: z.array(scalar).min(8).max(104),
    post: z.array(scalar).min(1).max(52),
    donors: z
      .array(
        z
          .object({
            region: key,
            pre: z.array(scalar).min(8).max(104),
            post: z.array(scalar).min(1).max(52),
          })
          .strict(),
      )
      .min(2)
      .max(32),
  })
  .strict();
export const example = {
  name: "Eight week geographic lift",
  treatedRegion: "east",
  pre: [10, 11, 12, 13, 14, 15, 16, 17],
  post: [20, 21],
  donors: [
    { region: "north", pre: [9, 10, 11, 12, 13, 14, 15, 16], post: [17, 18] },
    { region: "south", pre: [11, 12, 13, 14, 15, 16, 17, 18], post: [19, 20] },
  ],
};
export default analysisRoute({
  id: "R16-F47",
  schema,
  example,
  description:
    "Fit a weighted donor panel with at least eight pre-treatment weeks. A normalized pre-period RMSE of 2% or more suppresses the lift. Use equal, aligned periods across regions.",
});
