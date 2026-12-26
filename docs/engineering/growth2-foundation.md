# Operating the Growth2 foundation

The foundation stores versioned configurations for the 80 R16 contracts. Saving a configuration never dispatches a job or charges usage. A feature advertises execution only when its own route is installed. Use the product sidebar to open `/growth2`. The index links to `/growth2/batch-1` through `/growth2/batch-16` with a `feature` query parameter.

## Deploy and roll back

1. Take an encrypted backup of the app database and the key versions used by that snapshot. Verify a restore in a separate environment. For MongoDB use a replica set or sharded cluster supporting transactions. Standalone deployments cannot perform Growth2 writes. Provision permissions for transactions, collection and index creation, including `growth2_controls`. Verify unique record, event and idempotency indexes on all sixteen collections of each type before serving traffic.
2. Set the application's `JWT_SECRET` and `ENCRYPTION_KEY` through the existing secret manager. Supply a separate random `GROWTH2_SIGNING_SECRET`. The two Growth2 keys must each contain at least 32 non-padding bytes. Use independently generated high-entropy values. Never send keys to the browser, source control, logs or telemetry. A missing or short key cannot authorize a signature or decryption.
3. The application stores configurations in MongoDB. For PostgreSQL deployments apply the sixteen `packages/back-end/src/migrations/20261221_growth2_batch*.sql` files followed by `20261222_growth2_tenant_policies.sql` and `20261224_growth2_record_integrity.sql` in an owner transaction. Schedule a maintenance window for the new indexes and foreign-key validation. On a restored snapshot, join each usage and event table to records by tenant, feature and record ID (tenant and record ID for the first outbox). Reconcile missing or mismatched parents against the original journal before rollout. A validation failure must roll back the migration transaction. Never discard a charge to pass the check. Grant only SELECT and INSERT for metering. Updates, deletes and truncation are rejected. Soft-delete metered parents and retain the ledger during rollback. Grant the service role only the required table privileges, with neither superuser nor BYPASSRLS. Run scoped statements after `SELECT set_config('app.current_tenant_id', $1, true)` with a bound authenticated tenant in the same transaction. Verify a second tenant on the same pooled connection. These migrations prepare the schema. F77 owns the full PostgreSQL-only application runtime.
4. Deploy the API before the client. With a test organization, verify the catalog, one saved configuration, replay, a denied cross-tenant read and a stale archive. Check alerts for sustained 429 and 503 responses. On rollback stop writes to both Growth2 prefixes at ingress, pause dispatchers, drain outstanding requests and roll back client and API together. Retain additive schema changes, policies, usage history, current and previous keys. Restoring a backup requires reconciling acknowledged writes and downstream events before resuming.
5. Existing execution records do not appear in configuration lists. Review legacy data before cutover. Old rows without a matching request hash must not be treated as an idempotent success. Do not delete those rows or relax integrity checks to make a replay pass.

## Probe configuration

Keep `GET /healthcheck` as process liveness. Configure the load balancer to probe `GET /healthz` every 15 seconds. It returns 200 when the current MongoDB connection answers a primary ping and 503 if disconnected, timed out or unavailable. The deadline is 1.5 seconds. Instances share a probe across concurrent calls within each process and cache the result for one second after completion. A timed-out operation cannot mark an instance healthy with its late result. Require a fresh successful probe before routing traffic again. Alert on sustained readiness loss independently of provider failures. Use the authenticated configuration and replay checks above to verify transaction capability during rollout.

## Key rotation

Deploy a coordinated key overlap across all replicas. Retain the old values in `GROWTH2_PREVIOUS_ENCRYPTION_KEY` and `GROWTH2_PREVIOUS_SIGNING_SECRET` while deploying the new active keys. Drain old writers and keep unrotated readers away from new ciphertext. The application-wide encryption key also protects non-Growth2 data. Follow the existing application key migration procedure for those records during the same change window.

List active and archived configurations per tenant and feature. For each item, PATCH its existing status and current version. Even a same-status update verifies the old signature and ciphertext, then writes fresh ciphertext and a signature with the active keys. The revision advances and the operation emits an event. Re-read on 409 and never clobber a newer revision. Verify all live records in a restored environment with only the new keys before withdrawing the previous pair. Deleted records and historical backups need a separate retention and key escrow policy. A rollback during overlap must keep both key pairs readable.

## HTTP contract

Use the app's authenticated transport with the selected organization. The example assumes a local API and an existing secret API credential in the environment. Do not enable shell tracing with live credentials.

```bash
curl --fail-with-body -H "Authorization: Bearer $GROWTHBOOK_API_KEY" \
  "http://localhost:3100/api/v2/growth2_0"
```

