#!/usr/bin/env bash
# First-time setup of BARZ on a shared Dokploy server (docs/runbooks/deploy.md, "Dokploy server").
#   setup-dokploy.sh secrets   generates every secret and writes .env and .env.mongo next to this
#                              script (mode 600). It never replaces existing files, so rerunning it
#                              keeps the database password. The co-writer stays off until `key`.
#   setup-dokploy.sh key       reads the Anthropic key from stdin and sets it in .env; restart the
#                              server afterwards.
#   setup-dokploy.sh route     adds the Traefik route for BARZ_HOST to Dokploy's dynamic config.
#   setup-dokploy.sh mail '<from address>' [resend|gmail]
#                              reads a Resend API key or a Google app password from stdin and turns
#                              email on.
#   setup-dokploy.sh whatsapp <bot number> <owner number> [--youtube on|off]
#                              turns the WhatsApp bot on. Secrets that exist are kept, so it is safe
#                              to rerun; without --youtube the current choice stays (off at first).
#   setup-dokploy.sh backups   turns on nightly encrypted backups to the backups folder next to this
#                              script. Needs the backup image; an existing .env.backup is kept.
set -euo pipefail

readonly BARZ_DIR="${BARZ_DIR:-$(cd "$(dirname "$0")" && pwd)}"
readonly BARZ_HOST="${BARZ_HOST:-barz.168-231-105-99.sslip.io}"
readonly ENV_FILE="$BARZ_DIR/.env"
readonly TRAEFIK_DYNAMIC_DIR="${TRAEFIK_DYNAMIC_DIR:-/etc/dokploy/traefik/dynamic}"
# The server's own check (server/src/config.ts), without the single quote .env can't hold.
readonly MAIL_FROM_PATTERN="^([^<>'[:cntrl:]]{1,100} <[^[:space:]@<>']+@[^[:space:]@<>']+\.[^[:space:]@<>']+>|[^[:space:]@<>']+@[^[:space:]@<>']+\.[^[:space:]@<>']+)\$"
# The user the server, audio and backup images run as.
readonly IMAGE_USER="10001:10001"
readonly BACKUP_RETENTION_DAYS=7
readonly BACKUP_MIN_FREE_GB=20

fail() {
  echo "setup-dokploy: $*" >&2
  exit 1
}

secret() {
  openssl rand -hex 32
}

write_private() {
  local target="$1" tmp
  umask 077
  tmp="$(mktemp "$target.XXXXXX")"
  cat >"$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$target"
}

write_secrets() {
  command -v openssl >/dev/null || fail "openssl is missing."
  [[ -e "$ENV_FILE" ]] && fail "$ENV_FILE already exists; remove it first to start over."
  # printf is a shell builtin, so no secret appears in the process list.
  {
    printf 'APP_ORIGIN=https://%s\n' "$BARZ_HOST"
    printf 'IMAGE_REPOSITORY=barz-local\n'
    printf 'IMAGE_TAG=%s\n' "${IMAGE_TAG:-latest}"
    printf 'LOG_LEVEL=info\n'
    printf 'AI_PROVIDER=anthropic\n'
    printf 'AI_DAILY_BUDGET_USD=3\n'
    printf 'AI_MONTHLY_BUDGET_USD=30\n'
    printf "MAIL_FROM='BARZ AI <no-reply@%s>'\n" "$BARZ_HOST"
    printf 'MONGO_APP_PASSWORD=%s\n' "$(secret)"
    printf 'AUDIO_SERVICE_TOKEN=%s\n' "$(secret)"
  } | write_private "$ENV_FILE"

  if [[ ! -e "$BARZ_DIR/.env.mongo" ]]; then
    {
      printf 'MONGO_INITDB_ROOT_PASSWORD=%s\n' "$(secret)"
      printf 'MONGO_BACKUP_PASSWORD=%s\n' "$(secret)"
      printf 'MONGO_RESTORE_PASSWORD=%s\n' "$(secret)"
    } | write_private "$BARZ_DIR/.env.mongo"
  fi
  echo "Wrote $ENV_FILE and $BARZ_DIR/.env.mongo (mode 600)."
}

require_env_file() {
  [[ -e "$ENV_FILE" ]] || fail "run 'secrets' first."
}

