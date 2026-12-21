#!/usr/bin/env bash
set -euo pipefail

REPO="${1:-fgujhrejoanoiu-boop/growth2.0}"
TITLE="Growth 2.0 Standing Engineering & Verification Guide"

echo "Publishing standing engineering guide issue on ${REPO}..."
gh issue create \
  --repo "${REPO}" \
  --title "${TITLE}" \
  --body-file ci/standing-guide-issue.md
