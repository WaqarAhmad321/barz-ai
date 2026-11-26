#!/usr/bin/env bash
# Restores a backup made by backup.sh into the stack this container runs in, as the restore-role
# user: the barz database from one mongodump archive (dropping each collection it restores) and
# the storage volume as it was at that archive's run: the current copy plus every file a later
# run moved to storage/deleted/. Stop the server and the audio service first.
#
#   restore.sh latest --confirm-overwrite
#   restore.sh mongo-2026-11-26T21-30-00Z.archive.gz --confirm-overwrite
set -Eeuo pipefail

# shellcheck source-path=SCRIPTDIR source=backup-lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/backup-lib.sh"

: "${MONGODB_URI:?Set MONGODB_URI}"
: "${MONGO_RESTORE_PASSWORD:?Set MONGO_RESTORE_PASSWORD in .env.restore}"
: "${STORAGE_DIR:?Set STORAGE_DIR}"
: "${BACKUP_REMOTE:?Set BACKUP_REMOTE to the rclone crypt remote, for example barz_crypt:}"

ARCHIVE_PATTERN='^mongo-([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z)\.archive\.gz$'

archive_name="${1:-}"
if [ -z "$archive_name" ] || [ "${2:-}" != "--confirm-overwrite" ]; then
  echo "Usage: restore.sh <latest | mongo-<stamp>.archive.gz> --confirm-overwrite" >&2
  echo "This replaces the barz database and the storage volume with the backup." >&2
  exit 2
fi
require_crypt_remote

if [ "$archive_name" = "latest" ]; then
  archive_name="$(rclone lsf "${BACKUP_REMOTE}mongo/" --include "mongo-*.archive.gz" | sort | tail -n 1)"
  if [ -z "$archive_name" ]; then
    echo "No mongo-*.archive.gz under ${BACKUP_REMOTE}mongo/." >&2
    exit 1
  fi
fi
if [[ ! "$archive_name" =~ $ARCHIVE_PATTERN ]]; then
  echo "Name an archive as mongo-<YYYY-MM-DDTHH-MM-SSZ>.archive.gz, or use latest." >&2
  exit 2
fi
stamp="${BASH_REMATCH[1]}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
rclone copyto "${BACKUP_REMOTE}mongo/$archive_name" "$work/$archive_name"
write_tool_config "$work/mongorestore.yaml" "$MONGO_RESTORE_PASSWORD"
mongorestore --config="$work/mongorestore.yaml" --username restore \
  --archive="$work/$archive_name" --gzip --nsInclude "barz.*" --drop

# Run folders are named by their stamp, so a string comparison orders them in time. A run takes
# its dump before its sync, so files in this run's folder and later ones may be referenced by the
# dump; any extra file is an orphan the storage clean-up job removes.
rclone sync "${BACKUP_REMOTE}storage/current" "$STORAGE_DIR" --exclude "/tmp/**"
while IFS= read -r run; do
  run="${run%/}"
  if [[ ! "$run" < "$stamp" ]]; then
    rclone copy "${BACKUP_REMOTE}storage/deleted/$run" "$STORAGE_DIR"
  fi
done < <(rclone lsf --dirs-only "${BACKUP_REMOTE}storage/deleted/" | sort)
echo "Restored $archive_name and the storage volume as of $stamp. Start the stack and run the deploy checks."
