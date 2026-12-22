# syntax=docker/dockerfile:1

# The backup service: mongodump and mongorestore from the MongoDB image the stack runs, rclone for
# the encrypted off-site copy, and the two scripts with their shared helpers. Build from the repository root:
# docker build -f deploy/backup.Dockerfile .
FROM rclone/rclone:1.71.2 AS rclone

FROM mongo:8.0.38
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY --chmod=0755 deploy/backup.sh deploy/restore.sh deploy/backup-lib.sh /usr/local/bin/
# Remotes come from RCLONE_CONFIG_* variables in .env.backup, never from a config file.
ENV RCLONE_CONFIG=/dev/null
# A new storage volume takes this folder's owner, so a restore onto an empty server can write to it.
RUN mkdir -p /data/storage && chown 10001:10001 /data/storage
# The server's user, so restored storage files stay readable and deletable by the server.
USER 10001:10001
ENTRYPOINT []
CMD ["backup.sh", "--nightly"]
