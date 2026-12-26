import { getCollection } from "back-end/src/util/mongo.util";
import { Growth2DomainError } from "./growth2ProdRuntime";

interface Control {
  _id: string;
  manual?: boolean;
  tokens?: number;
  lastRefill?: number;
  failures?: number[];
  allowed?: boolean;
}

const controls = () => getCollection<Control>("growth2_controls");
const key = (tenant: string, feature: string) =>
  JSON.stringify([tenant, feature]);

export async function setDegraded(
  tenant: string,
  feature: string,
  manual: boolean,
) {
  await controls().updateOne(
    { _id: key(tenant, feature) },
    { $set: { manual } },
    { upsert: true },
  );
}

export async function isDegraded(
  tenant: string,
  feature: string,
  now = Date.now(),
) {
  const control = await controls().findOne({ _id: key(tenant, feature) });
  return (
    control?.manual === true ||
    (control?.failures ?? []).filter((t) => t > now - 30000).length >= 5
  );
}

export async function recordFailure(tenant: string, feature: string) {
  await controls().updateOne(
    { _id: key(tenant, feature) },
    { $push: { failures: { $each: [Date.now()], $slice: -5 } } },
    { upsert: true },
  );
}

// One atomic token bucket per organization, shared by all API instances.
// Compute eligibility and debit in the same write, including the first use.
export async function consumeGrowth2Token(tenant: string) {
  const now = Date.now();
  const { value } = await controls().findOneAndUpdate(
    { _id: key(tenant, "*") },
    [
      {
        $set: {
          tokens: {
            $min: [
              60,
              {
                $add: [
                  { $ifNull: ["$tokens", 60] },
                  {
                    $divide: [
                      {
                        $max: [
                          0,
                          {
                            $subtract: [now, { $ifNull: ["$lastRefill", now] }],
                          },
                        ],
                      },
                      100,
                    ],
                  },
                ],
              },
            ],
          },
          lastRefill: { $max: [now, { $ifNull: ["$lastRefill", now] }] },
        },
      },
      { $set: { allowed: { $gte: ["$tokens", 1] } } },
      {
        $set: {
          tokens: {
            $cond: ["$allowed", { $subtract: ["$tokens", 1] }, "$tokens"],
          },
        },
      },
    ],
    { upsert: true, returnDocument: "after" },
  );
  if (!value?.allowed)
    throw new Growth2DomainError(
      429,
      "RATE_LIMIT_EXCEEDED",
      "Too many requests. Retry shortly.",
    );
}
