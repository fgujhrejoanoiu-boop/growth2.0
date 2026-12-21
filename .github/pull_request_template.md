## Summary

Part of #<tracker_issue> (<FEATURE_IDs>)

<!-- NEVER use Closes #2, Fixes #2, Closes #3, or Fixes #3 on master tracking issues. Keep incomplete PRs in Draft. -->

## Acceptance Evidence

| Requirement / Feature | Persistence & Migration              | Auth & Route                             | UI Mount                               | Verification Result |
| :-------------------- | :----------------------------------- | :--------------------------------------- | :------------------------------------- | :------------------ |
| `<FEATURE_ID>`        | Mongoose model + SQL DDL + live repo | `growth2AuthGuard` + dedicated Zod route | `packages/front-end/pages/growth2/...` | PASS                |

## Before-Fix / Negative-Case Proof

- Missing or spoofed-only headers (`x-tenant-id`, `x-actor-roles`, `x-actor-permissions`) return `401 UNAUTHENTICATED` with `Cache-Control: no-store`.
- Cross-tenant access or insufficient role returns `403 TENANT_MISMATCH` / `403 FORBIDDEN_ROLE`.
- Stale optimistic-lock writes return `409 CONFLICT`; malformed payloads/cycles return `400 BAD_REQUEST`; rate/budget exhaustion returns `429`.

## Exact Verification Commands & Results

```bash
pnpm --filter shared build
GOMEMLIMIT=1400MiB pnpm --filter back-end exec tsgo --noEmit --singleThreaded
pnpm --filter back-end exec eslint --max-warnings 0 <files>
pnpm --filter back-end exec jest --globalSetup="" --globalTeardown="" --json --outputFile=/tmp/jest-report.json --runTestsByPath <tests>
node --test scripts/ci/verify-pr-evidence.test.mjs
node scripts/ci/verify-pr-evidence.mjs --test-report /tmp/jest-report.json
```

## Checklist

- [ ] Exact 100% 4-layer implementation complete (real DB models/migrations/repos, real crypto/domain logic, real DB auth + dedicated Zod routes, mounted interactive CRUD UI).
- [ ] Zero volatile in-memory `Map`/array runtime adapters inside production API routes.
- [ ] Zero spoofable identity/role headers (`x-tenant-id`, `x-actor-id`, `x-actor-roles`, `x-actor-permissions`) trusted for auth.
- [ ] Zero non-cryptographic placeholder hashes (FNV-1a, MD5, toy hashes) or hardcoded signing secrets.
- [ ] Formatter (`prettier --check`), ESLint (`--max-warnings 0`), and strict `tsgo --noEmit` pass with 0 errors and 0 warnings.
- [ ] Positive AND negative regression tests pass 100% (0 failed, 0 skipped) with JSON report verified by `verify-pr-evidence.mjs`.
- [ ] Master tracker reference uses `Part of #<tracker>` (never `Closes #` or `Fixes #`).
- [ ] Incomplete work remains in Draft until every gate passes.
