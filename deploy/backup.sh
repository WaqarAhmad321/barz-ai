#!/usr/bin/env bash
# Backs up the barz database (a gzipped mongodump archive) and the storage volume (an rclone sync
# whose replaced and deleted files move to a dated folder) to the encrypted remote BACKUP_REMOTE,
# then pings BACKUP_HEARTBEAT_URL. Any failure exits non-zero and skips the ping, so the uptime
# service alerts.
#
#   backup.sh            one run
#   backup.sh --nightly  run every day at BACKUP_TIME_UTC (HH:MM, default 21:30, 02:30 in Karachi)
set -Eeuo pipefail

: "${MONGODB_URI:?Set MONGODB_URI}"
: "${STORAGE_DIR:?Set STORAGE_DIR}"
: "${BACKUP_REMOTE:?Set BACKUP_REMOTE to the rclone crypt remote, for example barz-crypt:}"

log() {
  printf '{"level":"%s","time":"%s","service":"barz-backup","msg":"%s"}\n' \
    "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$2"
}

trap 'log error "backup step failed: ${BASH_COMMAND%% *}"' ERR

run_once() {
  local stamp archive
  stamp="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  archive="$work/mongo-$stamp.archive.gz"

  # The URI carries the password; a 0600 config file keeps it out of the process list.
  (umask 077 && printf 'uri: "%s"\n' "$MONGODB_URI" > "$work/mongodump.yaml")
  mongodump --config="$work/mongodump.yaml" --archive="$archive" --gzip
  rclone copyto "$archive" "${BACKUP_REMOTE}mongo/mongo-$stamp.archive.gz"
  rclone sync "$STORAGE_DIR" "${BACKUP_REMOTE}storage/current" \
    --exclude "/tmp/**" --backup-dir "${BACKUP_REMOTE}storage/deleted/$stamp"

  if [ -n "${BACKUP_HEARTBEAT_URL:-}" ]; then
    curl -fsS --max-time 10 --retry 3 --output /dev/null "$BACKUP_HEARTBEAT_URL"
  fi
  log info "backup $stamp complete"
}

seconds_until() {
  local now next
  now="$(date -u +%s)"
  next="$(date -u -d "today $1" +%s)"
  if [ "$next" -le "$now" ]; then
    next="$(date -u -d "tomorrow $1" +%s)"
  fi
  echo $((next - now))
}

if [ "${1:-}" != "--nightly" ]; then
  run_once
  exit 0
fi

at="${BACKUP_TIME_UTC:-21:30}"
log info "nightly backups at $at UTC"
while true; do
  sleep "$(seconds_until "$at")"
  # A fresh process: errexit is ignored inside an if condition, even in a subshell.
  if ! "${BASH_SOURCE[0]}"; then
    log error "backup failed; the heartbeat was not sent"
  fi
done
