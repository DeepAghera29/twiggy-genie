# Deploying Twiggy Genie

This is the manual runbook for shipping Twiggy Genie to a public URL that judges can use for the
automated MCP tests (`POST /api/eval/token` + `/mcp`) and for the web review.

**Live deployment (verified 2026-12-26):** <https://twiggy-genie-9d8s.onrender.com/> — see the
Deployment section of [`README.md`](README.md) for the verification commands and results.

**What gets deployed:** one Node 22 container running the Express API, the authenticated
Streamable-HTTP MCP server at `/mcp`, the Genie chat SSE endpoint and the built React UI
(`web/dist`), with a SQLite database seeded on first boot from `data/restaurants.json` +
`data/dishes.json`.

**Competition constraints from `read.md` that the deployment must satisfy**

- Public GitHub repository (created after the brief unlocked).
- A public HTTPS origin where `POST /api/eval/token` returns `{ "token": "..." }` and that token
  works as `Authorization: Bearer <token>` on `/mcp`.
- `/mcp` reachable by a real MCP client (Claude Desktop, Cursor, MCP Inspector).
- Test-token instructions in `README.md` (already documented).
- One process, because SQLite and the in-memory MCP session map are single-instance stores.

---

## 0. Pre-deploy checks (local, optional but recommended)

```bash
node --version          # must be 22.13+ (built-in node:sqlite)
npm ci
npm run typecheck
npm test                # 147 tests
node scripts/smoke.mjs  # against a running server on :8080
npm run evals           # writes evals/report.md + results.json
npm run build
```

`npm run evals` rewrites `evals/report.md` and `evals/results.json` with fresh timestamps and
latencies. The committed copies are already valid; either skip re-running evals before pushing or
commit the refreshed files.

Nothing else needs to be installed on the host: `node:sqlite` has no native addons, fonts are
bundled locally, and the core app needs no external services or API keys. `GROQ_API_KEY` is only
needed for voice input.

---

## 1. Push the code to a public GitHub repository

The repository currently has no remote. Create an **empty public** repository on GitHub (no README,
no .gitignore, no license) named e.g. `twiggy-genie`, then from the project folder:

```bash
git status                      # should be clean
git remote add origin https://github.com/<your-username>/twiggy-genie.git
git push -u origin main
```

If you use the GitHub CLI instead:

```bash
gh repo create twiggy-genie --public --source=. --remote=origin --push
```

Checks before you push:

- `.env` and `data/*.db*` are git-ignored — verify with `git check-ignore .env data/twiggy.db`.
  Only `.env.example` is tracked. Never commit your real `GROQ_API_KEY` or `AUTH_SECRET`.
- On GitHub, open **Settings → General → Danger Zone** and confirm the repository is **Public**.
- `read.md` only requires the repo to be public and created after the brief unlocked; history
  does not need to be rewritten.

---

## 2. Deploy on Render (recommended host)

Render runs the `Dockerfile`, injects `PORT` automatically, terminates TLS for you and supports a
persistent disk at `/data` (the path baked into the image). Region **Singapore** is closest to
India. A Starter instance + 1 GB disk is roughly $7–8/month; the disk is what keeps users, carts,
orders and confirmation IDs alive across restarts and deploys.

### Option A — Blueprint (`render.yaml` is in the repo)

1. Render Dashboard → **New + → Blueprint**.
2. Connect GitHub and pick the `twiggy-genie` repository (branch `main`).
3. Render reads [`render.yaml`](render.yaml): Docker runtime, Starter plan, Singapore, health
   check `/api/health`, a 1 GB disk mounted at `/data`, generated `AUTH_SECRET` and a prompt for
   the optional `GROQ_API_KEY`.
4. Enter `GROQ_API_KEY` if you have one (or leave it blank), click **Apply**.

### Option B — Manual Web Service (equivalent, use this if the Blueprint UI differs)

1. Render Dashboard → **New + → Web Service** → connect the `twiggy-genie` repo.
2. Settings:
   - **Runtime / Language:** Docker
   - **Branch:** `main`
   - **Region:** Singapore
   - **Instance Type:** Starter (the Free type cannot attach a disk)
   - **Health Check Path:** `/api/health`
   - **Auto-Deploy:** Yes (deploys on every push to `main`)
3. **Environment variables** (Advanced):

   | Key | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `AUTH_SECRET` | a long random secret — generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
   | `ORDER_STAGE_MS` | `4000` (demo order simulation speed) |
   | `STREAM_DELAY_MS` | `8` (chat streaming pause in ms) |
   | `WEATHER_ENABLED` | `true` |
   | `GROQ_API_KEY` | optional — voice input (Groq `whisper-large-v3-turbo`) |
   | `GROQ_STT_MODEL` | `whisper-large-v3-turbo` (optional) |

   Do **not** set `PORT` yourself; Render injects it. `DB_PATH` already defaults to
   `/data/twiggy.db` in the image.
