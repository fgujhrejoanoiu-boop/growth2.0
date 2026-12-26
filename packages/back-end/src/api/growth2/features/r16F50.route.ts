import { z } from "zod";
import {
  analysisRoute,
  count,
  key,
  scalar,
} from "back-end/src/api/growth2/analysisRoute";
export const schema = z
  .object({
    name: z.string().trim().min(1).max(160),
    metricKey: key,
    trimPct: scalar.min(0).max(0.2),
    bins: z
      .array(
        z
          .object({
            value: scalar,
            denominator: scalar.min(0),
            frequency: count.max(100000000),
          })
          .strict(),
      )
      .min(1)
      .max(10000),
  })
  .strict();
export const example = {
  name: "Latency and requests",
  metricKey: "latency",
  trimPct: 0.0,
  bins: [
    { value: 2, denominator: 2, frequency: 9000000 },
    { value: 10, denominator: 2, frequency: 900000 },
    { value: 50, denominator: 2, frequency: 100000 },
  ],
};
export default analysisRoute({
  id: "R16-F50",
  schema,
  example,
  description:
    "Compute observed p95 and p99 with bootstrap intervals, plus a paired ratio with covariance. Tail clipping applies to the ratio only. Input rows are paired observations or exact frequency bins from a warehouse.",
});
