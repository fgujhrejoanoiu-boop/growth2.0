# Growth 2.0 Audit & Incident Catalog

This catalog records concrete systemic defects and risks identified during the Phase 0 repository audit and defines permanent prevention controls.

## INC-001: Volatile In-Memory Adapters in Early Feature Prototypes

- **Finding:** Prototype implementations stored runtime state in process-local `Map` structures instead of persistent MongoDB/Mongoose collections and SQL migrations, risking total data loss on container restart or multi-replica deployments.
- **Prevention Control:** Layer 1 enforces normalized Mongoose models + idempotent PostgreSQL-compatible SQL DDL migrations + live DB repository classes for every production route.

## INC-002: Spoofable Identity & Role Headers

- **Finding:** Trusting unverified `x-tenant-id`, `x-actor-id`, `x-actor-roles`, or `x-actor-permissions` headers enables trivial cross-tenant IDOR and privilege escalation.
- **Prevention Control:** Centralized `packages/back-end/src/services/growth2AuthGuard.ts` resolves credentials exclusively via SHA-256 DB API key lookup (`ApiKeyModel.dangerousFindByKeyHash`) or verified HMAC-SHA256 session tokens + DB membership (`findOrganizationById`), returning `401 UNAUTHENTICATED` on missing/spoofed-only headers and `403 TENANT_MISMATCH` / `403 FORBIDDEN_ROLE` on cross-tenant or insufficient-role access. `scripts/ci/verify-pr-evidence.mjs` fails CI if added API handlers read spoofable headers directly.

## INC-003: Missing `CODEOWNERS` & Hardened Two-Job Verification Gate

- **Finding:** `.github/workflows/preview-cleanup.yml` uses `pull_request_target`, and the repository lacked a `CODEOWNERS` file and a fail-closed PR evidence/test-report verification gate.
- **Prevention Control:** Added `CODEOWNERS`, `.github/workflows/growth2-verification-gate.yml` (strictly read-only `pull_request`, pinned commit SHAs, `step-security/harden-runner`), `scripts/ci/verify-pr-evidence.mjs`, and `ci/main-rules.json` + `ci/protect-main.sh`.

## INC-004: Non-Cryptographic Placeholder Hashes & Hardcoded Secrets

- **Finding:** Toy hashes (FNV-1a, MD5) and hardcoded fallback signing secrets weaken integrity seals and token verification.
- **Prevention Control:** All seals, tokens, and encryption use `node:crypto` (HMAC-SHA256, AES-256-GCM, SHA-256, `timingSafeEqual`) with secrets resolved from `packages/back-end/src/util/secrets.ts` (`ENCRYPTION_KEY`, `JWT_SECRET`). `scripts/ci/verify-pr-evidence.mjs` blocks placeholder hashes in added diffs.
