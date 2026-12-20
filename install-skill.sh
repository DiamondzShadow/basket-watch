#!/usr/bin/env bash
# Copies the Basket Watch skill into the OpenClaw workspace (the agent runs bw.mjs from there, also inside an OpenShell sandbox).
set -euo pipefail
cd "$(dirname "$0")"
WS="${1:-./workspace}"
mkdir -p "$WS/skills/basket-watch"
cp -r skills/basket-watch/SKILL.md skills/basket-watch/bw.mjs skills/basket-watch/fixtures "$WS/skills/basket-watch/"
[ -d skills/basket-watch/state ] && cp -r skills/basket-watch/state "$WS/skills/basket-watch/" || true
echo "installed into $WS/skills/basket-watch"
