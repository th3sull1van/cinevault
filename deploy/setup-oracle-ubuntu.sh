#!/usr/bin/env bash
set -euo pipefail

# CineVault — 1-command Oracle Cloud Always Free (Ubuntu 22.04/24.04 ARM64/AMD64) installer
# Installs: Bun, ffmpeg, fuse3, rclone, Caddy (automatic HTTPS), DuckDNS cron (optional),
#           Argon2id login (.env, loopback-only port 8096), and systemd services.

REPO_URL="${CINEVAULT_REPO_URL:-https://github.com/th3sull1van/cinevault.git}"
APP_USER="${SUDO_USER:-$(whoami)}"
APP_HOME="$(getent passwd "$APP_USER" | cut -d: -f6)"
APP_DIR="${CINEVAULT_APP_DIR:-$APP_HOME/cinevault}"
MOUNT_DIR="${CINEVAULT_MOUNT_DIR:-/mnt/gdrive}"
PORT="${CINEVAULT_PORT:-8096}"

info() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[!] %s\033[0m\n' "$*"; }
fail() { printf '\033[1;31m[x] %s\033[0m\n' "$*" >&2; exit 1; }

if [[ "$(id -u)" -eq 0 && -z "${SUDO_USER:-}" ]]; then
  warn "Running directly as root. For best security, run as the default 'ubuntu' user."
fi

if ! command -v apt-get >/dev/null 2>&1; then
  fail "This installer targets Ubuntu/Debian (apt-get not found)."
fi

info "1/6 Installing system dependencies (ffmpeg, fuse3, rclone, Caddy, iptables-persistent)..."
export DEBIAN_FRONTEND=noninteractive
sudo apt-get update -y
sudo apt-get install -y \
  curl unzip git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https \
  ffmpeg fuse3 rclone cron iptables-persistent

# Official Caddy APT repository (supports both amd64 and arm64)
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg --yes
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  sudo apt-get update -y
  sudo apt-get install -y caddy
fi

# Allow FUSE mounts cleanly
if ! grep -q '^user_allow_other' /etc/fuse.conf 2>/dev/null; then
  echo 'user_allow_other' | sudo tee -a /etc/fuse.conf >/dev/null || true
fi

info "2/6 Installing Bun runtime..."
BUN_BIN="$APP_HOME/.bun/bin/bun"
if [[ ! -x "$BUN_BIN" ]]; then
  sudo -u "$APP_USER" -H bash -c 'curl -fsSL https://bun.sh/install | bash'
fi
[[ -x "$BUN_BIN" ]] || fail "Bun installation failed ($BUN_BIN not found)."
echo "Bun version: $("$BUN_BIN" --version)"

info "3/6 Cloning/updating CineVault and building frontend..."
if [[ -d "$APP_DIR/.git" ]]; then
  sudo -u "$APP_USER" -H git -C "$APP_DIR" pull --ff-only
else
  sudo -u "$APP_USER" -H git clone "$REPO_URL" "$APP_DIR"
fi
sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && '$BUN_BIN' install --cwd server && '$BUN_BIN' install --cwd web && '$BUN_BIN' run build:web"

info "4/6 Interactive configuration (HTTPS, Login, Google Drive rclone)"

# Domain & optional DuckDNS updater
read -rp "Domain for HTTPS (e.g. myvault.duckdns.org): " DOMAIN
DOMAIN="${DOMAIN#http://}"
DOMAIN="${DOMAIN#https://}"
DOMAIN="${DOMAIN%%/*}"
[[ -n "$DOMAIN" ]] || fail "Domain cannot be empty."

if [[ "$DOMAIN" == *.duckdns.org ]]; then
  read -rp "DuckDNS token (optional, press Enter to skip auto-update cron): " DUCKDNS_TOKEN
  if [[ -n "$DUCKDNS_TOKEN" ]]; then
    DUCK_SUB="${DOMAIN%.duckdns.org}"
    DUCK_SCRIPT="$APP_HOME/.local/bin/duckdns-update.sh"
    sudo -u "$APP_USER" -H mkdir -p "$(dirname "$DUCK_SCRIPT")"
    cat <<EOF | sudo -u "$APP_USER" -H tee "$DUCK_SCRIPT" >/dev/null
#!/usr/bin/env bash
curl -fsS "https://www.duckdns.org/update?domains=${DUCK_SUB}&token=${DUCKDNS_TOKEN}&ip=" >/dev/null
EOF
    sudo -u "$APP_USER" -H chmod 700 "$DUCK_SCRIPT"
    (sudo -u "$APP_USER" crontab -l 2>/dev/null | grep -v 'duckdns-update.sh'; echo "*/5 * * * * $DUCK_SCRIPT") | sudo -u "$APP_USER" crontab -
    sudo -u "$APP_USER" -H bash "$DUCK_SCRIPT" || warn "DuckDNS initial update returned a warning."
  fi
fi

# Pre-configured single-owner login (NO public signup)
read -rp "CineVault login username: " AUTH_USER
[[ -n "$AUTH_USER" ]] || fail "Username cannot be empty."

while true; do
  read -rsp "CineVault login password: " AUTH_PASS
  echo ""
  read -rsp "Confirm password: " AUTH_PASS_2
  echo ""
  [[ -n "$AUTH_PASS" ]] || { warn "Password cannot be empty."; continue; }
  [[ "$AUTH_PASS" == "$AUTH_PASS_2" ]] || { warn "Passwords do not match. Try again."; continue; }
  break
done

AUTH_HASH_LINE="$("$BUN_BIN" run --cwd "$APP_DIR" auth:hash -- "$AUTH_PASS" | grep '^CINEVAULT_AUTH_PASSWORD_HASH=b64:' | head -n1)"
unset AUTH_PASS AUTH_PASS_2
[[ -n "$AUTH_HASH_LINE" ]] || fail "Failed to generate Argon2id hash."

# Google Drive rclone config
echo ""
echo "Paste the JSON token printed by 'rclone authorize \"drive\"' (or scripts\\rclone-auth-windows.ps1 on Windows)."
echo "It looks like: {\"access_token\":\"...\",\"token_type\":\"Bearer\",\"refresh_token\":\"...\"}"
read -rp "Google Drive OAuth token JSON: " RCLONE_TOKEN_JSON
[[ -n "$RCLONE_TOKEN_JSON" ]] || fail "Google Drive OAuth token JSON is required."

echo ""
echo "Optional: if your videos live inside a specific Google Drive folder (including 'Computers / Outros computadores'),"
echo "paste the folder ID from its URL: https://drive.google.com/drive/folders/<THIS_ID>"
read -rp "root_folder_id (press Enter to mount entire Drive): " GDRIVE_ROOT_ID

read -rp "rclone VFS disk cache max size [30G]: " VFS_CACHE_SIZE
VFS_CACHE_SIZE="${VFS_CACHE_SIZE:-30G}"

read -rp "Movies folder path relative to mount (e.g. Filmes or Movies): " MOVIES_REL
read -rp "TV Shows folder path relative to mount (e.g. Séries or TV Shows): " SHOWS_REL
read -rp "TMDB v3 API key (optional, press Enter to skip): " TMDB_KEY
read -rp "TMDB metadata language [pt-BR]: " TMDB_LANG
TMDB_LANG="${TMDB_LANG:-pt-BR}"

MOVIES_REL="${MOVIES_REL#/}"
SHOWS_REL="${SHOWS_REL#/}"
MOVIES_FULL="${MOUNT_DIR}${MOVIES_REL:+/$MOVIES_REL}"
SHOWS_FULL="${MOUNT_DIR}${SHOWS_REL:+/$SHOWS_REL}"

# Write rclone.conf (chmod 600)
RCLONE_DIR="$APP_HOME/.config/rclone"
sudo -u "$APP_USER" -H mkdir -p "$RCLONE_DIR"
RCLONE_CONF="$RCLONE_DIR/rclone.conf"
{
  echo "[gdrive]"
  echo "type = drive"
  echo "scope = drive"
  echo "token = ${RCLONE_TOKEN_JSON}"
  if [[ -n "$GDRIVE_ROOT_ID" ]]; then
    echo "root_folder_id = ${GDRIVE_ROOT_ID}"
  fi
} | sudo -u "$APP_USER" -H tee "$RCLONE_CONF" >/dev/null
sudo -u "$APP_USER" -H chmod 600 "$RCLONE_CONF"
unset RCLONE_TOKEN_JSON

# Write .env (chmod 600)
ENV_FILE="$APP_DIR/.env"
{
  echo "CINEVAULT_HOST=127.0.0.1"
  echo "CINEVAULT_PORT=${PORT}"
  echo "CINEVAULT_MOVIES_PATH=${MOVIES_FULL}"
  echo "CINEVAULT_SHOWS_PATH=${SHOWS_FULL}"
  echo "CINEVAULT_TMDB_API_KEY=${TMDB_KEY}"
  echo "CINEVAULT_TMDB_LANGUAGE=${TMDB_LANG}"
  echo "CINEVAULT_AUTH_ENABLED=true"
  echo "CINEVAULT_AUTH_USER=${AUTH_USER}"
  echo "${AUTH_HASH_LINE}"
  echo "CINEVAULT_AUTH_SESSION_DAYS=30"
  echo "CINEVAULT_TRUST_PROXY=true"
} | sudo -u "$APP_USER" -H tee "$ENV_FILE" >/dev/null
sudo -u "$APP_USER" -H chmod 600 "$ENV_FILE"
unset AUTH_HASH_LINE

info "5/6 Installing systemd services, Caddyfile, and firewall rules (80/443 only)..."
sudo mkdir -p "$MOUNT_DIR"
sudo chown "$APP_USER":"$APP_USER" "$MOUNT_DIR"

render_template() {
  local src="$1"
  local dst="$2"
  sed \
    -e "s|__DOMAIN__|${DOMAIN}|g" \
    -e "s|__PORT__|${PORT}|g" \
    -e "s|__USER__|${APP_USER}|g" \
    -e "s|__HOME__|${APP_HOME}|g" \
    -e "s|__APP_DIR__|${APP_DIR}|g" \
    -e "s|__MOUNT_DIR__|${MOUNT_DIR}|g" \
    -e "s|__BUN_BIN__|${BUN_BIN}|g" \
    -e "s|__VFS_CACHE_SIZE__|${VFS_CACHE_SIZE}|g" \
    "$src" | sudo tee "$dst" >/dev/null
}

render_template "$APP_DIR/deploy/rclone-gdrive.service.template" /etc/systemd/system/rclone-gdrive.service
render_template "$APP_DIR/deploy/cinevault.service.template" /etc/systemd/system/cinevault.service
render_template "$APP_DIR/deploy/Caddyfile.template" /etc/caddy/Caddyfile

# Open TCP 80 and 443 BEFORE Oracle Cloud Ubuntu's default REJECT rule (never expose 8096!)
open_iptables_port() {
  local p="$1"
  if ! sudo iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null; then
    local reject_line
    reject_line="$(sudo iptables -L INPUT --line-numbers -n | awk '/REJECT/ {print $1; exit}')"
    if [[ -n "$reject_line" ]]; then
      sudo iptables -I INPUT "$reject_line" -p tcp --dport "$p" -m state --state NEW -j ACCEPT
    else
      sudo iptables -A INPUT -p tcp --dport "$p" -m state --state NEW -j ACCEPT
    fi
  fi
}
open_iptables_port 80
open_iptables_port 443
sudo netfilter-persistent save >/dev/null 2>&1 || true

if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
  sudo ufw allow 80/tcp >/dev/null
  sudo ufw allow 443/tcp >/dev/null
fi

info "6/6 Starting services..."
sudo systemctl daemon-reload
sudo systemctl enable --now rclone-gdrive.service
sudo systemctl enable --now cinevault.service
sudo systemctl enable --now caddy.service
sudo systemctl reload caddy.service

sleep 2
echo ""
echo "Local health check:"
curl -fsS "http://127.0.0.1:${PORT}/api/health" && echo "" || warn "Health check pending — check logs."
echo "Local auth status:"
curl -fsS "http://127.0.0.1:${PORT}/api/auth/status" && echo "" || warn "Auth status check pending — check logs."

cat <<EOF

====================================================================
  CineVault is deployed!
  URL: https://${DOMAIN}
  Login user: ${AUTH_USER}

  Useful commands:
    sudo systemctl status rclone-gdrive cinevault caddy
    sudo journalctl -u cinevault -f
    sudo journalctl -u rclone-gdrive -f
    bash ${APP_DIR}/deploy/update.sh

  Note: make sure TCP ports 80 and 443 are also allowed in Oracle
  Cloud VCN -> Security List -> Ingress Rules (do NOT open 8096).
====================================================================
EOF
