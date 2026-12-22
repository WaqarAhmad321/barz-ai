# Deploy

How to deploy, verify and roll back BARZ AI on one Linux server, per [ADR 0011](../decisions/0011-single-server-deploy-with-docker-compose.md). The landing site deploys to Vercel.

The WhatsApp bot (WAHA and n8n) is an optional layer: see [whatsapp.md](whatsapp.md).

Steps marked **[OWNER]** need an account or a decision only the owner has: the server provider, the DNS registrar, the off-site bucket, the mail provider, the Anthropic key, the uptime service, Vercel.

## What runs

`deploy/docker-compose.prod.yml` starts: Caddy (the `web` image: HTTPS, the built client and `deploy/Caddyfile`, reverse proxy to the API), a one-off `migrate` run, the server, the audio service, MongoDB as a single-node replica set with access control, and the `backup` service. CI pushes four images per commit on `main` to `<IMAGE_REPOSITORY>/{server,audio,web,backup}:<sha>`; the compose file runs the ones named by `IMAGE_TAG`. Only Caddy publishes ports (80 and 443, plus 443/udp for HTTP/3). MongoDB and the audio service are on the private compose network only. The server and the audio service share one storage volume.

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

1. Copy `deploy/docker-compose.prod.yml` and `deploy/mongo-init.js` to `~/barz` (from the repo checkout, or `scp`). The Caddyfile and the backup scripts ship inside the `web` and `backup` images.
2. Create `~/barz/.env` from `.env.example` with production values (every variable is in core §6.1, the deploy ones under `# deploy`). Set `APP_ORIGIN=https://app.<domain>`, `IMAGE_REPOSITORY` (`ghcr.io/<owner>/barz-ai`) and `IMAGE_TAG` (the commit SHA), `MONGO_APP_PASSWORD` (`openssl rand -hex 32`), `AUDIO_SERVICE_TOKEN` (`openssl rand -hex 32`; the audio service reads the same value), `MAIL_FROM` and `MAIL_TRANSPORT=smtp` with the SMTP settings **[OWNER]**, `ANTHROPIC_API_KEY` **[OWNER]**, `AI_PROVIDER=anthropic` (the server refuses `stub` in production), `AUDIO_FAULT_INJECTION` unset or `false` (refused in production), and the AI budgets `AI_DAILY_BUDGET_USD` and `AI_MONTHLY_BUDGET_USD`. The compose file sets `NODE_ENV=production`, `APP_VERSION` (from `IMAGE_TAG`), `TRUST_PROXY_HOPS=1` (Caddy), `MONGODB_URI`, `STORAGE_DIR` and `AUDIO_SERVICE_URL` itself.
3. Create the secrets only one service reads, so a leak from the server or the backup container never exposes the root password (`.env.example` lists each under its heading, `openssl rand -hex 32` for every password):
   - `~/barz/.env.mongo` (`# mongo`): `MONGO_INITDB_ROOT_PASSWORD`, `MONGO_BACKUP_PASSWORD` and `MONGO_RESTORE_PASSWORD`. Only MongoDB reads it.
   - `~/barz/.env.backup` (`# backup`): the bucket and rclone settings (see Backups) and the same `MONGO_BACKUP_PASSWORD`. The backup and restore services read it.
   - `~/barz/.env.restore` (`# restore`): the same `MONGO_RESTORE_PASSWORD`. Only the restore service reads it.
4. `chmod 600 ~/barz/.env*`. Never commit them, never paste them in chat, never print them. The root password stays out of `.env`: the server and `migrate` read all of `.env`.

## 4. Registry access

Images are built and pushed by CI, tagged with the commit SHA. On the server, log in to the registry with a read-only token **[OWNER]**:

```bash
echo "$REGISTRY_TOKEN" | docker login ghcr.io -u <user> --password-stdin
```

Set the image tag in `.env` as `IMAGE_TAG=<sha>` (the compose file reads it for the server, audio, web and backup images).

## 5. First deploy

```bash
cd ~/barz
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail=100 server
```

On first start MongoDB creates its key file, the root user, the server's `barz` user, and the `backup` (role `backup`) and `restore` (role `restore`) users (`mongo-init.js`), and its healthcheck initiates the replica set. The healthcheck reads the root password inside mongosh from its environment, so it never appears in the process list. The `migrate` service then applies every migration and exits; the server starts only after it succeeds (section 6). Caddy obtains certificates on the first request to `app.<domain>`.

