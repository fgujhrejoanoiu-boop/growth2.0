import { z } from "zod";

export const growth2Batch9FeatureIdSchema = z.enum([
  "R16-F41",
  "R16-F42",
  "R16-F43",
  "R16-F44",
  "R16-F45",
]);

export const growth2F41ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  viewName: z.string().min(2).max(128),
  schemaVersion: z.number().int().min(1).max(10_000),
  freshnessLagSec: z.number().nonnegative().max(86_400),
  buckets: z
    .array(
      z.object({
        dimensionKey: z.string().min(1).max(128),
        eventsCount: z.number().int().nonnegative(),
        sumValue: z.number().finite(),
      }),
    )
    .min(1)
    .max(500),
});

export const growth2F42ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  dialect: z.enum(["duckdb", "snowflake", "bigquery", "clickhouse"]),
  sql: z.string().min(1).max(20_000),
  sampleRowLimit: z.number().int().min(1).max(100_000),
});

export const growth2F43ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  tableFormat: z.enum(["iceberg", "delta"]),
  tableUri: z.string().min(6).max(512),
  snapshotId: z.string().min(1).max(128),
  partitionFilters: z
    .array(
      z.object({
        column: z.string().min(1).max(64),
        value: z.string().min(1).max(128),
      }),
    )
    .max(30),
  totalPartitions: z.number().int().min(1).max(1_000_000),
  prunedPartitions: z.number().int().min(0).max(1_000_000),
});

export const growth2F44ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  exposureWarehouse: z.enum([
    "clickhouse",
    "bigquery",
    "snowflake",
    "databricks",
  ]),
  outcomeWarehouse: z.enum(["snowflake", "stripe", "bigquery", "postgres"]),
  arrowTlsEnabled: z.boolean(),
  cohorts: z
    .array(
      z.object({
        cohortKey: z.string().min(1).max(128),
        exposures: z.number().int().nonnegative(),
        outcomeTotal: z.number().finite(),
      }),
    )
    .min(1)
    .max(200),
});

export const growth2F45ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  experimentKey: z.string().min(1).max(128),
  folds: z.number().int().min(2).max(20),
  residuals: z
    .array(
      z.object({
        treatmentResidual: z.number().finite(),
        outcomeResidual: z.number().finite(),
      }),
    )
    .min(4)
    .max(5000),
});
