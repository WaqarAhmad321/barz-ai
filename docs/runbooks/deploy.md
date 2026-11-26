# Deploy

How to deploy, verify and roll back BARZ AI on one Linux server, per [ADR 0011](../decisions/0011-single-server-deploy-with-docker-compose.md). The landing site deploys to Vercel.

Steps marked **[OWNER]** need an account or a decision only the owner has: the server provider, the DNS registrar, the off-site bucket, the mail provider, the Anthropic key, the uptime service, Vercel.

## What runs

`deploy/docker-compose.prod.yml` starts: Caddy (HTTPS, the built client, reverse proxy to the API), the server, the audio service, MongoDB as a single-node replica set, and the `backup` service. Images are tagged by `IMAGE_TAG`. Only Caddy publishes ports (80 and 443). MongoDB and the audio service are on the private compose network only. The server and the audio service share one storage volume.

The app has one public origin, `https://app.<domain>`: Caddy serves the client there and proxies `/api/v1/*` on the same host to the server, so cookies, CORS and the CSP need no second host. There is no `api.<domain>`. The landing site lives on `<domain>` and `www` at Vercel.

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

Create an `A` (and `AAAA` if the server has IPv6) record for `app.<domain>` pointing at the server: the client and `/api/v1` both live there. `<domain>` and `www` point at Vercel (section 14).

Wait until `dig +short app.<domain>` returns the server address before the first start, so Caddy can obtain certificates.

## 3. Secrets on the server

As the `deploy` user:

```bash
mkdir -p ~/barz && cd ~/barz
```

1. Copy `deploy/docker-compose.prod.yml`, the `Caddyfile` and the backup scripts to `~/barz` (from the repo checkout, or `scp`).
2. Create `~/barz/.env` from `.env.example` with production values (every variable is in core §6.1). Set `NODE_ENV=production`, `APP_ORIGIN=https://app.<domain>`, `APP_VERSION` and `IMAGE_TAG` to the commit SHA, `MONGODB_URI` with the MongoDB user's password, `AUDIO_SERVICE_TOKEN` (`openssl rand -hex 32`; the audio service reads the same value), `MAIL_TRANSPORT=smtp` with the SMTP settings **[OWNER]**, `ANTHROPIC_API_KEY` **[OWNER]**, `AI_PROVIDER=anthropic` (the server refuses `stub` in production), `AUDIO_FAULT_INJECTION` unset or `false` (refused in production), the AI budgets `AI_DAILY_BUDGET_USD` and `AI_MONTHLY_BUDGET_USD`, and `TRUST_PROXY_HOPS=1` (Caddy).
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

On first start MongoDB initialises the replica set. Run the migrations (section 6) before starting the server the first time; Caddy obtains certificates on the first request to `app.<domain>`.

## 6. Migrations

Migrations live in `server/migrations/` and run as a one-off command before the new server starts; the server refuses to start while a migration is pending (core FR-CORE-07). migrate-mongo's run lock is off, so run migrations from this one place, one run at a time, never from several shells or replicas:

```bash
docker compose -f docker-compose.prod.yml run --rm server node dist/migrate.js up
```

A failed migration exits non-zero with a clear log line and leaves the old data as it was.

- Before a deploy that includes a migration, take a backup first (see Backups).
- A migration is written to be safe to run again. A migration that cannot be undone is called out in its commit message and the rollback below needs the restore drill instead of an image rollback.

## 7. Verify after every deploy

1. Health and readiness through Caddy:
   ```bash
   curl -fsS https://app.<domain>/api/v1/health
   curl -fsS https://app.<domain>/api/v1/health/ready
   ```
   Both answer 200, and ready reports `"status": "ready"`. Ready answers 503 `not_ready` when MongoDB, storage or migrations fail; it answers 200 `degraded` when only the audio service is down or mail or AI is unconfigured, which also needs fixing before artists arrive.
