#!/usr/bin/env bash
# First-time setup of BARZ on a shared Dokploy server (docs/runbooks/deploy.md, "Dokploy server").
#   setup-dokploy.sh secrets   generates every secret and writes .env and .env.mongo next to this
#                              script (mode 600). It never replaces existing files, so rerunning it
#                              keeps the database password. The co-writer stays off until `key`.
#   setup-dokploy.sh key       reads the Anthropic key from stdin and sets it in .env; restart the
#                              server afterwards.
#   setup-dokploy.sh route     adds the Traefik route for BARZ_HOST to Dokploy's dynamic config.
set -euo pipefail

readonly BARZ_DIR="${BARZ_DIR:-$(cd "$(dirname "$0")" && pwd)}"
readonly BARZ_HOST="${BARZ_HOST:-barz.168-231-105-99.sslip.io}"
readonly TRAEFIK_DYNAMIC_DIR="${TRAEFIK_DYNAMIC_DIR:-/etc/dokploy/traefik/dynamic}"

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
  [[ -e "$BARZ_DIR/.env" ]] && fail "$BARZ_DIR/.env already exists; remove it first to start over."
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
  } | write_private "$BARZ_DIR/.env"

  if [[ ! -e "$BARZ_DIR/.env.mongo" ]]; then
    {
      printf 'MONGO_INITDB_ROOT_PASSWORD=%s\n' "$(secret)"
      printf 'MONGO_BACKUP_PASSWORD=%s\n' "$(secret)"
      printf 'MONGO_RESTORE_PASSWORD=%s\n' "$(secret)"
    } | write_private "$BARZ_DIR/.env.mongo"
  fi
  echo "Wrote $BARZ_DIR/.env and $BARZ_DIR/.env.mongo (mode 600)."
}

set_key() {
  [[ -e "$BARZ_DIR/.env" ]] || fail "run 'secrets' first."
  local anthropic_api_key
  IFS= read -r anthropic_api_key || true
  [[ "$anthropic_api_key" == sk-ant-* ]] ||
    fail "pipe the Anthropic key (sk-ant-...) on stdin. Nothing was changed."
  [[ "$anthropic_api_key" != *"'"* ]] || fail "the key contains a quote. Nothing was changed."
  {
    grep -v '^ANTHROPIC_API_KEY=' "$BARZ_DIR/.env" || true
    printf "ANTHROPIC_API_KEY='%s'\n" "$anthropic_api_key"
  } | write_private "$BARZ_DIR/.env"
  echo "Set the Anthropic key in $BARZ_DIR/.env. Restart the server to use it."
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
  *) fail "usage: setup-dokploy.sh secrets|key|route" ;;
esac
