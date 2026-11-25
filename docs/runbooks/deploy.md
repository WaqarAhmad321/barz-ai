# Deploy

How to deploy, verify and roll back BARZ AI on one Linux server, per [ADR 0011](../decisions/0011-single-server-deploy-with-docker-compose.md). The landing site deploys to Vercel.

Steps marked **[OWNER]** need an account or a decision only the owner has: the server provider, the DNS registrar, the off-site bucket, the mail provider, the Anthropic key, the uptime service, Vercel.

## What runs

`deploy/docker-compose.prod.yml` starts: Caddy (HTTPS, the built client, reverse proxy to the API), the server, the audio service, MongoDB as a single-node replica set, and a backup job. Only Caddy publishes ports (80 and 443). MongoDB and the audio service are on the private compose network only. The server and the audio service share one storage volume.

## 1. Provision the server [OWNER]

1. Create an Ubuntu LTS server with enough disk for MongoDB, audio storage and one night of backups. Add your SSH key.
2. Update and install the basics:
   ```bash
   sudo apt update && sudo apt full-upgrade -y
   sudo apt install -y ufw fail2ban unattended-upgrades
   ```
3. Install Docker Engine and the Compose plugin from Docker's official apt repository (follow Docker's current install guide).
4. Create a non-root deploy user in the `docker` group and copy your SSH key to it:
   ```bash
   sudo adduser --disabled-password deploy
   sudo usermod -aG docker deploy
   sudo mkdir -p /home/deploy/.ssh && sudo cp ~/.ssh/authorized_keys /home/deploy/.ssh/
   sudo chown -R deploy:deploy /home/deploy/.ssh
   ```
5. Harden SSH: key login only, root login off (`PasswordAuthentication no`, `PermitRootLogin no` in `/etc/ssh/sshd_config.d/`), then `sudo systemctl reload ssh`.
6. Firewall: allow only SSH, HTTP and HTTPS.
   ```bash
   sudo ufw default deny incoming && sudo ufw default allow outgoing
   sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
   sudo ufw enable
   ```
   Docker publishes ports around ufw. Publish only Caddy's ports in the compose file, and never publish MongoDB or the audio service.

## 2. DNS [OWNER]

Create `A` (and `AAAA` if the server has IPv6) records pointing at the server:

- the app host, for example `app.<domain>`: the client and `/api`
- the API host if served separately, for example `api.<domain>`; the Caddyfile in `deploy/` says which hosts it expects

Wait until `dig +short app.<domain>` returns the server address before the first start, so Caddy can obtain certificates.

## 3. Secrets on the server

As the `deploy` user:

```bash
mkdir -p ~/barz && cd ~/barz
```

1. Copy `deploy/docker-compose.prod.yml`, the `Caddyfile` and the backup scripts to `~/barz` (from the repo checkout, or `scp`).
2. Create `~/barz/.env` from `.env.example` with production values. Set `NODE_ENV=production`, the real origins, strong random secrets (`openssl rand -hex 32` each), the audio shared token, SMTP credentials **[OWNER]**, `ANTHROPIC_API_KEY` **[OWNER]**, the AI provider set to `anthropic`, and `TRUST_PROXY` hops as the core spec defines (one, for Caddy).
3. `chmod 600 ~/barz/.env`. Never commit it, never paste it in chat, never print it.
4. Create `~/barz/.env.backup` for the backup job (bucket and rclone settings, see Backups).

## 4. Registry access

Images are built and pushed by CI, tagged with the commit SHA. On the server, log in to the registry with a read-only token **[OWNER]**:

```bash
echo "$REGISTRY_TOKEN" | docker login ghcr.io -u <user> --password-stdin
```

Set the image tag in `.env` as `IMAGE_TAG=<sha>` (the compose file reads it for the server, audio and client images).

## 5. First deploy

```bash
cd ~/barz
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail=100 server
```

On first start MongoDB initialises the replica set, then the server runs its migrations (see below) and starts. Caddy obtains certificates on the first request to each host.

## 6. Migrations

Migrations live in `server/migrations/` and run when the server starts, before it accepts traffic, guarded by a lock so two instances do not run them at once. A failed migration stops the server with a clear log line and leaves the old data as it was.

- Before a deploy that includes a migration, take a backup first (see Backups).
- A migration is written to be safe to run again. A migration that cannot be undone is called out in its commit message and the rollback below needs the restore drill instead of an image rollback.

## 7. Verify after every deploy

1. Health and readiness through Caddy:
   ```bash
   curl -fsS https://app.<domain>/api/v1/health
   curl -fsS https://app.<domain>/api/v1/health/ready
   ```
   Both answer 200. Ready answers 503 when MongoDB or the audio service is unreachable.