## 6. Migrations

Migrations live in `server/migrations/` and run in the one-off `migrate` service (`node dist/migrate.js up` in the server image) before the new server starts: every `up -d` runs it first, and the server waits for it to exit successfully. The server also refuses to start while a migration is pending (core FR-CORE-07). migrate-mongo's run lock is off, so migrations run from this one place, one run at a time, never from several shells or replicas. To run them by hand:

```bash
docker compose -f docker-compose.prod.yml run --rm migrate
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
sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=<new-sha>/' .env
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

`up -d` runs the migrations first, then replaces the server; the old server gets 30 seconds to finish requests and hand back running jobs.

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

The `backup` service runs `backup.sh --nightly` (from `deploy/`, inside the `backup` image) every day at `BACKUP_TIME_UTC` (default 21:30 UTC, 02:30 in Karachi). Each run sends two things to the encrypted remote `BACKUP_REMOTE`:

1. MongoDB: a `mongodump --gzip` archive of the `barz` database, made as the `backup`-role user (never root), as `mongo/mongo-<stamp>.archive.gz`.
2. Storage: an `rclone sync` of the shared storage volume (without `tmp/`) to `storage/current/`. Stored files never change, so a run uploads only new files; files deleted since the last run move to `storage/deleted/<stamp>/`.

Setup:

1. Create a bucket in an object store the owner provides **[OWNER]** (S3-compatible, Backblaze B2 or similar) and an access key limited to that bucket.
2. In `~/barz/.env.backup`, define two rclone remotes with `RCLONE_CONFIG_*` variables (`.env.example` lists them under `# backup`): the bucket (`offsite`) and a `crypt` remote over it (`barz_crypt`, with `..._REMOTE=offsite:<bucket>/barz` and `..._DIRECTORY_NAME_ENCRYPTION=false`), and set `BACKUP_REMOTE=barz_crypt:`. Backups hold artists' private work, so the crypt remote encrypts file contents and names before upload; `backup.sh` and `restore.sh` refuse to run when `BACKUP_REMOTE` is not a `crypt` remote. Make its `..._PASSWORD` and `..._PASSWORD2` with `docker compose -f docker-compose.prod.yml run --rm backup rclone obscure '<secret>'`, and keep both secrets outside the server too **[OWNER]**: without them no backup can be read.
3. Test the remote, then run one backup by hand:
   ```bash
   docker compose -f docker-compose.prod.yml run --rm backup rclone lsd offsite:
   docker compose -f docker-compose.prod.yml run --rm backup backup.sh
   ```
4. Set lifecycle rules on the bucket that delete objects older than 30 days under `barz/mongo/` and `barz/storage/deleted/` only **[OWNER]**, never under `barz/storage/current/`. A deleted artist's records leave the next dump and their files leave `storage/current` at the next run, so they are gone from every backup within 30 days (NFR-PRIV-02).
5. Alert when a backup fails: a failed run logs `backup step failed: <command>` and skips the ping to `BACKUP_HEARTBEAT_URL`, so the uptime service's heartbeat monitor alerts **[OWNER]**.

## 11. Restore drill

Run the drill after setup and every quarter. It restores into a scratch environment and never touches production.

1. On a spare machine, copy `~/barz` (the compose file, `mongo-init.js`, `.env` with a drill `APP_ORIGIN`, `.env.mongo`, `.env.backup` and `.env.restore`).
2. Start only MongoDB under another project name, then restore the latest dump and the storage copy into the drill's volumes (`restore.sh` downloads and decrypts both, and refuses to run without `--confirm-overwrite`):
   ```bash
   docker compose -p barz-drill -f docker-compose.prod.yml up -d --wait mongo
   docker compose -p barz-drill -f docker-compose.prod.yml --profile restore run --rm restore \
     latest --confirm-overwrite
   ```
   Name an archive instead of `latest` (`mongo-<stamp>.archive.gz`, listed by `rclone lsf barz_crypt:mongo/`) to restore an older night. The restore runs as the `restore`-role user, and the storage volume comes back as it was at that archive's run: `storage/current` plus every file moved to `storage/deleted/<run>/` by that run or a later one (files added after it are orphans the storage clean-up removes).
3. Start the stack (`docker compose -p barz-drill -f docker-compose.prod.yml up -d`), run section 7 against it, and open a known song with its take and play it.
4. Record the time it took. That is your recovery time.
5. Tear down the drill: `docker compose -p barz-drill -f docker-compose.prod.yml down -v`.

