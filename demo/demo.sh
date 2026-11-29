#!/usr/bin/env bash
# Demo of hoja-de-ruta: a toy project with one plan, and the mod's slash command
# run in headless Claude Code sessions (no model call, no login needed).
# Usage: bash demo/demo.sh   (from the repo folder; needs claude and git)
set -euo pipefail

MOD="$(cd "$(dirname "$0")/.." && pwd)"
if [ -n "${DEMO_DIR:-}" ]; then
  mkdir -p "$DEMO_DIR"
  if [ -n "$(ls -A "$DEMO_DIR")" ]; then
    echo "demo.sh: DEMO_DIR ($DEMO_DIR) is not empty; use another directory or empty it yourself." >&2
    exit 1
  fi
  DEMO="$DEMO_DIR"
else
  DEMO=$(mktemp -d "${TMPDIR:-/tmp}/hoja-de-ruta-demo.XXXXXX")
fi
mkdir -p "$DEMO/shop/plans"
cd "$DEMO/shop"
git init -q -b main

cat > plans/checkout.md <<'PLAN'
# Checkout redesign

## Roadmap

**Goal:** Pay in two steps.

- [x] Measure drop-offs
- [~] New payment form
- [?] Copy for the error messages
- [ ] Test with five customers

## Notes

Anything below the roadmap is free text; the mod ignores it.
PLAN

run() {
  echo "\$ claude -p --plugin-dir <repo> \"$1\""
  claude -p --plugin-dir "$MOD" "$1" < /dev/null 2>&1
  echo
}

echo "\$ head -10 plans/checkout.md"
head -10 plans/checkout.md
echo
run "/hoja-de-ruta"
run "/hoja-de-ruta checkout"
run "/hoja-de-ruta billing"

echo
echo "Demo left in: $DEMO"
