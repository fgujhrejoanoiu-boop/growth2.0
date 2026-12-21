# Growth 2.0 Engineering Verification & 4-Layer Production Standard

This document defines the mandatory verification baseline and exact 100% 4-layer production standard for all contributions to `growth2.0`.

## Mandatory 4-Layer Production Checklist (Every Feature)

1. **Layer 1 — Real Persistence, SQL Migration & Live Repository Classes**
   - Normalized Mongoose/MongoDB models (`packages/back-end/src/models/`) with composite tenant-scoped unique and query indexes (`{ organization: 1, ... }`).
   - Idempotent PostgreSQL-compatible SQL DDL migrations (`packages/back-end/src/migrations/*.sql` with `IF NOT EXISTS` and `ON DELETE CASCADE`) matching every model and index.
   - Live DB repository classes wired directly to `mongoose.Model` (`create`, `findOne`, `find`, `findOneAndUpdate`, `deleteMany`) — **zero volatile in-memory `Map`/array runtime adapters inside production API routes**.

2. **Layer 2 — Complete Domain Logic, Real Cryptography & Protocol Plumbing**
   - Standard cryptography only (`node:crypto` HMAC-SHA256, AES-256-GCM, SHA-256, `crypto.timingSafeEqual`). **Zero** FNV-1a, MD5, toy hashes, or plaintext secret exposure.
   - Strict per-tenant isolation: composite `(tenantId, resourceId)` keys, per-tenant degraded-mode sets, per-tenant sliding-window circuit breakers (5 failures / 30s), and per-tenant adaptive token-bucket rate limiters (`429`).
   - Full data integrity & concurrency: `Idempotency-Key` deduplication, optimistic locking (`expectedVersion` -> `409 Conflict`), immutable usage/token-budget ledgers (`DELETE` soft-deletes traces only and never refunds consumed budgets), cascading deletes without resurrection, Kahn topological DAG cycle rejection (`400`), CloudEvents 1.0 envelopes, and SSE progress streaming (`text/event-stream`).

3. **Layer 3 — Real App Auth, Validated Env Secrets & Dedicated Zod REST Routes**
   - All production routes MUST authenticate via `packages/back-end/src/services/growth2AuthGuard.ts`, backed by real DB API key SHA-256 lookup (`ApiKeyModel.dangerousFindByKeyHash`), real org/member lookup (`findOrganizationById`), and validated env secrets (`ENCRYPTION_KEY`, `JWT_SECRET`).
   - **Never** trust raw spoofable identity/role headers (`x-tenant-id`, `x-actor-id`, `x-actor-roles`, `x-actor-permissions`).
   - Ship 1 dedicated Zod-validated Express v2 route per feature plus exact roadmap slug alias routes enforcing fail-closed HTTP status codes (`400`, `401`, `403`, `404`, `409`, `429`, `200`, `201`) and `Cache-Control: no-store`.

4. **Layer 4 — Mounted Interactive CRUD UI & Positive/Negative Regression Tests**
   - Interactive React/TypeScript CRUD UI components mounted inside `packages/front-end/pages/growth2/` wired via authenticated `fetch()` with loading, empty, error, healthy/degraded, and success states.
   - Positive AND negative automated regression tests covering live DB repository behavior, real DB auth guard resolution, every dedicated route (`400`, `401`, `403`, `409`, `429`, `200`, `201`), security invariants, and UI CRUD state handling.

## Local & CI Verification Commands

```bash
pnpm --filter shared build
GOMEMLIMIT=1400MiB pnpm --filter back-end exec tsgo --noEmit --singleThreaded
pnpm exec prettier --check <changed-files>
pnpm --filter back-end exec eslint --max-warnings 0 <back-end-files>
pnpm --filter shared exec eslint --max-warnings 0 <shared-files>
pnpm --filter back-end exec jest --globalSetup="" --globalTeardown="" --json --outputFile=/tmp/jest-report.json --runTestsByPath <test-files>
node --test scripts/ci/verify-pr-evidence.test.mjs
node scripts/ci/verify-pr-evidence.mjs --test-report /tmp/jest-report.json --diff /tmp/pr.diff
```

## Tracker Safety Rule

Never write `Closes #2`, `Fixes #2`, `Closes #3`, or `Fixes #3` in commit messages or PR bodies for master tracking issues. Always write:

```text
Part of #<tracker_issue> (<FEATURE_IDs>)
```
