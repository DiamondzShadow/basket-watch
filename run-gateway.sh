#!/usr/bin/env bash
# Runs the Basket Watch OpenClaw gateway (profile "bw", loopback :18799). Secrets come from .env.local (not in git).
set -euo pipefail
cd "$(dirname "$0")"
source "$HOME/.nvm/nvm.sh" >/dev/null
nvm use 26 >/dev/null
set -a; . ./.env.local; set +a
exec openclaw --profile bw gateway --port 18799
