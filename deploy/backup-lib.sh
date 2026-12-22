# Shared by backup.sh and restore.sh (sourced, not run).
# shellcheck shell=bash

# Backups hold artists' private work, so they only ever go to, or come from, an rclone crypt
# remote; a plain bucket remote is refused before anything is read or written.
require_crypt_remote() {
  local name="${BACKUP_REMOTE%%:*}"
  if [ "$name" = "$BACKUP_REMOTE" ] || [ -z "$name" ]; then
    echo "BACKUP_REMOTE must name an rclone remote, for example barz_crypt:" >&2
    exit 2
  fi
  if ! rclone listremotes --type crypt | grep -Fqx "$name:"; then
    echo "BACKUP_REMOTE ($name:) is not an rclone crypt remote; refusing to continue." >&2
    exit 2
  fi
}

# Writes a 0600 mongo tools config holding the password, so it stays out of the process list.
write_tool_config() {
  local path="$1" password="$2"
  (umask 077 && printf 'uri: "%s"\npassword: "%s"\n' "$MONGODB_URI" "$password" > "$path")
}

# Lists the storage/deleted/<stamp> folders by stamp, oldest first; none is not an error.
list_deleted_runs() {
  rclone lsf --dirs-only --recursive --max-depth 2 --filter "- /current/**" \
    "${BACKUP_REMOTE}storage/" | sed -n 's|^deleted/\(..*\)/$|\1|p' | sort
}