To restore production after a real loss: stop the server and the audio service (`docker compose -f docker-compose.prod.yml stop server audio`), run the same `restore` command against the production project, start, verify, and tell affected artists if data after the last backup is lost.

## 12. Monitoring and logs

- Uptime: add a monitor on `https://app.<domain>/api/v1/health/ready` with alerts to the owner's email or phone **[OWNER]**. Use a heartbeat monitor for the backup job.
- Logs are structured JSON on stdout: `docker compose -f docker-compose.prod.yml logs -f server`. Docker's log driver is set to rotate (`max-size`, `max-file`) in the compose file so logs do not fill the disk.
- Disk and queues: the daily `ops_summary` log line (core §6.2) reports free disk, stored bytes, active jobs by type and the oldest queued wait; alert when the volume is over 80 percent full or a queued job waits over 10 minutes.
- Look for 5xx rates, repeated `ai_budget_exceeded`, jobs stuck in `running` past their lease, and certificate renewal failures from Caddy.

## 13. Rotate secrets

Rotate on a schedule and at once after any suspected leak. Edit the env file that holds the secret, then `docker compose -f docker-compose.prod.yml up -d` to recreate the changed services.

| Secret | Effect of rotating |
|---|---|
| `AUDIO_SERVICE_TOKEN` | Change it once in `.env` (the server and the audio service read the same value) and recreate both; audio jobs retry after the restart |
| `MONGO_APP_PASSWORD` | In `docker compose -f docker-compose.prod.yml exec mongo mongosh -u root -p`, run `db.getSiblingDB("barz").changeUserPassword("barz", "<new>")`, then update `.env` and recreate `migrate` and `server` |
| `MONGO_INITDB_ROOT_PASSWORD` | The same way with `db.getSiblingDB("admin").changeUserPassword("root", "<new>")`, then update `.env.mongo` and recreate `mongo` (the variable only seeds a new volume; changing it alone does nothing) |
| `MONGO_BACKUP_PASSWORD`, `MONGO_RESTORE_PASSWORD` | The same way for the `backup` or `restore` user in the `admin` database, then update `.env.mongo` and `.env.backup` or `.env.restore`. A volume made before these users existed gets them once with `db.getSiblingDB("admin").createUser({ user: "backup", pwd: "<new>", roles: [{ role: "backup", db: "admin" }] })`, and `restore` the same way with the `restore` role |
| Backup bucket key and crypt password | Create new keys **[OWNER]**; run a backup and a drill afterwards |
| `ANTHROPIC_API_KEY` | Revoke the old key in the Anthropic console **[OWNER]** after the new one works |
| SMTP password | Update at the mail provider **[OWNER]** first |
| Registry token | Create a new token **[OWNER]**, `docker login` again |

Sessions and email tokens are random values stored only as hashes, so there is no session or token secret to rotate. To sign every artist out after a suspected leak, delete the `sessions` collection's documents; to void pending email links, delete `auth_tokens`.

## 14. Landing site on Vercel [OWNER]

1. In Vercel, import the repository and set the root directory to `landing/`. Framework preset: Next.js.
2. Set `NEXT_PUBLIC_APP_URL=https://app.<domain>` (the build fails without it; every call to action opens `<app>/sign-up`). No secrets are needed.
3. Add the public domain in Vercel and create the DNS record it asks for.
4. Every push to `main` deploys; pull requests get preview URLs.
5. After a deploy check the page loads, the call to action reaches the app sign-up, and Lighthouse passes the budgets.

## 15. Demo deploy (Atlas, sslip.io, no email)

