# Growth 2.0 Engineering Controls Inventory

## In-Repo Automated Controls

1. **PR Evidence, Diff & Test-Report Validator:** `scripts/ci/verify-pr-evidence.mjs` (tested by `scripts/ci/verify-pr-evidence.test.mjs`).
2. **Hardened Two-Job GitHub Actions Gate:** `.github/workflows/growth2-verification-gate.yml`
   - Job 1: `Growth2 Policy` (`contents: read`, `pull-requests: read`)
   - Job 2: `Growth2 Verification Gate` (`needs: [policy]`, `if: always()`, fails if policy failed)
3. **Centralized Fail-Closed Auth, Tenant Isolation & RBAC Guard:** `packages/back-end/src/services/growth2AuthGuard.ts` (tested by `packages/back-end/test/services/growth2AuthGuard.test.ts`).
4. **PR Template & Code Ownership:** `.github/pull_request_template.md` and `CODEOWNERS`.

## Host-Side Governance & Branch Protection Activation

Run locally with an authenticated `gh` CLI session (no raw PATs in scripts):

```bash
bash ci/protect-main.sh fgujhrejoanoiu-boop/growth2.0
bash ci/install-standing-guide.sh fgujhrejoanoiu-boop/growth2.0
```