Both `/api/v2/growth2_0` and `/api/v2/growth2` serve the catalog. Append a canonical slug or registered alias. The role checks use native `readData`, then `createFeatures` across the organization's environments for writes and decrypted reads, then `manageTeam` for deletion and manual pause. Treat display names as visible metadata. Never include secrets in names. Inputs must match the corresponding server schema in `packages/back-end/src/api/growth2/catalog.ts`. The console examples are under `packages/front-end/components/Growth2/examples`. Nested organization references must match the authenticated organization.

| Method and suffix                | Behavior                                                                                                                                                                                                                                                                                                             |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/configurations?offset=0`   | Return up to 50 signed summaries, total count, degraded status and module availability. No decrypted payloads.                                                                                                                                                                                                       |
| POST `/configurations`           | Send a new `Idempotency-Key` per logical request. Reuse the same key, identity and input when retrying a timeout. A first write returns 201, an identical replay returns 200 and a conflicting or deleted replay returns 409.                                                                                        |
| GET `/configurations/:id`        | Require write access to reveal an authenticated configuration. A missing, deleted or foreign record returns 404.                                                                                                                                                                                                     |
| GET `/configurations/:id/events` | Read a bounded server-sent event with a signed revision summary. Send `Last-Event-ID` to wait for a newer revision for up to ten seconds. Reconnect using authenticated fetch, honoring the retry delay. An unchanged response carries a comment. This reports latest state and may coalesce intermediate revisions. |
| PATCH `/configurations/:id`      | Supply `expectedVersion` and status `ACTIVE` or `ARCHIVED`. On 409 reload the record and reconcile.                                                                                                                                                                                                                  |
| DELETE `/configurations/:id`     | Send a JSON body with `expectedVersion`. Soft-delete the record and purge its pending outbox rows atomically. Retain the ledger and prevent resurrection.                                                                                                                                                            |
| PUT `/degraded-mode`             | Send a boolean `degraded` field. The automatic breaker can stay open after manual resume until the failure window expires.                                                                                                                                                                                           |
| `/execute`                       | Dispatch only to an installed module with a verified actor in `res.locals.growth2`. Missing modules return 404. Paused execution returns 503.                                                                                                                                                                        |

The organization bucket allows a burst of 60 and replenishes ten tokens per second alongside existing API key limits. Honor `Retry-After` on 429. Five execution responses of 500 or higher within 30 seconds open the per-feature, per-tenant circuit. Retry transient errors only with bounded backoff. Record correlation IDs without dumping inputs. Investigate signature errors or unavailable keys before further edits.

## Extending the registry

A dedicated module lives at `packages/back-end/src/api/growth2/features/r16FNN.route.ts` and default-exports an object with its matching `id` and Express `router`. The loader accepts compiled JavaScript or TypeScript. Unknown, mismatched and duplicate modules fail startup. Keep all engine output distinct from `result.kind = "configuration"`. Handle project-specific permissions, budgets, downstream validation, denials, rollback and execution-progress reporting inside each feature module.

## Reproduce verification

Use Node 24, pnpm 10.33.4, MongoDB 7 and a disposable PostgreSQL 16 database. Set `GROWTH2_TEST_PG_URL` to that database with schema and role creation rights. PostgreSQL checks run in a rolled-back transaction. The API tests use an isolated replica set by default. For CI, `GROWTH2_TEST_MONGO_URL` can select a disposable replica set. The suite creates and drops its own randomly named database. Provide a compatible `MONGOMS_SYSTEM_BINARY` where binary downloads are restricted. Never point tests at customer installations.

```bash
pnpm install --frozen-lockfile
pnpm build:deps
pnpm --filter back-end exec tsgo --noEmit --singleThreaded
pnpm --filter front-end exec tsgo --noEmit --singleThreaded
node --test scripts/ci/verify-pr-evidence.test.mjs
node --test packages/back-end/integration/growth2-postgres.mjs
pnpm --filter back-end exec jest --runInBand --detectOpenHandles --globalSetup="" --globalTeardown="" --json --outputFile=/tmp/growth2-gate-report.json test/services/growth2AuthGuard.test.ts test/growth2
node scripts/ci/verify-pr-evidence.mjs --test-report /tmp/growth2-gate-report.json
pnpm --filter front-end exec vitest run test/growth2Console.test.tsx
pnpm --filter back-end build
pnpm --filter front-end exec next build --experimental-build-mode compile
pnpm --filter front-end exec next build --experimental-build-mode generate
node packages/back-end/test/growth2-browser.mjs
```

Install Playwright 1.62.1 with Chromium in the runner's Node resolution path for the last step. Use `GROWTH2_CHROMIUM` for an existing compatible executable. The test launches an isolated database and the two production servers on loopback ports 3300 and 3310. It registers a fresh workspace and exercises all sixteen batch consoles. The repository-wide CI, coverage and security checks remain independent of these focused tests.
