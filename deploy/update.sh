#!/usr/bin/env bash
set -euo pipefail

# CineVault 1-command cloud updater
APP_USER="${SUDO_USER:-$(whoami)}"
APP_HOME="$(getent passwd "$APP_USER" | cut -d: -f6)"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUN_BIN="${BUN_BIN:-$APP_HOME/.bun/bin/bun}"

echo "==> Updating CineVault in $APP_DIR..."
git -C "$APP_DIR" pull --ff-only
"$BUN_BIN" install --cwd "$APP_DIR/server"
"$BUN_BIN" install --cwd "$APP_DIR/web"
"$BUN_BIN" run --cwd "$APP_DIR" build:web
sudo systemctl restart cinevault.service
echo "==> Done! Checking status..."
sudo systemctl --no-pager --lines=5 status cinevault.service
