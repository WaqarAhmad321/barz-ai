#!/usr/bin/env bash
# Writes ~/barz/.env for the demo deploy on MongoDB Atlas (docs/runbooks/deploy.md, "Demo deploy").
# Run it on the server in a terminal: ssh -t <user>@<server> 'bash ~/barz/setup-secrets.sh'
# It asks for the Anthropic key and the Atlas URI without echoing them, and generates the audio
# token. Pass --force to replace an existing .env.
set -euo pipefail

readonly BARZ_DIR="${BARZ_DIR:-$HOME/barz}"
readonly ENV_FILE="$BARZ_DIR/.env"
readonly APP_ORIGIN="${APP_ORIGIN:-https://85-211-253-5.sslip.io}"
readonly IMAGE_REPOSITORY="${IMAGE_REPOSITORY:-ghcr.io/waqarahmad321/barz-ai}"
readonly IMAGE_TAG="${IMAGE_TAG:-bb3ca3c092a603f10b1b9be15a1ba689718d3c74}"
readonly DATABASE_NAME="barz"
# The server's own check (server/src/config.ts): a database name in the path is required.
readonly MONGODB_URI_PATTERN='^mongodb(\+srv)?://[^/[:space:]]+/[A-Za-z0-9_-]{1,63}(\?[^[:space:]]*)?$'

fail() {
  echo "setup-secrets: $*" >&2
  exit 1
}

force=false
case "${1:-}" in
  "") ;;
  --force) force=true ;;
  *) fail "unknown argument '$1'. Usage: setup-secrets.sh [--force]" ;;
esac

[[ -t 0 ]] || fail "run this in a terminal (ssh -t ...), so the secrets can be typed without echo."
command -v openssl >/dev/null || fail "openssl is missing. Install it with: sudo apt-get install -y openssl"
if [[ -e "$ENV_FILE" && "$force" != true ]]; then
  fail "$ENV_FILE already exists. Rerun with --force to replace it."
fi

# Atlas hands out URIs such as mongodb+srv://user:pass@cluster0.x.mongodb.net/?retryWrites=true,
# with no database; the app's database is added when the path is empty.
with_database() {
  local uri="$1" scheme rest authority path query=""
  scheme="${uri%%://*}"
  rest="${uri#*://}"
  authority="${rest%%[/?]*}"
  rest="${rest#"$authority"}"
  rest="${rest#/}"
  path="${rest%%\?*}"
  [[ "$rest" == *\?* ]] && query="?${rest#*\?}"
  printf '%s://%s/%s%s' "$scheme" "$authority" "${path:-$DATABASE_NAME}" "$query"
}

read -rsp "ANTHROPIC_API_KEY (starts with sk-ant-): " anthropic_api_key
echo
[[ "$anthropic_api_key" == sk-ant-* ]] || fail "the Anthropic key must start with sk-ant-. Nothing was written."

read -rsp "MONGODB_URI (the Atlas mongodb+srv:// URI): " atlas_uri
echo
[[ "$atlas_uri" == mongodb://* || "$atlas_uri" == mongodb+srv://* ]] ||
  fail "the URI must start with mongodb+srv://. Nothing was written."
[[ "$atlas_uri" != *"<"* ]] ||
  fail "the URI still has a <placeholder>. Put the database user's password in it. Nothing was written."
mongodb_uri="$(with_database "$atlas_uri")"
[[ "$mongodb_uri" =~ $MONGODB_URI_PATTERN ]] ||
  fail "the URI is not in the form mongodb+srv://user:password@host/barz?options. Nothing was written."
[[ "$mongodb_uri" != *"'"* && "$anthropic_api_key" != *"'"* ]] ||
  fail "a value contains a single quote, which .env cannot hold. Nothing was written."

audio_service_token="$(openssl rand -hex 32)"

mkdir -p "$BARZ_DIR"
umask 077
tmp_file="$(mktemp "$BARZ_DIR/.env.XXXXXX")"
trap 'rm -f "$tmp_file"' EXIT
# printf is a shell builtin, so no secret appears in the process list.
{
  printf '%s\n' "# Written by setup-secrets.sh for the demo deploy on MongoDB Atlas."
  printf 'APP_ORIGIN=%s\n' "$APP_ORIGIN"
  printf 'IMAGE_REPOSITORY=%s\n' "$IMAGE_REPOSITORY"
  printf 'IMAGE_TAG=%s\n' "$IMAGE_TAG"
  printf 'LOG_LEVEL=info\n'
  printf 'AI_PROVIDER=anthropic\n'
  printf 'AI_DAILY_BUDGET_USD=2\n'
  printf 'AI_MONTHLY_BUDGET_USD=30\n'
  printf "MAIL_FROM='BARZ AI <no-reply@%s>'\n" "${APP_ORIGIN#https://}"
  printf '%s\n' "# The production file interpolates it; the Atlas override replaces the URI that uses it."
  printf 'MONGO_APP_PASSWORD=unused-on-atlas\n'
  printf "AUDIO_SERVICE_TOKEN='%s'\n" "$audio_service_token"
  printf "MONGODB_URI='%s'\n" "$mongodb_uri"
  printf "ANTHROPIC_API_KEY='%s'\n" "$anthropic_api_key"
} >"$tmp_file"
chmod 600 "$tmp_file"
mv "$tmp_file" "$ENV_FILE"
trap - EXIT

echo "Wrote $ENV_FILE (mode 600). Next: docker login ghcr.io, then pull and start the stack."
