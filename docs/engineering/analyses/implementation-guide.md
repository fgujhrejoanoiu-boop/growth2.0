# Shipping a Growth2 statistical feature

Use this guide with the feature's own runbook and the acceptance row in #3. The ten feature branches share one runtime on top of Foundation #4. Each adds exactly one feature to that runtime. The common runtime is an ancestor for those branches, not a standalone feature PR. Keep the original feature commit in the history. A feature branch targeting `prod/foundation-80pr` would land inside Foundation if merged now. Wait for the maintainer to land #4, keep its branch available and verify the intended destination before merging any feature.

## How to reproduce the implementation

1. Read the complete tracker row, its comments, #14 and the proposed PR diff. Record the current PR head and base tip with `git ls-remote`. Inventory the catalog, model, migration, existing engine, tests and console. A saved config is evidence of a saved config only.
2. Merge the intended base into the feature branch without rewriting published history. Reuse this version of the common files once. When following this pattern on another branch, take the shared implementation from a reviewed ancestor and bring the individual feature files across separately. Never copy the other nine routes into one feature. Check the final file list and run a clean merge simulation.
3. Start with an independently calculable example and a counterexample. Keep the original engine's contract tested. If its inputs are precomputed summaries, require the actual inputs for estimation. Separate execution validation from the existing configuration schema in `packages/shared/src/validators`. Reject excess properties including tenant and actor fields. Accept only deidentified records already authorized for the workspace. Do not accept SQL, file names or arbitrary endpoint URLs from a request.
4. Under `packages/back-end/src/api/growth2/features`, use the catalog ID in the route filename and default export an `analysisRoute` with a strict schema, a validated example and a description. Use the server preparation hook for any tenant-bound seed. The catalog mounts both aliases. The module kind controls the analysis UI. Place the estimator in `packages/stats/gbstats/growth2`. Return finite JSON with explicit nulls when a statistic is unidentified. Raise a constant study diagnostic for rejected input. Omit raw account identifiers and input rows.
5. Implement a Python reference test under `packages/stats/tests`, an engine suite and a worker test under `packages/back-end/test/growth2`. The filename pattern `r16FNN.analysis.test.ts` identifies an installed analysis for the API and browser suites. Check that the runner actually reports the new ID. A missing route must fail those tests. Cover failure, abstention, numerical boundaries and the design's statistical assumptions.
6. Verify the installed page through `packages/front-end/components/Growth2/AnalysisPanel.tsx`. Try a malformed number, an empty required value, a real run, a refresh, a stale archive, restore and delete. Verify the empty history and a forbidden role. The console is keyed by workspace and feature. Never display results cached under another organization.
7. Preserve a role-checked source adapter's dataset version, attribution window and units with the analysis inputs. Verify every external dependency against an actual contract before enabling automated import or serving. A local statistical test cannot certify a live provider or a business KPI.
8. In the PR description include Part of #3, implementation paths, negative evidence, the actual local results and a link to the current CI run. Keep unresolved risks visible. Update the relevant section of #14 and the issue. Check the target, compare the final SHA to the tested SHA, require approval and review all failed, cancelled or missing jobs. Never auto-close the master trackers.

## Execution contract

Use the signed-in application session or an authorized API identity. Execution requires Growth2 write access and the organization's `createAnalyses` grant. Only use organization-wide, authorized input. These routes do not fetch restricted project data. Before adding project-scoped reads, resolve the project from a tenant-owned resource and enforce its grants.

| Request relative to the feature route | Behavior                                                                                                                                                                                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET `/execute?offset=0`               | Returns a validated example, description and up to 20 visible run summaries. The example is synthetic.                                                                                                                                                 |
| POST `/execute`                       | Send JSON with `Idempotency-Key` of 1–128 letters, digits, underscores, dots, colons or hyphens. A completed run returns 201. Identical replay returns 200 and the same record. A changed payload, identity or deleted run under that key returns 409. |
| GET `/execute/{id}`                   | The server checks tenant, feature, integrity, run ID and source digest before returning decrypted output.                                                                                                                                              |
| GET `/execute/{id}/events`            | One bounded SSE snapshot contains the revision and status only. Send the last revision in `Last-Event-ID` to suppress duplicates. A new GET is needed for another observation.                                                                         |
| PATCH `/execute/{id}`                 | Send `expectedVersion` and status `ARCHIVED` or `ACTIVE`. The server re-seals the result and advances the revision. Refresh on 409.                                                                                                                    |
| DELETE `/execute/{id}`                | Send `expectedVersion`. The record is soft deleted, related events are purged and the usage ledger remains. Include retained storage in the privacy policy.                                                                                            |