4. **Disk:** Add Disk → Name `twiggy-data`, Mount Path `/data`, Size `1 GB`.
5. **Create Web Service** and wait for the health check to go green (first build takes a few
   minutes: `npm ci`, `npm run build`, `npm prune --omit=dev`).
6. Copy the service URL, e.g. `https://twiggy-genie.onrender.com`.

> **Free plan caveat:** Render's Free instance type cannot attach a persistent disk and spins down
> after inactivity. On wake or redeploy the SQLite file is recreated, so eval users/orders created
> earlier disappear (stateless bearer tokens then fail `401` because the user row is gone). It is
> fine for clicking around the UI, not for the hidden MCP tests. Use Starter + disk, or another
> host with a volume.

The app reads `PORT` from the environment, so it also works behind Render's port mapping unchanged.

---

## 3. Alternative hosts

### Railway

1. **New Project → Deploy from GitHub repo** → pick `twiggy-genie`; Railway detects the
   `Dockerfile`.
2. **Variables:** add `AUTH_SECRET` (long random), `NODE_ENV=production`, `ORDER_STAGE_MS=4000`,
   optional `GROQ_API_KEY`. Leave `PORT` and `DB_PATH` alone (image defaults: `8080`,
   `/data/twiggy.db`).
3. **Volumes:** add a volume and mount it at `/data`.
4. **Settings → Networking → Generate Domain**, target port `8080`.
5. Keep replicas at **1** (SQLite + in-memory MCP sessions).

### Fly.io

Requires `flyctl` and a card on file.

```bash
fly launch --no-deploy                 # accept the Dockerfile; pick a region (e.g. sin or bom)
fly volumes create twiggy_data --size 1 --region sin
```

Add to the generated `fly.toml`:

```toml
[env]
  NODE_ENV = "production"
  ORDER_STAGE_MS = "4000"

[mounts]
  source = "twiggy_data"
  destination = "/data"
```

```bash
fly secrets set AUTH_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))")"
fly secrets set GROQ_API_KEY="gsk_..."     # optional
fly deploy
fly scale count 1                          # keep a single machine
```

### Your own VM / VPS (Docker + Caddy)

```bash
git clone https://github.com/<your-username>/twiggy-genie.git && cd twiggy-genie
docker build -t twiggy-genie .
docker run -d --name twiggy --restart unless-stopped \
  -p 127.0.0.1:8080:8080 \
  -e AUTH_SECRET='<long-random-secret>' \
  -e ORDER_STAGE_MS=4000 \
  -e GROQ_API_KEY='<optional>' \
  -v twiggy-data:/data \
  twiggy-genie
```

Put any HTTPS reverse proxy in front of `127.0.0.1:8080` (Caddy: `caddy reverse-proxy --from
twiggy.example.com --to 127.0.0.1:8080`). The app trusts one proxy hop (`trust proxy = 1`), so
`X-Forwarded-Proto`/`X-Forwarded-Host` make the agent's internal MCP client use the public HTTPS
origin. HTTPS is required for browser microphone access.

---

## 4. Verify the live deployment

Replace `<host>` below with your origin, e.g. `twiggy-genie.onrender.com`.

1. **Health**

   ```bash
   curl -s https://<host>/api/health
   # {"ok":true,"restaurants":120,"service":"twiggy-genie","version":"1.0.0"}
   ```

2. **Web app** — open `https://<host>/` in a browser: sign up, open **Ask Genie**, ask
   `Can you give me a menu list...`, place an order through the preview → Yes buttons, watch the
   Orders tab advance.

3. **Eval token contract**

   ```bash
   curl -s -X POST https://<host>/api/eval/token \
     -H 'Content-Type: application/json' \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
   ```

   PowerShell:

   ```powershell
   $r = Invoke-RestMethod -Method Post -Uri https://<host>/api/eval/token `
     -ContentType 'application/json' `
     -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
   $r.token
   ```

   Expect HTTP 201 with `{ token, user_id, profile }`.

4. **Full end-to-end smoke test against the live URL** (real MCP client over Streamable HTTP,
   REST contract, agent chat, guardrails, group orders). From your local project folder:

   ```bash
   node scripts/smoke.mjs https://<host>
   # last line: SMOKE PASSED
   ```

5. **MCP Inspector** (proves `/mcp` works from a real client):

   ```bash
   TOKEN=$(curl -s -X POST https://<host>/api/eval/token -H 'Content-Type: application/json' \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru"}')
   npx @modelcontextprotocol/inspector
   ```

   In the Inspector UI choose transport **Streamable HTTP**, URL `https://<host>/mcp`, header
   `Authorization: Bearer <token from the response>`, connect, list tools (14) and call
   `search_restaurants` with `{ "query": "dosa", "open_now": true }`.

