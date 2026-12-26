import { randomBytes } from "node:crypto";
process.env.GROWTH2_SIGNING_SECRET = randomBytes(32).toString("hex");
process.env.ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.CRON_ENABLED = "0";
process.env.DISABLE_PYTHON_MONITOR = "true";
process.env.GB_STATS_ENGINE_MIN_POOL_SIZE = "0";
process.env.GROWTH2_PREVIOUS_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.GROWTH2_PREVIOUS_SIGNING_SECRET = randomBytes(32).toString("hex");
// The suite exercises all 80 endpoints with one API key. Organization
// throttling is tested independently of the app-wide per-key middleware.
process.env.API_RATE_LIMIT_MAX = "2000";