2. Provider and version: the health body reports the running version; check it equals the new tag and that the AI provider is `anthropic`.
3. Headers: `curl -sI https://app.<domain>` shows HSTS and the CSP, and no `X-Powered-By`.
4. Internal ports closed: from another machine, `nc -zv <server-ip> 27017` and the audio service port both fail.
5. Smoke journey in a browser: sign up with a real address, open the real verification email, create a song, send one co-writer message, upload a small take and play it back, then delete the account.
6. Logs are clean: `docker compose -f docker-compose.prod.yml logs --since=10m | grep -i error` shows nothing unexpected.
7. The items under "Deploy" in `.claude/skills/_QA_CHECKLIST.md` pass.

## 8. Update

```bash
cd ~/barz
sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=<new-sha>/' .env
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

Write the previous tag down first (it is in the old `.env` line, or run `docker compose -f docker-compose.prod.yml images`). Then run section 7.

## 9. Rollback

To the previous image tags:

```bash
cd ~/barz
sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=<previous-sha>/' .env
docker compose -f docker-compose.prod.yml up -d
```

Then run section 7. If the failed deploy ran a migration that changed data, the old image may not read the new data: restore the pre-deploy backup instead (section 11).

## 10. Backups

A backup job in the compose file runs nightly and does two things, then copies both off the server with rclone.

1. MongoDB: `mongodump --archive --gzip` of the whole database to a dated file.
2. Storage: an archive (or `rclone sync`) of the shared storage volume.

Setup:

1. Create a bucket in an object store the owner provides **[OWNER]** (S3-compatible, Backblaze B2 or similar) and an access key limited to that bucket.
2. Configure an rclone remote on the server and put its settings in `~/barz/.env.backup`. Test: `docker compose -f docker-compose.prod.yml run --rm backup rclone lsd remote:`.
3. Set a lifecycle rule on the bucket to keep, for example, 14 daily and 8 weekly copies **[OWNER]**.
4. Encrypt backups before upload (rclone `crypt` remote) because they hold artists' private work. Keep the crypt password outside the server **[OWNER]**.
5. Alert when a backup fails: the job exits non-zero, writes a log line, and pings the uptime service's heartbeat URL on success so a missing ping alerts **[OWNER]**.

## 11. Restore drill

Run the drill after setup and every quarter. It restores into a scratch environment and never touches production.

1. On a spare machine or a separate compose project, download the latest dump and storage archive with rclone and decrypt them.
2. Start only MongoDB from the prod compose file under another project name (`-p barz-drill`), then:
   ```bash
   docker compose -p barz-drill -f docker-compose.prod.yml run --rm mongo-restore \
     mongorestore --archive=/backup/mongo.archive.gz --gzip --drop
   ```
3. Unpack the storage archive into the drill's storage volume.
4. Start the stack, run section 7 against it, and open a known song with its take and play it.
5. Record the time it took. That is your recovery time.
6. Tear down the drill: `docker compose -p barz-drill down -v`.

To restore production after a real loss: stop the stack, restore the database and storage the same way into the production volumes, start, verify, and tell affected artists if data after the last backup is lost.

## 12. Monitoring and logs

- Uptime: add a monitor on `https://app.<domain>/api/v1/health/ready` with alerts to the owner's email or phone **[OWNER]**. Use a heartbeat monitor for the backup job.
- Logs are structured JSON on stdout: `docker compose -f docker-compose.prod.yml logs -f server`. Docker's log driver is set to rotate (`max-size`, `max-file`) in the compose file so logs do not fill the disk.
- Disk: alert when the volume is over 80 percent full; audio storage grows with use.
- Look for 5xx rates, repeated `ai_budget_exceeded`, jobs stuck in `running` past their lease, and certificate renewal failures from Caddy.

## 13. Rotate secrets

Rotate on a schedule and at once after any suspected leak. Edit `~/barz/.env`, then `docker compose -f docker-compose.prod.yml up -d` to recreate the changed services.

| Secret | Effect of rotating |
|---|---|
| Session secret | Signs every artist out |
| Token secret (verification, reset) | Pending emailed links stop working |
| Audio shared token | Change on the server and the audio service together; jobs retry after the restart |
| `ANTHROPIC_API_KEY` | Revoke the old key in the Anthropic console **[OWNER]** after the new one works |
| SMTP password | Update at the mail provider **[OWNER]** first |
| Registry token | Create a new token **[OWNER]**, `docker login` again |
| Backup bucket key and crypt password | Create new keys **[OWNER]**; run a backup and a drill afterwards |

## 14. Landing site on Vercel [OWNER]

1. In Vercel, import the repository and set the root directory to `landing/`. Framework preset: Next.js.
2. Set the environment variables the landing spec lists (the app URL for the call to action). No secrets are needed.
3. Add the public domain in Vercel and create the DNS record it asks for.
4. Every push to `main` deploys; pull requests get preview URLs.
5. After a deploy check the page loads, the call to action reaches the app sign-up, and Lighthouse passes the budgets.
