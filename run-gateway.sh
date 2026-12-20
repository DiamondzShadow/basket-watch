#!/usr/bin/env bash
# Runs the Basket Watch OpenClaw gateway (profile "bw", loopback :18799). Secrets come from .env.local (not in git).
set -euo pipefail
cd "$(dirname "$0")"
source "$HOME/.nvm/nvm.sh" >/dev/null
nvm use 26 >/dev/null
# only what the gateway needs: the model key and the bot token. The CoinStats key stays with OpenShell (provider).
while IFS='=' read -r k v; do
  case "$k" in ANTHROPIC_API_KEY|TELEGRAM_BOT_TOKEN) export "$k=$v" ;; esac
done < ./.env.local
exec openclaw --profile bw gateway --port 18799
