# Local development

How to run BARZ AI on your machine and run every test layer. Variable names and defaults are defined in [core spec](../specs/core.md); `.env.example` lists all of them.

## First-time setup

Needs Docker with Compose, and [mise](https://mise.jdx.dev).

```bash
git clone <repo-url> barz-ai && cd barz-ai
mise install          # Node 24 and Python 3.12 from .mise.toml (also pnpm and uv if listed)
pnpm install          # every JavaScript workspace: client, server, shared, landing, e2e
cd audio && uv sync   # Python environment for the audio service; then cd ..
cp .env.example .env  # then edit .env
pnpm exec playwright install chromium   # once, for browser journeys
```

If `pnpm` or `uv` is not on your path after `mise install`, run `mise use` for them or install them through your package manager.

## The `.env` file

- `.env` is never committed and never printed. Every variable is described in `docs/specs/core.md` and listed in `.env.example`.
- The server refuses to start when a required variable is missing or weak, and names the variable.
- Secrets to set yourself: the session and token secrets (generate with `openssl rand -hex 32`), the audio service shared token, and `ANTHROPIC_API_KEY` only when you want live AI.
- For development without a paid key, set the AI provider to `stub` (see the core spec for the variable name). The server accepts `stub` only outside production.
- Mail uses the file driver in development: messages are written to `.data/mail/` instead of being sent.

## Start the services

```bash
docker compose up -d      # MongoDB (single-node replica set) and the audio service
docker compose ps         # both should be healthy
```

MongoDB runs as a one-member replica set because transactions need one. The compose file initialises it on first start. Data lives in a named volume; to start clean, `docker compose down -v` (this deletes the development database and stored audio).

## Run everything

```bash
pnpm dev                  # server and client (and landing) in watch mode
```

- Client, server and landing addresses and ports come from `.env` and the workspace configs; the terminal prints them.
- Check the server: `curl -s localhost:<server-port>/api/v1/health/ready` answers 200 when MongoDB and the audio service are reachable.

## Seed data

```bash
pnpm --filter @barz/server seed      # a verified demo artist, a song with lyrics, a beat and a take
```

The seed uses the real services, not direct inserts. It prints the demo email; the password comes from the seed script's output. Run it only against a local database: it refuses to run when `NODE_ENV=production`.

## Read dev emails

Verification and reset emails are files in `.data/mail/`, newest last.

```bash
ls -t .data/mail | head -1
cat ".data/mail/$(ls -t .data/mail | head -1)"
```

Open the link in the file in your browser. `.data/` is ignored by git.

## Run each test layer

| Layer | Command |
|---|---|
| Everything JavaScript: lint, types, unit and API journeys | `pnpm check` |
| One workspace | `pnpm --filter @barz/server test` (also `@barz/shared`, `@barz/client`) |
| One journey file | `pnpm --filter @barz/server test journeys/songs` |
| Audio service | `cd audio && uv run ruff check . && uv run pytest -q` |
| Browser journeys | `pnpm e2e` (needs the compose services and the stack from `pnpm dev`, or let Playwright start them) |
| One browser journey | `pnpm e2e -g "E2E-01"` |
| Live AI evaluation | `pnpm ai:eval` (costs money; needs `ANTHROPIC_API_KEY`; see [ai-eval](../verification/ai-eval.md)) |
| Regenerate generated docs | `pnpm gen:docs` |

API journeys need no Docker: they start their own MongoDB replica set in memory. The first run downloads a MongoDB binary and caches it.

Browser journeys run with the AI provider on `stub` and the mail driver on files. See [strategy](../verification/strategy.md).

## Common problems

| Problem | Cause and fix |
|---|---|
| Server exits at start naming a variable | `.env` is missing or has a weak value. Compare with `.env.example`. |
| `Transaction numbers are only allowed on a replica set member` | MongoDB is running standalone. Use the compose service, or check the replica set init in `docker compose logs mongo`. |
| `/health/ready` answers 503 | MongoDB or the audio service is down or unhealthy. `docker compose ps` and `docker compose logs <service>`. |
| API journeys hang on the first run | The MongoDB binary is downloading. Wait, or check the network; it is cached afterwards. |
| Port already in use | Another process holds it. Change the port in `.env`, or stop the other process. |
| Login works but the cookie is not kept | The client and the server use different hosts. Use one host name for both (for example both on `localhost`) and keep CORS and the allowed origin in `.env` aligned. |
| Uploads fail with 413 | The file is over the cap. The cap is in `.env`. |
| Recording is silent in the browser | Allow the microphone for the site, and use headphones to avoid echo. |
| Audio jobs stay queued | The audio service is not running or the shared token differs between server and service. Check both `.env` values. |
| Playwright cannot find a browser | `pnpm exec playwright install chromium`. |
| `uv` or `pytest` cannot find `librosa` or `pedalboard` | Run `uv sync` inside `audio/`. |
| Stale data after a schema change | `docker compose down -v` and start again; migrations run on server start. |
| Windows-style line endings or permission errors on `.data/` | Run from a Linux or macOS filesystem, not a mounted Windows drive. |