# Replaces or adds variables in .env: set_vars NAME value [NAME value ...]. No value may hold a
# single quote.
set_vars() {
  local names="" lines=""
  while (($# > 0)); do
    names+="${names:+|}$1"
    lines+="$1='$2'"$'\n'
    shift 2
  done
  {
    grep -Ev "^($names)=" "$ENV_FILE" || true
    printf '%s' "$lines"
  } | write_private "$ENV_FILE"
}

# read_var <file> <NAME>: the variable's value without its quotes, empty when unset.
read_var() {
  local value
  value="$(grep "^$2=" "$1" | tail -n 1 || true)"
  value="${value#*=}"
  value="${value#[\'\"]}"
  printf '%s' "${value%[\'\"]}"
}

ensure_secret() {
  [[ -n "$(read_var "$ENV_FILE" "$1")" ]] || set_vars "$1" "$(secret)"
}

set_key() {
  require_env_file
  local anthropic_api_key
  IFS= read -r anthropic_api_key || true
  [[ "$anthropic_api_key" == sk-ant-* ]] ||
    fail "pipe the Anthropic key (sk-ant-...) on stdin. Nothing was changed."
  [[ "$anthropic_api_key" != *"'"* ]] || fail "the key contains a quote. Nothing was changed."
  set_vars ANTHROPIC_API_KEY "$anthropic_api_key"
  echo "Set the Anthropic key in $ENV_FILE. Restart the server to use it."
}

set_mail() {
  require_env_file
  local mail_from="${1:-}" provider="${2:-resend}" password host user
  [[ "$mail_from" =~ $MAIL_FROM_PATTERN ]] ||
    fail "usage: setup-dokploy.sh mail 'BARZ AI <address>' [resend|gmail] < file-holding-the-key"
  IFS= read -r password || true
  case "$provider" in
    resend)
      host=smtp.resend.com
      user=resend
      [[ "$password" =~ ^re_[A-Za-z0-9_-]+$ ]] ||
        fail "pipe the Resend API key (re_...) on stdin. Nothing was changed."
      ;;
    gmail)
      host=smtp.gmail.com
      user="${mail_from##*<}"
      user="${user%>}"
      # Google shows the password in groups of four; the spaces aren't part of it.
      password="${password//[[:space:]]/}"
      [[ "$password" =~ ^[a-z]{16}$ ]] ||
        fail "pipe the 16-letter Google app password on stdin. Nothing was changed."
      ;;
    *) fail "the mail provider must be resend or gmail. Nothing was changed." ;;
  esac
  # Port 465 is TLS from connect, which is what SMTP_SECURE=true means to the server.
  set_vars \
    MAIL_TRANSPORT smtp \
    MAIL_FROM "$mail_from" \
    SMTP_HOST "$host" \
    SMTP_PORT 465 \
    SMTP_SECURE true \
    SMTP_USER "$user" \
    SMTP_PASSWORD "$password"
  echo "Set email through $provider in $ENV_FILE. Restart the server to use it."
}

# Prints a Pakistani mobile number as 92XXXXXXXXXX, or fails.
pakistani_mobile() {
  local digits="${1//[ ()-]/}"
  digits="${digits#+}"
  digits="${digits#00}"
  [[ "$digits" == 03* ]] && digits="92${digits#0}"
  [[ "$digits" =~ ^923[0-9]{9}$ ]] || return 1
  printf '%s' "$digits"
}