2. Provider and version: `/health` answers `{ "status": "ok", "version": …, "ai_provider": … }`; check the version equals the new tag and the provider is `anthropic`.
3. Headers: `curl -sI https://app.<domain>` shows HSTS, `Referrer-Policy: no-referrer`, `Permissions-Policy: microphone=(self)` and the CSP from core §8 (`script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `frame-ancestors 'none'`), and no `X-Powered-By`.
4. Access log: open `https://app.<domain>/sign-up?bars=test` and check Caddy's log line shows `/sign-up` without the query string.
5. Internal ports closed: from another machine, `nc -zv <server-ip> 27017` and the audio service port both fail.
6. Smoke journey in a browser: sign up with a real address, open the real verification email, create a song, send one co-writer message, upload a small take and play it back, then delete the account.
7. Logs are clean: `docker compose -f docker-compose.prod.yml logs --since=10m | grep -i error` shows nothing unexpected.
8. The items under "Deploy" in `.claude/skills/_QA_CHECKLIST.md` pass.

## 8. Update

```bash
cd ~/barz
sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=<new-sha>/; s/^APP_VERSION=.*/APP_VERSION=<new-sha>/' .env
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml run --rm server node dist/migrate.js up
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

The `backup` service in the compose file runs nightly and does two things, then copies both off the server with rclone.

1. MongoDB: `mongodump --archive --gzip` of the whole database to a dated file.
2. Storage: an archive (or `rclone sync`) of the shared storage volume.

Setup:

1. Create a bucket in an object store the owner provides **[OWNER]** (S3-compatible, Backblaze B2 or similar) and an access key limited to that bucket.
2. Configure an rclone remote on the server and put its settings in `~/barz/.env.backup`. Test: `docker compose -f docker-compose.prod.yml run --rm backup rclone lsd remote:`.
3. Set a lifecycle rule on the bucket that deletes copies older than 30 days **[OWNER]**, so a deleted artist's data is gone from every backup within 30 days (NFR-PRIV-02).
4. Encrypt backups before upload (rclone `crypt` remote) because they hold artists' private work. Keep the crypt password outside the server **[OWNER]**.
5. Alert when a backup fails: the job exits non-zero, writes a log line, and pings the uptime service's heartbeat URL on success so a missing ping alerts **[OWNER]**.

## 11. Restore drill

Run the drill after setup and every quarter. It restores into a scratch environment and never touches production.

1. On a spare machine or a separate compose project, download the latest dump and storage archive with rclone and decrypt them.
2. Start only MongoDB from the prod compose file under another project name (`-p barz-drill`), then:
   ```bash
   docker compose -p barz-drill -f docker-compose.prod.yml run --rm backup \
     mongorestore --uri "$MONGODB_URI" --archive=/backup/mongo.archive.gz --gzip --drop
   ```
3. Unpack the storage archive into the drill's storage volume.
4. Start the stack, run section 7 against it, and open a known song with its take and play it.
5. Record the time it took. That is your recovery time.
6. Tear down the drill: `docker compose -p barz-drill down -v`.

To restore production after a real loss: stop the stack, restore the database and storage the same way into the production volumes, start, verify, and tell affected artists if data after the last backup is lost.

## 12. Monitoring and logs

- Uptime: add a monitor on `https://app.<domain>/api/v1/health/ready` with alerts to the owner's email or phone **[OWNER]**. Use a heartbeat monitor for the backup job.
- Logs are structured JSON on stdout: `docker compose -f docker-compose.prod.yml logs -f server`. Docker's log driver is set to rotate (`max-size`, `max-file`) in the compose file so logs do not fill the disk.
- Disk and queues: the daily `ops_summary` log line (core §6.2) reports free disk, stored bytes, active jobs by type and the oldest queued wait; alert when the volume is over 80 percent full or a queued job waits over 10 minutes.
- Look for 5xx rates, repeated `ai_budget_exceeded`, jobs stuck in `running` past their lease, and certificate renewal failures from Caddy.

## 13. Rotate secrets

Rotate on a schedule and at once after any suspected leak. Edit `~/barz/.env`, then `docker compose -f docker-compose.prod.yml up -d` to recreate the changed services.

| Secret | Effect of rotating |
|---|---|
| `AUDIO_SERVICE_TOKEN` | Change it once in `.env` (the server and the audio service read the same value) and recreate both; audio jobs retry after the restart |
| MongoDB password (in `MONGODB_URI`) | Change the user's password in MongoDB first, then `.env`, then recreate the server and backup |
| `ANTHROPIC_API_KEY` | Revoke the old key in the Anthropic console **[OWNER]** after the new one works |
| SMTP password | Update at the mail provider **[OWNER]** first |
| Registry token | Create a new token **[OWNER]**, `docker login` again |

Sessions and email tokens are random values stored only as hashes, so there is no session or token secret to rotate. To sign every artist out after a suspected leak, delete the `sessions` collection's documents; to void pending email links, delete `auth_tokens`.
| Backup bucket key and crypt password | Create new keys **[OWNER]**; run a backup and a drill afterwards |

## 14. Landing site on Vercel [OWNER]

1. In Vercel, import the repository and set the root directory to `landing/`. Framework preset: Next.js.
2. Set `NEXT_PUBLIC_APP_URL=https://app.<domain>` (the build fails without it; every call to action opens `<app>/sign-up`). No secrets are needed.
3. Add the public domain in Vercel and create the DNS record it asks for.
4. Every push to `main` deploys; pull requests get preview URLs.
5. After a deploy check the page loads, the call to action reaches the app sign-up, and Lighthouse passes the budgets.