A smaller variant for a demo on a 1 GB server, with no domain and no mail provider. The database is MongoDB Atlas, so the server runs only Caddy, `migrate`, the server and the audio service. `deploy/docker-compose.atlas.yml` layers over the production file: it moves `mongo`, `backup` and `restore` into a `local-mongo` profile that is never enabled, takes `MONGODB_URI` from `.env` (the Atlas URI with `/barz` as its database), and runs one job, one mix render and one audio worker with one thread at a time. Caddy serves `APP_ORIGIN=https://85-211-253-5.sslip.io` (sslip.io resolves the name to the server's IP), so it still gets a real certificate.

1. Server: Docker Engine and the compose plugin from Docker's apt repository, the deploy user in the `docker` group, 6 GB of swap (`/swapfile` and `/swapfile2`, both in `/etc/fstab`), and inbound 80 and 443 open in ufw and the cloud firewall.
2. Copy `deploy/docker-compose.prod.yml`, `deploy/docker-compose.atlas.yml`, `deploy/setup-secrets.sh` and `deploy/verify-account.sh` to `~/barz`.
3. In Atlas **[OWNER]**: a database user with read and write on `barz`, and the server's IP in the network access list.
4. `ssh -t <user>@<server> 'bash ~/barz/setup-secrets.sh'` **[OWNER]** asks for the Anthropic key and the Atlas URI without echoing them, adds `/barz` when the URI has no database, generates `AUDIO_SERVICE_TOKEN`, and writes `~/barz/.env` (mode 600) with every variable the server needs. It refuses to replace an existing `.env` unless given `--force`. Mail stays unset: there is no SMTP, `MAIL_TRANSPORT` is unset (production refuses `file`), and readiness reports `degraded` with `mail: unconfigured`.
5. `docker login ghcr.io` on the server **[OWNER]**, as in section 4.
6. Start it:

   ```bash
   cd ~/barz
   docker compose -f docker-compose.prod.yml -f docker-compose.atlas.yml pull
   docker compose -f docker-compose.prod.yml -f docker-compose.atlas.yml up -d
   curl -s https://85-211-253-5.sslip.io/api/v1/health/ready
   ```

   `database`, `migrations`, `storage` and `audio_service` must be `ok`.
7. With no email, a new account can't verify itself. After the artist signs up, mark the address verified: `bash ~/barz/verify-account.sh artist@example.com` (it runs inside the server container, with the server's own driver and URI).
8. The landing site is the Vercel project `barz-ai` (root directory `landing/`, Node 24, install command `pnpm install --frozen-lockfile --filter "@barz/landing..."`), with `NEXT_PUBLIC_APP_URL=https://85-211-253-5.sslip.io` for production.

Nothing is backed up in this variant beyond what Atlas keeps; recordings live only in the server's `storage` volume.

## 16. Dokploy server (shared box, Traefik in front)

BARZ runs as its own compose project on a server that Dokploy manages for other apps. Dokploy's Traefik owns ports 80 and 443 and ends TLS, so `deploy/docker-compose.dokploy.yml` takes Caddy off the public ports, joins it to `dokploy-network` as `barz-web`, turns stems on and caps every service's memory. Email, the WhatsApp bot and nightly backups are off until you switch each on (below). Nothing of the other apps is touched: BARZ adds one Traefik file (`barz.yml`) and its own containers, volumes and default network.

First time, from a checkout on your machine (`HOST=root@<server>`):

1. Copy the tracked source only (never `.env` or local data): `ssh "$HOST" 'rm -rf /opt/barz/src && mkdir -p /opt/barz/src'`, `git ls-files -z | rsync -az --from0 --files-from=- ./ "$HOST:/opt/barz/src/"`, then `ssh "$HOST" 'cp -r /opt/barz/src/deploy/. /opt/barz/src/n8n /opt/barz/'`.
2. Build the images on the server, tagged with the commit (`TAG=$(git rev-parse --short HEAD)`):
   `ssh "$HOST" "cd /opt/barz/src && docker build -f server/Dockerfile -t barz-local/server:$TAG . && docker build -t barz-local/audio:$TAG audio && docker build -f deploy/web.Dockerfile -t barz-local/web:$TAG . && docker build -f deploy/backup.Dockerfile -t barz-local/backup:$TAG ."`. Build all four every time: once backups are on, `up -d` fails if the `backup` image is missing for the new tag.
3. Secrets: generated on the server and never printed: `ssh "$HOST" 'IMAGE_TAG=<TAG> /opt/barz/setup-dokploy.sh secrets'`. Then the Anthropic key, piped from a file so it never sits in a command: `ssh "$HOST" /opt/barz/setup-dokploy.sh key < file-holding-the-key`, and restart the server (`docker compose ... up -d server`). Until then the co-writer reports itself unavailable.
4. Route: `ssh "$HOST" /opt/barz/setup-dokploy.sh route` (Traefik reloads its dynamic files by itself).
5. Start: `ssh "$HOST" 'cd /opt/barz && docker compose -f docker-compose.prod.yml -f docker-compose.dokploy.yml up -d'`, then check `https://barz.<ip>.sslip.io/api/v1/health/ready`.
6. Accounts: until email is on, verify an account after sign-up with `ssh "$HOST" "cd /opt/barz && BARZ_OVERLAY=docker-compose.dokploy.yml ./verify-account.sh <email>"`.

