#!/usr/bin/env bash
# Restores a backup made by backup.sh into the stack this container runs in: the barz database
# from one mongodump archive (dropping each collection it restores) and the storage volume from
# the remote's current copy. Stop the server and the audio service first.
#
#   restore.sh latest --confirm-overwrite
#   restore.sh mongo-2026-11-26T21-30-00Z.archive.gz --confirm-overwrite
set -Eeuo pipefail

: "${MONGODB_URI:?Set MONGODB_URI}"
: "${STORAGE_DIR:?Set STORAGE_DIR}"
: "${BACKUP_REMOTE:?Set BACKUP_REMOTE to the rclone crypt remote, for example barz-crypt:}"

archive_name="${1:-}"
if [ -z "$archive_name" ] || [ "${2:-}" != "--confirm-overwrite" ]; then
  echo "Usage: restore.sh <latest | mongo-<stamp>.archive.gz> --confirm-overwrite" >&2
  echo "This replaces the barz database and the storage volume with the backup." >&2
  exit 2
fi

if [ "$archive_name" = "latest" ]; then
  archive_name="$(rclone lsf "${BACKUP_REMOTE}mongo/" --include "mongo-*.archive.gz" | sort | tail -n 1)"
  if [ -z "$archive_name" ]; then
    echo "No mongo-*.archive.gz under ${BACKUP_REMOTE}mongo/." >&2
    exit 1
  fi
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
rclone copyto "${BACKUP_REMOTE}mongo/$archive_name" "$work/$archive_name"
(umask 077 && printf 'uri: "%s"\n' "$MONGODB_URI" > "$work/mongorestore.yaml")
mongorestore --config="$work/mongorestore.yaml" --archive="$work/$archive_name" --gzip \
  --nsInclude "barz.*" --drop
rclone sync "${BACKUP_REMOTE}storage/current" "$STORAGE_DIR" --exclude "/tmp/**"
echo "Restored $archive_name and the storage volume. Start the stack and run the deploy checks."