6. **Cursor / Claude Desktop (optional):**

   Cursor `.cursor/mcp.json`:

   ```json
   {
     "mcpServers": {
       "twiggy-genie": {
         "url": "https://<host>/mcp",
         "headers": { "Authorization": "Bearer <TOKEN>" }
       }
     }
   }
   ```

   Claude Desktop (`claude_desktop_config.json`) needs the `mcp-remote` bridge for remote HTTP:

   ```json
   {
     "mcpServers": {
       "twiggy-genie": {
         "command": "npx",
         "args": ["mcp-remote", "https://<host>/mcp", "--header", "Authorization: Bearer <TOKEN>"]
       }
     }
   }
   ```

7. **Voice** — only if `GROQ_API_KEY` is set on the host: open the site in Chrome/Edge, tap the
   mic, speak, stop, and confirm the transcript appears in the composer (push-to-talk, then send
   manually). Without the key the mic shows a clear "voice not configured" notice; the rest of the
   app is unaffected.

8. **Order simulation** — with `ORDER_STAGE_MS=4000`, a placed order moves through PLACED →
   ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED over roughly 24 seconds, streamed to the
   Orders tab and chat over SSE. Set `ORDER_STAGE_MS=1000` on the host if you want faster demos.

---

## 5. Record the live URL in `README.md` and push

Edit the **Deployment → Live deployment** table in `README.md` (and the quick lines at the top of
that section) replacing `<your-service>.onrender.com` with your real host, then:

```bash
git add README.md
git commit -m "docs: add live deployment URL"
git push
```

Render auto-deploys the README-only commit in seconds. If you also want the live URL in the
project summary at the top of `README.md`, add it next to the **Web app** line.

---

## 6. Submission checklist (maps to `read.md`)

| Requirement | Where / how to confirm |
|---|---|
| Public GitHub repo | Step 1 — repo visibility is Public |
| `POST /api/eval/token` creates a fresh user, returns `{ token }`, token works on `/mcp` | `curl` in Step 4.3, then Inspector / smoke test |
| README explains how to get a test token | `README.md` → *Evaluation contract* (`POST /api/eval/token`), plus the deployed example |
| MCP server at `/mcp`, Streamable HTTP, bearer per user, 14 tools with typed schemas | Inspector `tools/list`; `node scripts/smoke.mjs https://<host>` |
| Confirmation flow, guardrails in code, ₹2,000 re-confirmation | Covered by `npm test` (147 tests) and live smoke |
| Evals in README (task success, violations, tool calls, latency, cost) | `README.md` → *Evals*; regenerate with `npm run evals` if you want fresh numbers |
| `ARCHITECTURE.md` | In repo |
| Deployment | Live HTTPS origin from Step 2–3, health check green |
| Bonus live | Voice (`GROQ_API_KEY` + HTTPS), shared-link group orders (smoke test), weather/time suggestions (`WEATHER_ENABLED=true`) |

---

## 7. Operations and troubleshooting

| Symptom | Cause / fix |
|---|---|
| Build fails on `npm ci` | `package-lock.json` must be committed and untouched; do not edit `package.json` versions by hand on the host. |
| Health check fails / 502 right after deploy | Read the service logs; the first boot seeds SQLite, give it a few seconds. Confirm the service is not setting a conflicting `PORT`. |
| Data disappeared after restart/redeploy | No persistent disk attached, mounted at the wrong path (must be `/data`), or you deployed the Free plan. |
| `401` on `/mcp` with an old eval token | `AUTH_SECRET` changed (all old tokens are invalidated) or the database was reset (user row gone). Call `/api/eval/token` again. |
| Voice returns `503 VOICE_NOT_CONFIGURED` | Add `GROQ_API_KEY` in the host's environment and restart/redeploy. Verify with `GET https://api.groq.com/openai/v1/models` using that key. |
| Weather suggestions offline | The app falls back to a deterministic seasonal estimate automatically when Open-Meteo is unreachable or `WEATHER_ENABLED=false`. |
| Slow first response | Free instances cold-start; on Starter the service stays warm. MCP connections are cheap after the first request. |
| Custom domain | Render → Settings → Custom Domains → add CNAME; TLS is automatic. Update `README.md` URLs if you switch. |
| Security | Keep `.env` and keys out of git; use a unique `AUTH_SECRET`; `/api/eval/token` is intentionally unauthenticated per the brief. Rotate `GROQ_API_KEY` if leaked. |

### Hosting note from the build environment

The repository's `Dockerfile` is a standard two-stage Node 22 build. A Docker daemon was not
running in the development environment, so `docker build` itself was not executed there; instead
the exact build-stage file set was reproduced in a clean directory (`npm ci` → `npm run build` →
`npm prune --omit=dev`), and the runtime stage (only `package.json`, pruned `node_modules`,
`dist`, `web/dist`, `data/restaurants.json`, `data/dishes.json`) was started and passed
`scripts/smoke.mjs` with the SQLite file on a separate volume path. The first hosted build is the
real container build.