The request is synchronous. The browser can cancel a pending call. A lost response may still follow a committed write, so retry the same key and body. The request hash binds validated input, actor, feature and tenant. The batch repository stores a signed encrypted result, a usage entry of one unit and an outbox event in a MongoDB transaction. The execution record and configuration record have distinct kinds. Concurrent requests can compute twice before the unique write resolves. Only one successful creation is metered. A unit records completed computation, including a successful statistical abstention or an example run. It does not authorize a payment. Keep actual billing behind #25 and #87.

Use short, non-sensitive run names. Titles are visible to authorized workspace members. The worker gets study data through stdin, has four active slots per Node process, a 15 second deadline, a 1 MiB output cap and only interpreter/library lookup paths. Invalid requests return 400, denied access 401/403, hidden results 404, conflicts 409, throttling 429 and paused or unavailable execution 503. Retry transient failures with the original key after backoff. Never log input data or forward raw worker exceptions. A process-local slot cap does not replace fleet-level admission control.

## Reproduce the gates

Use the pinned pnpm workspace and Node 24. Install Python 3.11, a disposable MongoDB 7 replica set or the MongoDB memory server binary, a disposable PostgreSQL database with CREATEROLE and Playwright Chromium. Set `GROWTH2_TEST_PG_URL` only for this isolated database. Follow `.github/workflows/growth2-verification-gate.yml` for service initialization. Use a clean checkout so built routes from other branches cannot be discovered.

```bash
pnpm install --frozen-lockfile
pnpm build:deps
pnpm --filter back-end exec tsgo --noEmit --singleThreaded
pnpm --filter front-end exec tsgo --noEmit --singleThreaded
node --test scripts/ci/verify-pr-evidence.test.mjs
node --test packages/back-end/integration/growth2-postgres.mjs
pnpm --filter back-end exec jest --globalSetup="" --globalTeardown="" --runInBand --detectOpenHandles --json --outputFile=/tmp/growth2-gate-report.json test/services/growth2AuthGuard.test.ts test/growth2
node scripts/ci/verify-pr-evidence.mjs --test-report /tmp/growth2-gate-report.json
pnpm --filter front-end exec vitest run --maxWorkers=1 test/growth2Console.test.tsx
(cd packages/stats && python3 -m unittest discover -s tests -p 'test_r16F*.py' -v)
pnpm --filter back-end build
pnpm --filter front-end exec next build --experimental-build-mode compile
pnpm --filter front-end exec next build --experimental-build-mode generate
node packages/back-end/test/growth2-browser.mjs
pnpm audit --prod --json
```

Run formatting and ESLint on every changed source file, then the repository-wide CI jobs. A local combined run proves compatibility among the installed features. It cannot establish an individual PR's hosted status. On the deployment image, install the wheel built from the same revision as the Node service. Verify `python3 -I -B -m gbstats.growth2.runner` with the module name and the corresponding validated prepared JSON on stdin, including the server seed for randomized algorithms. Test both service startup and worker failure.

## Deploy and undo

The existing Foundation batch collections, unique indexes, transaction support and migration set must be in place. PostgreSQL replay is a separate schema check. Runtime writes go to MongoDB. No new DDL is needed. Use different high-entropy `GROWTH2_SIGNING_SECRET` and `ENCRYPTION_KEY` values of at least 32 bytes from the secret manager. Keep the corresponding `GROWTH2_PREVIOUS_SIGNING_SECRET` and `GROWTH2_PREVIOUS_ENCRYPTION_KEY` until old records have been rewritten and verified. Pin assignment versions across signing-key rotation. Rerunning a randomized calculation under a different key can change its result.

Deploy worker and API together before the console. Run a permitted canary in an isolated workspace, inspect the single ledger entry and outbox record, verify replay and exercise denial in a second workspace. Watch worker latency, rejected work, event backlog, duplicate rates and missing outputs. On error use the feature degraded-mode control, drain requests and restore matching prior API, console and wheel versions. Preserve durable rows, keys and usage records. Verify both aliases before resuming. Keep external serving and payment side effects disabled until separately reviewed.