set_whatsapp() {
  require_env_file
  local usage="usage: setup-dokploy.sh whatsapp <bot number> <owner number> [--youtube on|off]"
  local bot owner youtube
  (($# == 2 || $# == 4)) || fail "$usage"
  bot="$(pakistani_mobile "$1")" ||
    fail "the bot number must look like 03001234567 or 923001234567. Nothing was changed."
  owner="$(pakistani_mobile "$2")" ||
    fail "the owner number must look like 03001234567 or 923001234567. Nothing was changed."
  [[ "$bot" != "$owner" ]] ||
    fail "the bot needs its own number, not the owner's. Nothing was changed."
  youtube="$(read_var "$ENV_FILE" BEAT_IMPORT_YOUTUBE)"
  if (($# == 4)); then
    case "$3 $4" in
      "--youtube on") youtube=true ;;
      "--youtube off") youtube=false ;;
      *) fail "$usage" ;;
    esac
  fi
  # A missing file would make Docker create an empty folder in its place.
  [[ -f "$BARZ_DIR/n8n/import.sh" && -d "$BARZ_DIR/n8n/workflows" ]] ||
    fail "copy the repo's n8n folder to $BARZ_DIR/n8n first. Nothing was changed."

  local name
  for name in INTEGRATION_TOKEN WAHA_API_KEY N8N_ENCRYPTION_KEY N8N_EVENTS_TOKEN; do
    ensure_secret "$name"
  done
  set_vars \
    WHATSAPP_ENABLED true \
    WHATSAPP_BOT_NUMBER "+$bot" \
    OWNER_WHATSAPP_NUMBER "$owner" \
    N8N_EVENTS_URL http://n8n:5678/webhook/barz-events \
    WHATSAPP_MEDIA_ORIGIN http://waha:3000 \
    BEAT_IMPORT_YOUTUBE "${youtube:-false}"
  echo "Turned WhatsApp on in $ENV_FILE: bot $bot, owner $owner, YouTube import ${youtube:-false}."
}

obscured_secret() {
  secret | docker run --rm -i --network none "$1" rclone obscure -
}

set_backups() {
  require_env_file
  [[ -e "$BARZ_DIR/.env.mongo" ]] || fail "$BARZ_DIR/.env.mongo is missing."
  local image backup_password restore_password crypt_password crypt_salt
  image="$(read_var "$ENV_FILE" IMAGE_REPOSITORY)/backup:$(read_var "$ENV_FILE" IMAGE_TAG)"
  docker image inspect "$image" >/dev/null 2>&1 || fail "build $image first. Nothing was changed."
  backup_password="$(read_var "$BARZ_DIR/.env.mongo" MONGO_BACKUP_PASSWORD)"
  restore_password="$(read_var "$BARZ_DIR/.env.mongo" MONGO_RESTORE_PASSWORD)"
  [[ -n "$backup_password" && -n "$restore_password" ]] ||
    fail "$BARZ_DIR/.env.mongo has no backup or restore password. Nothing was changed."

  mkdir -p "$BARZ_DIR/backups"
  docker run --rm --network none --user 0:0 -v "$BARZ_DIR/backups:/backups" "$image" \
    sh -c "chown $IMAGE_USER /backups && chmod 700 /backups"

  if [[ -e "$BARZ_DIR/.env.backup" ]]; then
    echo "Kept $BARZ_DIR/.env.backup: new encryption keys could not read the old backups."
  else
    crypt_password="$(obscured_secret "$image")"
    crypt_salt="$(obscured_secret "$image")"
    {
      printf 'MONGO_BACKUP_PASSWORD=%s\n' "$backup_password"
      printf 'BACKUP_REMOTE=barz_crypt:\n'
      printf 'RCLONE_CONFIG_BARZ_CRYPT_TYPE=crypt\n'
      printf 'RCLONE_CONFIG_BARZ_CRYPT_REMOTE=/backups\n'
      printf 'RCLONE_CONFIG_BARZ_CRYPT_PASSWORD=%s\n' "$crypt_password"
      printf 'RCLONE_CONFIG_BARZ_CRYPT_PASSWORD2=%s\n' "$crypt_salt"
      printf 'RCLONE_CONFIG_BARZ_CRYPT_DIRECTORY_NAME_ENCRYPTION=false\n'
      printf 'BACKUP_RETENTION_DAYS=%s\n' "$BACKUP_RETENTION_DAYS"
      printf 'BACKUP_LOCAL_DIR=/backups\n'
      printf 'BACKUP_MIN_FREE_GB=%s\n' "$BACKUP_MIN_FREE_GB"
    } | write_private "$BARZ_DIR/.env.backup"
  fi
  printf 'MONGO_RESTORE_PASSWORD=%s\n' "$restore_password" | write_private "$BARZ_DIR/.env.restore"
  # Compose reads it from .env, so every later "up -d" keeps the backup service running.
  set_vars COMPOSE_PROFILES backup
  echo "Turned nightly backups on, to $BARZ_DIR/backups. Copy .env.backup off this server too:"
  echo "without its encryption keys no backup can be read."
}

write_route() {
  [[ -d "$TRAEFIK_DYNAMIC_DIR" ]] || fail "$TRAEFIK_DYNAMIC_DIR not found; is Dokploy installed?"
  # Same shape as Dokploy's own app routes: HTTP redirects to HTTPS, Let's Encrypt on websecure.
  cat >"$TRAEFIK_DYNAMIC_DIR/barz.yml" <<EOF
http:
  routers:
    barz-router:
      rule: Host(\`$BARZ_HOST\`)
      service: barz-service
      middlewares:
        - redirect-to-https
      entryPoints:
        - web
    barz-router-websecure:
      rule: Host(\`$BARZ_HOST\`)
      service: barz-service
      entryPoints:
        - websecure
      tls:
        certResolver: letsencrypt
  services:
    barz-service:
      loadBalancer:
        servers:
          - url: http://barz-web:80
        passHostHeader: true
EOF
  echo "Wrote $TRAEFIK_DYNAMIC_DIR/barz.yml for https://$BARZ_HOST."
}

case "${1:-}" in
  secrets) write_secrets ;;
  key) set_key ;;
  route) write_route ;;
  mail) set_mail "${@:2}" ;;
  whatsapp) set_whatsapp "${@:2}" ;;
  backups) set_backups ;;
  *) fail "usage: setup-dokploy.sh secrets|key|route|mail|whatsapp|backups" ;;
esac
