#!/usr/bin/env bash
# Backs up the barz database (a gzipped mongodump archive, as the backup-role user) and the storage
# volume (an rclone sync whose replaced and deleted files move to a folder named by the run) to
# the crypt remote BACKUP_REMOTE, then pings BACKUP_HEARTBEAT_URL. Any failure exits non-zero and
# skips the ping, so the uptime service alerts. A remote that is not a crypt remote is refused.
#
# Optional: BACKUP_RETENTION_DAYS deletes older dumps and replaced files after a good run (unset,
# the bucket's lifecycle rules do it). When the remote is a folder on this machine, BACKUP_LOCAL_DIR
# names it and BACKUP_MIN_FREE_GB is the free disk space a run never eats into.
#
#   backup.sh            one run
#   backup.sh --nightly  run every day at BACKUP_TIME_UTC (HH:MM, default 21:30, 02:30 in Karachi)
set -Eeuo pipefail

# shellcheck source-path=SCRIPTDIR source=backup-lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/backup-lib.sh"

: "${MONGODB_URI:?Set MONGODB_URI}"
: "${MONGO_BACKUP_PASSWORD:?Set MONGO_BACKUP_PASSWORD in .env.backup}"
: "${STORAGE_DIR:?Set STORAGE_DIR}"
: "${BACKUP_REMOTE:?Set BACKUP_REMOTE to the rclone crypt remote, for example barz_crypt:}"
require_crypt_remote
if [ -n "${BACKUP_RETENTION_DAYS:-}" ] && [[ ! "$BACKUP_RETENTION_DAYS" =~ ^[1-9][0-9]*$ ]]; then
  echo "BACKUP_RETENTION_DAYS must be a whole number of days, 1 or more." >&2
  exit 2
fi
if [ -n "${BACKUP_LOCAL_DIR:-}" ] && [[ ! "${BACKUP_MIN_FREE_GB:-}" =~ ^[1-9][0-9]*$ ]]; then
  echo "BACKUP_MIN_FREE_GB must be a whole number, 1 or more, when BACKUP_LOCAL_DIR is set." >&2
  exit 2
fi

BYTES_PER_GB=$((1024 * 1024 * 1024))
STAMP_FORMAT=+%Y-%m-%dT%H-%M-%SZ

log() {
  printf '{"level":"%s","time":"%s","service":"barz-backup","msg":"%s"}\n' \
    "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$2"
}

trap 'log error "backup step failed: ${BASH_COMMAND%% *}"' ERR

# Prints how many bytes a run may still write to BACKUP_LOCAL_DIR; fails when there are none.
spare_bytes() {
  local free spare
  free="$(df --output=avail --block-size=1 "$BACKUP_LOCAL_DIR" | tail -n 1)"
  spare=$((free - BACKUP_MIN_FREE_GB * BYTES_PER_GB))
  if [ "$spare" -le 0 ]; then
    log error "less than $BACKUP_MIN_FREE_GB GB of disk is free, so nothing more is written" >&2
    return 1
  fi
  echo "$spare"
}

prune_old_runs() {
  local cutoff archives runs name stamp
  cutoff="$(date -u -d "$BACKUP_RETENTION_DAYS days ago" "$STAMP_FORMAT")"
  archives="$(rclone lsf "${BACKUP_REMOTE}mongo/" --include "mongo-*.archive.gz")"
  for name in $archives; do
    stamp="${name#mongo-}"
    if [[ "${stamp%.archive.gz}" < "$cutoff" ]]; then
      rclone deletefile "${BACKUP_REMOTE}mongo/$name"
    fi
  done
  runs="$(list_deleted_runs)"
  for stamp in $runs; do
    if [[ "$stamp" < "$cutoff" ]]; then
      rclone purge "${BACKUP_REMOTE}storage/deleted/$stamp"
    fi
  done
}

run_once() {
  local stamp archive spare
  local transfer_limit=()
  stamp="$(date -u "$STAMP_FORMAT")"
  if [ -n "${BACKUP_LOCAL_DIR:-}" ]; then
    spare_bytes >/dev/null
  fi
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  archive="$work/mongo-$stamp.archive.gz"

  write_tool_config "$work/mongodump.yaml" "$MONGO_BACKUP_PASSWORD"
  mongodump --config="$work/mongodump.yaml" --username backup --archive="$archive" --gzip
  rclone copyto "$archive" "${BACKUP_REMOTE}mongo/mongo-$stamp.archive.gz"
  if [ -n "${BACKUP_LOCAL_DIR:-}" ]; then
    spare="$(spare_bytes)"
    transfer_limit=(--max-transfer "${spare}B" --cutoff-mode cautious)
  fi
  rclone sync "$STORAGE_DIR" "${BACKUP_REMOTE}storage/current" "${transfer_limit[@]}" \
    --exclude "/tmp/**" --backup-dir "${BACKUP_REMOTE}storage/deleted/$stamp"
  if [ -n "${BACKUP_RETENTION_DAYS:-}" ]; then
    prune_old_runs
  fi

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
