# Growth 2.0 Standing Engineering & Verification Guide

All contributors and autonomous agents working on `fgujhrejoanoiu-boop/growth2.0` must satisfy the exact 100% 4-layer production standard documented in `docs/engineering/verification.md`:

1. **Layer 1 (Persistence):** Real Mongoose/MongoDB models + idempotent SQL DDL migrations (`IF NOT EXISTS`) + live repository classes. Zero volatile in-memory `Map` adapters in production routes.
2. **Layer 2 (Domain & Crypto):** Real `node:crypto` (HMAC-SHA256, AES-256-GCM, SHA-256, `timingSafeEqual`), strict per-tenant isolation, per-tenant circuit breakers & rate limiters, Idempotency-Key deduplication, optimistic locking (`409`), immutable usage ledgers, CloudEvents 1.0, and SSE streams.
3. **Layer 3 (Auth & Routes):** Centralized `packages/back-end/src/services/growth2AuthGuard.ts` (real DB API key SHA-256 lookup + real org membership + validated env secrets; zero spoofable headers) + 1 dedicated Zod-validated route per feature + exact roadmap slug alias.
4. **Layer 4 (UI & Tests):** Mounted interactive CRUD UI page in `packages/front-end/pages/growth2/` wired via authenticated `fetch()` + positive and negative regression tests passing 100% with a JSON test report validated by `scripts/ci/verify-pr-evidence.mjs`.
5. **Tracker Safety:** Always reference `Part of #2` / `Part of #3` — never `Closes #2` or `Fixes #3`.
