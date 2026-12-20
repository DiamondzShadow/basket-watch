#!/usr/bin/env bash
# Local NVIDIA OpenShell gateway for Basket Watch (mirrors the upstream systemd user unit; loopback :17670, Docker runtime).
set -euo pipefail
export OPENSHELL_LOCAL_TLS_DIR="$HOME/.local/state/openshell/tls"
export STATE_DIRECTORY="$HOME/.local/state/openshell/gateway"
mkdir -p "$STATE_DIRECTORY"
cd "$STATE_DIRECTORY"
exec sg docker -c "exec \"$HOME/.local/bin/openshell-gateway\" --compute-driver docker"