Update: rsync again, build with the new tag, set `IMAGE_TAG` in `/opt/barz/.env`, rerun step 5 (with `-f docker-compose.whatsapp.yml` added once the bot is on). Roll back by setting the previous tag. Memory: the caps add up to about 7.3 GB, plus 0.5 GB with backups on and 1.8 GB with the WhatsApp bot on. The audio service runs two workers of about 1 GB each and a stem split adds about 2.5 GB (Demucs), so only it comes near its 5 GB cap. Each audio worker runs the analysis pipelines once on synthetic audio at startup, so the service takes a minute or two to report healthy after a deploy, and the first real beat or take is as fast as the rest.

### GPU stem splitting on Modal (optional)

Without this, stems are split on the server's CPU (about 4 minutes for a 3-minute song). With it, the model runs on a Modal T4 and the CPU is the fallback (ADR 0016). Songs are then sent to Modal while they are split.

Once, on [modal.com](https://modal.com):

1. Sign up on the Starter plan (no monthly fee). Without a payment method the workspace gets $1 of credit a month and can use the T4; a payment method in Settings → Usage & Billing raises it to $30.
2. If you add a payment method, set the workspace budget on the same page to $30. It caps usage before credits, so usage stops at the free credit.

Deploy, from `audio/` on your machine (`HOST=root@<server>`):

```bash
uv sync
uv run modal token new                       # signs in through the browser, writes ~/.modal.toml
uv run modal deploy -m modal_app.stems       # prints the URL, https://<workspace>--barz-stems.<region>.modal.run
(umask 077; uv run modal workspace proxy-tokens create --name barz-stems --json > ~/.barz-modal-proxy.json)
uv run modal workspace proxy-tokens allow <the Modal-Key, wk-...> main   # a new token reaches no environment
```

The proxy token's secret is shown only this once. It can only call this workspace's web endpoints; the account token in `~/.modal.toml` never goes to the server.

Check the splitter by itself (`URL=https://<workspace>--barz-stems.modal.run`). The first line must print 401. The second starts a container, so it can take a minute, and must name the T4:

```bash
curl -s -o /dev/null -w '%{http_code}\n' "$URL/health"
python3 -c 'import json,sys; t=json.load(sys.stdin); [print(f"{k}: {t[k]}") for k in ("Modal-Key","Modal-Secret")]' \
  < ~/.barz-modal-proxy.json | curl -sS -L -H @- "$URL/health"
```

Turn it on: the server must already run a version with this feature (rsync, build and `IMAGE_TAG` as in "Update" above, compose files included). The token goes over stdin, so it never sits in a command:

```bash
python3 -c 'import json,sys; t=json.load(sys.stdin); print("STEMS_REMOTE_URL="+sys.argv[1]); print("STEMS_REMOTE_TOKEN_ID="+t["Modal-Key"]); print("STEMS_REMOTE_TOKEN_SECRET="+t["Modal-Secret"])' "$URL" \
  < ~/.barz-modal-proxy.json | ssh "$HOST" "sed -i '/^STEMS_REMOTE_/d' /opt/barz/.env && cat >> /opt/barz/.env"
ssh "$HOST" 'cd /opt/barz && docker compose -f docker-compose.prod.yml -f docker-compose.dokploy.yml up -d audio'
rm ~/.barz-modal-proxy.json
```

Verify: split a song in the app, then read the audio log. `"separated_on": "gpu"` is a GPU split. `stems_remote_failed` gives the reason of a fallback: `unauthorized` (wrong proxy token), `http_error` (its `status` and `detail` say more; a used-up budget is expected here), `timeout`, `unreachable` or `invalid_response` (redeploy the Modal app from the same commit as the server).

```bash
ssh "$HOST" 'cd /opt/barz && docker compose -f docker-compose.prod.yml -f docker-compose.dokploy.yml logs audio --since 15m | grep -E "separated_on|stems_remote_failed"'
```

Turn it off: the first command puts every split back on the CPU, the second removes the splitter from Modal.

```bash
ssh "$HOST" "sed -i '/^STEMS_REMOTE_/d' /opt/barz/.env && cd /opt/barz && docker compose -f docker-compose.prod.yml -f docker-compose.dokploy.yml up -d audio"
uv run modal app stop barz-stems
```

Run `uv run modal deploy -m modal_app.stems` again whenever `audio/app/stems/` or the Demucs or torch version changes.

### Email, WhatsApp and backups

The three parts below are switched on separately, on the server, in `/opt/barz`. Each command is safe to rerun and never prints a secret. In them, `barz` stands for the usual pair of files:

```bash
cd /opt/barz
barz() { docker compose -f docker-compose.prod.yml -f docker-compose.dokploy.yml "$@"; }
```

### Turn email on

Two providers work. **Gmail** needs no domain: a Google app password **[OWNER]** (the account needs 2-Step Verification), about 500 emails a day, and artists see that Gmail address as the sender. **Resend** needs a domain verified there **[OWNER]** (an `sslip.io` name can't be verified) and an API key with sending access; the from-address must be on that domain.

1. Check the server can reach the provider: `timeout 5 bash -c '</dev/tcp/smtp.gmail.com/465' && echo open` (or `smtp.resend.com`). If the host blocks 465, Resend also answers TLS on 2465: set `SMTP_PORT=2465` in `.env` after step 2.
2. `./setup-dokploy.sh mail 'BARZ AI <you@gmail.com>' gmail < file-holding-the-app-password`, or `./setup-dokploy.sh mail 'BARZ AI <no-reply@your-domain>' resend < file-holding-the-key`. Then delete that file.
3. `barz up -d server`, then `barz logs --since=2m server | grep SMTP` must say `SMTP connection verified`. Readiness shows `mail: ok` as soon as the settings exist, so only this line proves the key works.
4. Sign up with a real address and open the link in the email.

### Turn the WhatsApp bot on

See [whatsapp.md](whatsapp.md), "Dokploy server".

### Turn backups on

**These backups sit on the same server as the live data. They cover a bad deploy, a bad migration or a deletion by mistake. They do not survive losing the server or its disk.** Move them off-site (below) before the data matters.

Every night at 21:30 UTC the backup service writes an encrypted copy to `/opt/barz/backups`: a database dump and the audio storage (section 10 describes both). Dumps and replaced files older than 7 days are deleted after each good run. A run writes nothing once less than 20 GB of the disk is free: it logs an error and fails, and the older backups stay. Change either limit with `BACKUP_RETENTION_DAYS` and `BACKUP_MIN_FREE_GB` in `.env.backup`. The folder takes about the size of the audio storage, plus seven dumps and a week of deleted files.

1. `./setup-dokploy.sh backups` creates the folder, `.env.backup` (with new encryption keys) and `.env.restore`, and sets `COMPOSE_PROFILES=backup` in `.env`, so every later `up -d` includes the backup service. The `backup` image of the current tag must exist.
2. Copy `.env.backup` to a safe place off the server **[OWNER]**. Without its keys no backup can be read.
3. `barz up -d backup`, then take the first one now: `barz exec backup backup.sh`. The last line says `backup <stamp> complete`.
4. List what exists: `barz exec backup rclone lsf barz_crypt:mongo/`.

A failed night only shows in `barz logs backup`, unless `BACKUP_HEARTBEAT_URL` is set to an uptime service's heartbeat link.

Restore drill, next to the live app and without touching it. It starts a second, empty MongoDB from the same files under another project name:

```bash
barz -p barz-drill up -d --wait mongo
barz -p barz-drill run --rm restore latest --confirm-overwrite
barz -p barz-drill down -v     # -p barz-drill matters: without it this deletes the live data
```

Restore for real (this replaces the live database and audio with the backup):

```bash
barz stop server audio
barz run --rm restore latest --confirm-overwrite     # or mongo-<stamp>.archive.gz
barz up -d
```

Move off-site later: create a bucket and key (section 10, step 1), then in `.env.backup` add the `RCLONE_CONFIG_OFFSITE_*` variables, set `RCLONE_CONFIG_BARZ_CRYPT_REMOTE=offsite:<bucket>/barz`, and remove `BACKUP_LOCAL_DIR` and `BACKUP_MIN_FREE_GB`. Keep the two crypt passwords and `BACKUP_RETENTION_DAYS` (it replaces the bucket's lifecycle rules). Run `barz up -d backup`, take a backup by hand and repeat the drill. The old folder can be copied over as it is, since it is already encrypted: `barz exec backup rclone copy /backups offsite:<bucket>/barz`.

To turn backups off, remove `COMPOSE_PROFILES` from `.env` and run `barz --profile backup rm -sf backup`.
