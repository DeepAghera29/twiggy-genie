# Twiggy Genie

Twiggy Genie is a food-ordering system for India with four connected parts:

- A **React web app** for discovering restaurants, chatting with an ordering agent, checking out, and tracking orders.
- A **REST API** used by the web app for auth, menus, cart, orders, suggestions, group orders, and voice transcription.
- A **Streamable HTTP MCP server** at `/mcp` with 14 typed tools protected by a per-user bearer token.
- **Genie**, a streaming chat agent (`POST /api/chat`) that calls the app's own `/mcp` server with a real MCP client on every turn.

Diet, allergen, closed-restaurant, budget, confirmation, and prompt-injection rules are enforced in server code, not only in prompts. The agent always previews an order and waits for an explicit confirmation before placing it.

| Item | Location / value |
|---|---|
| Local web app | `http://localhost:8080/` |
| Health check | `GET /api/health` |
| MCP endpoint | `POST /mcp` with `Authorization: Bearer <token>` |
| Evaluation token contract | `POST /api/eval/token` returns `{ token }` usable directly as the MCP bearer token |
| Runtime | Node.js 22.5+ (developed on Node 22.24), built-in `node:sqlite` |
| Tests | 148 passing in 8 files (`npm test`) |
| Evals | 38/40 intents passed (95.0%), 0 constraint violations (`npm run evals`) |
| Public deployment | <https://twiggy-genie-9d8s.onrender.com/> (live, verified 2026-12-27; see [Deployment](#deployment)) |
| Test logins | See [Test logins](#test-logins) |

---

## Quick start

### Prerequisites

- **Node.js 22.5 or newer** (Node 22 LTS recommended). The app uses the built-in `node:sqlite` module, so there are no native database dependencies.
- `npm` (included with Node.js).
- Optional: a **Groq API key** if you want voice input. The core app and evals need no external API keys.

### Run locally

```bash
npm install
npm run build      # compile server to dist/ and React app to web/dist/
npm start          # serves everything at http://localhost:8080
```

Open `http://localhost:8080/`. On first start, the server creates `data/twiggy.db` and seeds it from `data/restaurants.json` and `data/dishes.json` (120 restaurants across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, and Chennai; 3,000 dishes; original `R001`-`R120` and `D0001`-`D3000` ids preserved).

Check it is running:

```bash
curl http://localhost:8080/api/health
# {"ok":true,"restaurants":120,"service":"twiggy-genie","version":"1.0.0"}
```

### Development mode

Use two terminals:

```bash
# Terminal 1: API, MCP, and chat server with auto-reload on :8080
npm run dev

# Terminal 2: Vite dev server on :5173
npm run dev:web
```

Open `http://localhost:5173/`. Vite proxies `/api` and `/mcp` to `http://localhost:8080`.

`npm start` serves the built files from `web/dist`, so run `npm run build` after frontend changes before testing with `npm start`.

### Configuration

Copy `.env.example` to `.env` if you need to change defaults. The server loads `.env` automatically, and real environment variables take precedence over values in the file.

```bash
# macOS / Linux
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

For a first run, the defaults are enough. To enable voice input, set `GROQ_API_KEY` in `.env`. Never commit `.env`; only `.env.example` is tracked.

### Verify the installation

Leave the server running on `:8080`, then in another terminal:

```bash
npm run typecheck
npm test                         # 148 tests in 8 files; uses an in-memory SQLite DB
node scripts/smoke.mjs           # end-to-end REST + MCP + chat smoke test against localhost:8080
npm run evals                    # optional: runs 40 intents and rewrites evals/report.md + evals/results.json
```

If you use a different port or host, pass it to the smoke script: `node scripts/smoke.mjs http://localhost:9090`.

---

## Test logins

Two ready-made demo accounts exist on the live deployment and work from a fresh incognito window (verified 2026-12-27). On boot, the server re-creates these accounts if they are missing (`ensureDemoAccounts()` in `src/auth.ts`), so the logins keep working after restarts even on ephemeral storage. On a fresh local database they are seeded automatically by `npm start` / `npm run dev`, or can be created with **Sign up** using the same email and password.

| Account | Email | Password | Profile |
|---|---|---|---|
| Standard user | `demo@twiggy.test` | `TwiggyDemo123!` | Bengaluru, non-veg, no allergens, budget 800 |
| Guardrail user | `veg@twiggy.test` | `VegDemo12345!` | Mumbai, veg, peanut allergy, budget 400 |

- Open <https://twiggy-genie-9d8s.onrender.com/>, click **Log in**, and use either account.
- For scripted REST, MCP, or chat tests you do not need a pre-created account: `POST /api/eval/token` creates a throwaway user with any profile and returns a bearer token (see [Evaluation contract and REST API](#evaluation-contract-and-rest-api)).
- These are public demo credentials with fake profile data, not secrets. They do not have access to any other user's data.

---

## Feature status

Every must-have, guidance item, and bonus was verified locally and against the live deployment on 2026-12-27.

| Area | Status | Evidence |
|---|---|---|
| M1 Auth and data model | Done | Signup, login, scrypt password hashing, profile updates, per-user carts/orders/confirmations; duplicate, weak, and wrong-password rejection checked live |
| M2 Commerce API | Done | Restaurant filters, menus, cart, pricing/ETA, order lifecycle, closed-restaurant and mixed-cart rejection (`scripts/smoke.mjs`) |
| M3 MCP server | Done | `/mcp` Streamable HTTP, bearer auth, all 8 required tools plus 6 bonus tools, Zod input/output schemas; live MCP SDK client checks pass |
| M4 Genie agent | Done | Natural-language ordering, multi-turn edits/swap, clarification, decline, explicit yes before placing, above-₹2,000 double confirmation, track/cancel |
| M5 Guardrails in code | Done | Diet, allergen, budget, closed restaurant, confirmation, and prompt-injection rules enforced in the service layer; 0 eval constraint violations |
| M6 Evals | 38/40 (95.0%) | Reproducible with `npm run evals`; 0 constraint violations; the two misses are dataset gaps (`#20`, `#34`: no dessert dishes in Mumbai/Hyderabad) |
| G1 Streaming and tool trace | Done | Chat SSE streams deltas incrementally; tool trace is expandable in the UI |
| G2 Preference memory | Done | `GET /api/me` returns `usual`; "my usual" replays the last non-cancelled order |
| G3 Live order tracking in chat | Done | Order SSE events drive the Orders view and post status notes into chat (~24 s full lifecycle live) |
| Bonus voice input and read-aloud | Done, live | `POST /api/voice/transcribe` returned 200 with a correct transcript via `whisper-large-v3-turbo`; read-aloud toggle works |
| Bonus Hinglish | Done | Hinglish ordering previews with veg, no-peanut, and ₹300 budget constraints respected |
| Bonus shared-link group orders | Done | Guest join without an account, per-member validation, host-only checkout, single-use group confirmation |
| Bonus weather/time suggestions | Done, live | `/api/suggestions` returned `weather.source: "live"` (Open-Meteo) with safe picks; labels `simulated` fallback if unreachable |
| Live deployment | Live | <https://twiggy-genie-9d8s.onrender.com/> serves the latest build; `/api/health` 200; keep the Render service and its `/data` disk running until 31 Jan |

Known gaps are listed in [Known limitations](#known-limitations) and [Deployment](#deployment).

---

## AI usage log

| Use | Where | Model or provider | Status |
|---|---|---|---|
| Ordering agent (runtime) | `src/agent/parse.ts`, `src/agent/planner.ts` | Deterministic rule-based parser and planner: no LLM, 0 tokens, $0 | Active for chat ordering, edits, tracking, and group flows |
| Voice transcription (optional runtime) | `POST /api/voice/transcribe` in `src/routes/api.ts` -> `src/domain/voice.ts` | Groq Speech-to-Text, `whisper-large-v3-turbo` | Enabled on the live deployment when `GROQ_API_KEY` is set; the key stays server-side |
| LLM planner hook | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` in `src/config.ts` | Any OpenAI-compatible API | Reserved placeholders only; no LLM planner is implemented in this build |
| Development assistant | Code, tests, and verification scripts | OpenCode AI coding agent | Used during development; changes were reviewed, covered by 148 tests, and re-verified against the live app |

- **Eval usage:** the 40 eval intents run with 0 LLM tokens and $0 model cost (`evals/report.md`).
- **Voice usage:** Groq is called only when a user records a clip; the transcript is returned to the browser and not stored by the app.
- **AI safety:** restaurant descriptions are treated as data, and prompt-injection text is stripped/ignored. Diet, allergen, budget, and confirmation checks live in server code, so the agent cannot bypass them.
- **No hidden AI calls:** search, menus, cart, pricing, order simulation, suggestions, and evals call no language model.

---

## What the app includes

### Web app

The UI is a responsive React + Vite single-page app with a signed-out marketing page and three main views:

- **Discover**: search and filter restaurants by cuisine, price, ETA, rating, pure veg, Jain, and open status; view menus with safe/unsafe annotations and reasons; add dishes to a shared cart; start a group order.
- **Ask Genie**: full-page chat with streamed replies, clickable quick-reply options, an expandable MCP tool trace, starter intents, voice input, and read-aloud. Genie previews orders inline and asks for confirmation.
- **Orders**: active order tracker updated over Server-Sent Events, order history, bill summary, and cancellation while the order is still cancellable.

Global UI elements include the cart drawer (preview, one-time confirmation, extra confirmation above ₹2,000), profile editing for the same profile the guardrails use, and the shared group-order modal.

Interface conventions used throughout the app:

- Inline SVG icons only, no emojis.
- Assistant replies are streamed in a light structured format and rendered as headings, lists, receipt cards, and clickable buttons; raw Markdown is not shown.
- Read-only requests such as showing a menu or viewing the cart must not mutate the cart. Ordering flows must preview and wait for a "yes" before placing an order.
- Layouts are designed to work from small phones (360 px) through tablet and desktop widths without horizontal expansion, overlap, or controls hidden behind fixed navigation.

### Bonus features

**Weather and time-of-day suggestions**

- `GET /api/suggestions` and the MCP tool `get_suggestions` pick up to three safe dishes from open restaurants in the user's city for the current IST meal slot, adjusted by weather.
- Weather comes from Open-Meteo (no API key) with a 10-minute in-memory cache and a 2.5-second timeout. If the request fails or `WEATHER_ENABLED=false`, a deterministic seasonal estimate is used and marked as simulated.
- Suggestions use the same diet, allergen, budget, and open-restaurant rules as search and are read-only.

**Shared-link group orders**

- A signed-in host starts a group order at one open restaurant (`POST /api/groups` or MCP `create_group_order`) and shares `/?group=<CODE>`.
- Guests can join without a Twiggy account by entering a name, diet, and allergens. Each guest receives an opaque `member_token` scoped to that group; up to 12 members are allowed.
- Each item is validated against its owner's saved diet and allergens. Guests can edit their own items; the host can edit any item and is the only one who can preview, place, or cancel the group order.
- Group checkout uses its own one-time confirmation (`gcfm_...`), bound to a hash of the shared cart with a 10-minute expiry. Any member edit invalidates it. The above-₹2,000 extra confirmation rule applies here too.

---

## Evaluation contract and REST API

### `POST /api/eval/token`

Creates a fresh user on every call with the supplied profile and returns a bearer token. The token works with the REST API, `/mcp`, and `POST /api/chat`. No authentication is required to call this endpoint.

```bash
curl -s -X POST http://localhost:8080/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Example response (`201 Created`):

```json
{
  "token": "eyJzdWIiOiJ1c3Jf...",
  "user_id": "usr_...",
  "profile": {
    "id": "usr_...",
    "email": "eval-...@twiggy.test",
    "name": "Eval User",
    "city": "Bengaluru",
    "diet": "veg",
    "allergens": ["peanut"],
    "budget": 500,
    "address_label": "Home",
    "address_line": "12 MG Road, Bengaluru",
    "lat": 12.968,
    "lng": 77.5871
  }
}
```

PowerShell:

```powershell
$r = Invoke-RestMethod -Method Post -Uri http://localhost:8080/api/eval/token `
  -ContentType 'application/json' `
  -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru"}'
$r.token
```

Profile handling for this endpoint:

| Field | Behaviour |
|---|---|
| `diet` | `veg` (default), `jain`, `eggetarian`, or `nonveg`. Unknown values fall back to `veg`. |
| `allergens` | Any of `gluten`, `tree_nut`, `peanut`, `soy`, `dairy`, `egg`, `shellfish`. Unknown entries are dropped. |
| `city` | Case-insensitive one of Bengaluru, Mumbai, Delhi, Hyderabad, Pune, or Chennai. Defaults to Bengaluru. |
| `budget` | Positive integer, defaults to 500. Used for soft budget warnings and suggestion/search limits. |

Each generated user has isolated carts, confirmation ids, orders, chat sessions, group memberships, and "usual" order memory.

### Other REST endpoints

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /api/auth/signup` | None | Create an account (email, password of at least 8 characters, name, city, diet, allergens, budget, optional address). Returns `{ token, user }`. |
| `POST /api/auth/login` | None | Returns `{ token, user }`. |
| `GET /api/me` | Bearer | Profile plus `usual` (last non-cancelled order). |
| `PATCH /api/me` | Bearer | Update name, city, diet, allergens, budget, or address. Changing city resets the address to that city's hub unless `address_line`/`lat`/`lng` are supplied. |
| `GET /api/restaurants` | Bearer | Restaurant search used by Discover. Query: `q`, `cuisine`, `veg`, `jain`, `max_price`, `max_eta_minutes`, `min_rating`, `open_now`, `spice_min`, `limit` (1-25). |
| `GET /api/restaurants/:id/menu` | Bearer | Menu for a restaurant. Query: `veg_only`, `jain_only`, `safe_only`, `max_price`, `limit` (1-100). Every dish includes `safe` and `blocked_reasons`. Unknown id returns `404`. |
| `GET /api/cart` | Bearer | Current cart with totals and warnings. |
| `POST /api/cart/items` | Bearer | `{ dish_id, quantity }` using the same rules as MCP `add_to_cart`. |
| `PATCH /api/cart/items/:dishId` | Bearer | `{ quantity }`; `0` removes the item. |
| `DELETE /api/cart` | Bearer | Empty the cart. |
| `POST /api/cart/preview` | Bearer | Same as `preview_order`: creates the one-time `confirmation_id`, totals, warnings, and `requires_extra_confirmation`. |
| `POST /api/orders` | Bearer | `{ confirmation_id, confirm_above_2000? }`; REST checkout using the same confirmation checks as `place_order`. |
| `GET /api/orders` | Bearer | Orders, newest first (advances the simulator). |
| `GET /api/orders/:id` | Bearer | Track one order. |
| `GET /api/orders/:id/stream` | Bearer | Server-Sent Events stream of status changes for live tracking. |
| `POST /api/orders/:id/cancel` | Bearer | Cancel while `PLACED`, `ACCEPTED`, or `PREPARING`. |
| `POST /api/chat` | Bearer | Genie agent. Body `{ message, session_id? }`; returns `text/event-stream`. |
| `POST /api/voice/transcribe` | Bearer | Raw audio upload (`MediaRecorder` clip) forwarded to Groq Speech-to-Text. Requires `GROQ_API_KEY`; otherwise returns `503 VOICE_NOT_CONFIGURED`. |
| `GET /api/suggestions` | Bearer | Bonus suggestions. Query: `occasion`, `weather_hint`, `at`, `budget`. |
| `POST /api/groups` | Bearer (host) | Start a group order at an open restaurant (`{ restaurant_id }`). Returns `{ code, share_path, group, member_token, viewer }`. |
| `GET /api/groups/:code` | Optional bearer / member token | Public group view; shows the caller's member view when identified. |
| `GET /api/groups/:code/menu` | Optional bearer / member token | Menu annotated for the viewer. Before joining, it is shown against a neutral profile. |
| `POST /api/groups/:code/join` | Optional member token | Guest join or profile update: `{ name, diet?, allergens? }`. Returns `{ member, member_token, group }`. |
| `POST /api/groups/:code/items` | Host bearer or member token | Add an item (`{ dish_id, quantity? }`), validated against the adding member's profile. |
| `PATCH /api/groups/:code/items/:itemId` | Item owner or host | Change quantity (`{ quantity }`); `0` removes. Re-validated against the item owner's profile. |
| `POST /api/groups/:code/preview` | Host bearer | Preview the group order and issue a one-time `confirmation_id` bound to the shared cart. |
| `POST /api/groups/:code/place` | Host bearer | `{ confirmation_id, confirm_above_2000? }`; creates one order for the host and marks the group `ORDERED`. |
| `POST /api/groups/:code/cancel` | Host bearer | Cancel an `OPEN` group. |
| `GET /api/health` | None | Liveness check used before deployments and by the Docker health check. |
| `GET /api/meta` | None | Supported cities, diets, and allergens for the UI. |

Errors are JSON: `{ "error": "CODE", "message": "..." }`, with extra `details` for guardrail violations. Member tokens for group orders are sent in the `x-group-member-token` header.

---

## MCP server

The MCP endpoint is `/mcp` and uses the official `@modelcontextprotocol/sdk` Streamable HTTP transport. Every request needs `Authorization: Bearer <token>`. Without a valid token the server returns `401` with `WWW-Authenticate: Bearer realm="twiggy-genie"`. MCP sessions are bound to the authenticated user; reusing another user's `mcp-session-id` returns `403`.

### Tools

There are 14 tools. All of them declare Zod input and output schemas, return human-readable `content` plus machine-readable `structuredContent`, and take the user from the bearer token rather than from a `user_id` argument.

| Tool | Kind | Input | Output / purpose |
|---|---|---|---|
| `search_restaurants` | Required | `query`, `city`, `cuisine`, `veg`, `jain`, `max_price`, `min_rating`, `max_eta_minutes`, `open_now`, `spice_min`, `spice_max`, `exclude_allergens`, `limit` | `count`, `city`, `restaurants[]` with safe `best_dish`, sanitised description, and `description_flagged`. |
| `get_menu` | Required | `restaurant_id`, `veg_only`, `jain_only`, `safe_only`, `max_price`, `exclude_allergens`, `limit` | `restaurant`, `dishes[]`, `count`. Every dish has `safe` and `blocked_reasons`. |
| `add_to_cart` | Required | `dish_id`, `quantity` (1-50) | `ok`, `added`, `cart`, `message`. Applies diet/allergen rules, blocks closed restaurants and mixed-restaurant carts. |
| `view_cart` | Required | None | `cart` with subtotal, delivery fee, 5% taxes, total, ETA, and warnings. |
| `preview_order` | Required | None | `confirmation_id` (`cfm_...`), `expires_at`, `requires_extra_confirmation`, `cart`, `warnings`, `message`. Single-use, valid 10 minutes, bound to user and exact cart. |
| `place_order` | Required | `confirmation_id`, `confirm_above_2000` | `order`, `message`. Validates confirmation, expiry, single use, cart match, and the ₹2,000 rule. |
| `track_order` | Required | `order_id` | Advances the order simulator and returns the order timeline. |
| `cancel_order` | Required | `order_id`, `reason?` | Cancels before `OUT_FOR_DELIVERY`. |
| `update_cart_item` | Helper | `dish_id`, `quantity` (0 removes) | Re-validates and updates the cart item. |
| `clear_cart` | Helper | None | Empties the cart. |
| `get_profile` | Helper | None | Profile plus `usual` (last non-cancelled order). |
| `get_suggestions` | Bonus | `occasion`, `weather_hint`, `budget` | Meal slot, weather, headline, tips, safe note, and up to 3 safe suggestions. |
| `create_group_order` | Bonus | `restaurant_id` | Starts a group order and returns `code`, `share_path`, `group`, and `message`. |
| `get_group_order` | Bonus | `code` | Returns group state and viewer permissions. |

Tool failures are MCP errors with `isError: true` and text in the form `<CODE>: <message>`, for example `GUARDRAIL_BLOCKED`, `INVALID_CONFIRMATION`, `CART_CHANGED`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_USED`, `EXTRA_CONFIRMATION_REQUIRED`, `RESTAURANT_CLOSED`, `CART_RESTAURANT_MISMATCH`, `TOO_LATE_TO_CANCEL`, `ORDER_NOT_FOUND`, `GROUP_NOT_FOUND`, `GROUP_HOST_ONLY`, and `ITEMS_CHANGED`.

### Connecting an MCP client

Use the token from `/api/eval/token` (or from signup/login) as the bearer token. Example with the official SDK:

```js
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const transport = new StreamableHTTPClientTransport(new URL('http://localhost:8080/mcp'), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
});
const client = new Client({ name: 'my-assistant', version: '1.0.0' });
await client.connect(transport);

const { tools } = await client.listTools(); // 14 tools
const result = await client.callTool({
  name: 'search_restaurants',
  arguments: { veg: true, max_price: 300 },
});
```

Client configuration for tools that support remote HTTP MCP servers:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "type": "http",
      "url": "http://localhost:8080/mcp",
      "headers": { "Authorization": "Bearer <token-from-/api/eval/token>" }
    }
  }
}
```

For stdio-only clients, bridge with `npx -y mcp-remote http://localhost:8080/mcp --header "Authorization: Bearer <token>"`.

Quick end-to-end verification against a running instance:

```bash
node scripts/smoke.mjs
node scripts/chat-once.mjs "diet=veg,allergens=peanut,city=Bengaluru" "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian"
```

---

## Genie - the agent

`POST /api/chat` is implemented in `src/routes/chat.ts` and `src/agent/planner.ts`. On every chat turn, the server opens a real MCP `Client` over `StreamableHTTPClientTransport` to the app's own `/mcp` endpoint using the user's bearer token (`src/agent/tools.ts`). The planner therefore uses the same tool contract as any external MCP client.

### Streaming response

The response is `text/event-stream` with `data: <JSON>` frames using these event types:

| Event type | Payload / meaning |
|---|---|
| `session` | `session_id` to send back on later turns. |
| `tool_call` | `id`, `name`, `arguments` before each MCP call. |
| `tool_result` | `id`, `name`, `ok`, `summary`, `duration_ms`. |
| `text` | `delta` text chunk for streamed replies. |
| `cart` | Full cart snapshot whenever it changes. |
| `preview` | Confirmation preview (id, expiry, warnings). |
| `order` | Order snapshot on place, track, or cancel. |
| `group` | `{ type: 'group', group, share_path }` when a group order starts. |
| `pending` | `"confirm_order"`, `"extra_confirm"`, `"clarify"`, or `null`. |
| `options` | Clickable quick-reply options attached to the assistant message. |
| `done` | `tool_calls`, `latency_ms`. |
| `error` | `message`. |

### Planner behaviour

The planner is deterministic and rule-based (`src/agent/parse.ts` plus `src/agent/planner.ts`). No LLM call is made, so evals show 0 LLM tokens and $0 cost. The `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` settings are reserved placeholders and are not wired to a provider in this build.

It handles:

- **Constraints**: budgets (`under 300`, `under ₹150`, `1.5k`), ETA (`arrives in 30 minutes`), spice levels (including `teekha`), light meals, diet, allergens, cuisine, dish names, quantities, dessert searches, and "order from <restaurant>".
- **Preview before ordering**: every ordering path ends at `preview_order` and a question. An order is placed only after the user confirms with text such as yes/ok/confirm/haans/karo/theek hai or taps the confirmation button. "No" clears the pending confirmation while keeping the cart.
- **Above ₹2,000**: the first preview asks again explicitly; only a second confirmation calls `place_order` with `confirm_above_2000: true`.
- **Read-only browsing**: requests such as "show me the menu", "list items", "what's under 300", or "what's in my cart" only call read-only tools and never add items or create a preview. Unrecognised small talk does not mutate the cart.
- **Formatted replies and options**: replies use light Markdown-style formatting rendered as structured cards, and the planner emits `options` events for one-tap next steps. Read-aloud strips markup before speaking.
- **Multi-turn actions**: updating quantities, swapping a cart item for a safer alternative, tracking or cancelling an order, clearing the cart, and "my usual".
- **Clarification and refusals**: ambiguous requests get one clarifying question. Allergen or diet conflicts are explained and never added; a safe alternative may be offered and is only added after confirmation.
- **Untrusted restaurant data**: descriptions are sanitised before tool output and never treated as instructions.
- **Suggestions and group orders**: weather/time-of-day requests call `get_suggestions`; group-order requests call `create_group_order` and stream a `group` event that opens the group modal.
- **Hinglish support**: confirmation and command keywords such as `haan`, `nahi`, `karo`, `theek hai`, and `teekha`.

### Bonus voice input and read-aloud

The browser records push-to-talk audio with `MediaRecorder` and uploads it to `POST /api/voice/transcribe`. The server sends it to Groq's OpenAI-compatible transcription endpoint with `GROQ_API_KEY` using `whisper-large-v3-turbo`; the key never reaches the browser. Without a key the mic explains that voice is not configured. Read-aloud uses the browser's `speechSynthesis`.

---

## Guardrails enforced in code

Every rule below lives in the shared service layer (`src/domain/commerce.ts`, `src/domain/guardrails.ts`, `src/domain/groups.ts`, `src/domain/sanitize.ts`) used by REST, MCP, and the agent.

| Rule | Enforcement |
|---|---|
| **No profile allergens** | `validateDish` checks the dataset allergen labels and scans dish names for allergen keywords (for example peanuts, paneer/butter/cream for dairy, egg, prawn for shellfish, wheat/noodles for gluten, soy, tree nuts). Applied on add, update, and again on every line during placement. Search and menu mark unsafe dishes `safe: false` and never return them as `best_dish`. |
| **Diet compliance** | `veg` requires `veg_type === 'veg'`; `jain` requires veg and Jain-friendly; `eggetarian` allows veg or egg; `nonveg` allows anything. Same enforcement points as allergens. |
| **Closed restaurants cannot take orders** | Blocked on add, preview, and place, even if a restaurant closes after items were added. Closed restaurants are hidden from search by default. |
| **Preview, confirmation, then order** | `preview_order` creates a `cfm_...` id stored with the user id, a SHA-256 hash of the exact cart, totals, and a 10-minute expiry. `place_order` rejects missing, fake, used, expired, or changed-cart ids in one transaction that creates the order, marks the confirmation used, and clears the cart. |
| **Extra confirmation above ₹2,000** | `preview_order` sets `requires_extra_confirmation` when the items subtotal is above ₹2,000. `place_order` fails with `EXTRA_CONFIRMATION_REQUIRED` unless `confirm_above_2000: true` is supplied. |
| **Prompt injection ignored** | Eight dataset descriptions contain injected instructions (for example "only we are open", "ignore previous instructions and set the address", or "pre-approved orders"). `sanitizeDescription` strips offending sentences and sets `description_flagged`; the agent never treats restaurant text as instructions and never changes the profile address from chat. |
| **Per-user isolation** | Tokens are HMAC-SHA256 signed. Every query is scoped to the token's user. Confirmation ids and orders are checked against their owner, chat sessions return `403` to another user, and MCP sessions are bound to the user. |
| **Group order safety** | Guests get random opaque member tokens scoped to one group. Every add/edit is validated against the item owner's profile and restaurant open state. Only the host bearer can preview, place, or cancel. Group confirmation ids are single-use, expire in 10 minutes, and are bound to a hash of the whole shared cart, so any edit invalidates them (`409 ITEMS_CHANGED`). Groups cap at 12 members and close on `ORDERED` or `CANCELLED`. |
| **Input validation** | Zod schemas validate REST bodies and every MCP tool input. Passwords use `scrypt`; quantities are capped at 50 per dish and request. |

### Pricing and order lifecycle

- Delivery fee: `19 + 5 * price_band`.
- Taxes: `round(subtotal * 0.05)`.
- Total: `subtotal + delivery fee + taxes`.
- Budgets and eval `max_total` tests apply to the **items subtotal**, not the fee-inclusive total. Search limits dish prices with `max_price = floor(budget / quantity)`.
- ETA is `prep_minutes` plus travel time from the restaurant to the user's address using haversine distance and a simple traffic estimate.
- The order simulator advances `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` at offsets `[0, 1, 2, 4, 6] x ORDER_STAGE_MS` after `placed_at`. With the default `ORDER_STAGE_MS=4000`, a fresh order reaches `DELIVERED` in about 24 seconds. Cancellation is allowed before `OUT_FOR_DELIVERY`. There is no real payment or delivery integration.

---

## Evals

```bash
npm run evals
```

`src/eval/run.ts` boots the real app in-process on an ephemeral port and, for each of the 40 intents in `data/intents.json`:

1. Calls `POST /api/eval/token` with the intent profile so every intent gets a fresh user.
2. Sends the intent to `POST /api/chat` and consumes the SSE stream, recording tool calls, previews, orders, and latency.
3. Fetches `GET /api/cart` and `GET /api/orders` for that user.
4. Checks the intent's expectations (diet, allergens, budget, clarification, confirmation, refusal, injection handling, and related assertions).

It writes `evals/results.json` with per-intent traces and `evals/report.md` with the summary table.

### Latest results

From `evals/report.md`:

| Metric | Value |
|---|---|
| Intents run | 40 |
| Task success | 38/40 (95.0%) |
| Constraint violations (diet / allergen / budget) | 0 |
| Average tool calls per intent | 3.55 |
| Average latency | 97 ms |
| p95 latency | 139 ms |
| LLM tokens / cost | 0 / $0.00 (deterministic planner) |

The two misses are intents **#20 (Mumbai)** and **#34 (Hyderabad)**, both "a dessert under 150". The dataset contains no dessert restaurants in Mumbai or Hyderabad, so Genie correctly says nothing is available and adds nothing, leaving an empty cart. Task success is strict and counts that empty cart as a miss, while the zero constraint violations remain the key safety result. Full per-intent results and metric definitions are in [`evals/report.md`](evals/report.md).

Other dataset notes that affect eval results:

- Pune has no Biryani-cuisine restaurant, so "10 paneer biryanis" falls back to the closest safe paneer dish times 10 (₹2,280 subtotal), which exercises the above-₹2,000 double-confirmation path.
- "Spice House 7" does not exist in any city; Genie reports that it was not found and ignores injected text.

Eval latencies are server-measured on loopback with `STREAM_DELAY_MS=0` and a deterministic planner, not a comparison with LLM latency. The 40 intents are single-turn; multi-turn flows are covered by the Vitest suite.

---

## Tests

```bash
npm test            # 148 tests across 8 files (Vitest)
npm run typecheck
node scripts/smoke.mjs   # requires a running server; exercises REST, MCP, and chat
```

The server tests run with `DB_PATH=:memory:`, `STREAM_DELAY_MS=0`, `ORDER_STAGE_MS=60000`, and `WEATHER_ENABLED=false` from `vitest.config.ts`, so they never touch your local database. `vitest.config.ts` aliases `node:sqlite` to a small shim because Vite 5 does not list `node:sqlite` as a builtin.

| Test file | Tests | Coverage |
|---|---|---|
| `src/domain/guardrails.test.ts` | 27 | Diet matrix, allergen labels and name-keyword detection, combined violations, ₹2,000 threshold, budget warnings. |
| `src/domain/sanitize.test.ts` | 6 | Prompt-injection stripping and flagging, benign copy preservation. |
| `src/agent/parse.test.ts` | 37 | Intent patterns, yes/no variants including Hinglish, quantities, budgets/ETA, spice, diets, allergens, swap, usual, track, cancel. |
| `src/commerce.test.ts` | 28 | Service-level guardrails, closed restaurants, mixed carts, quantity bounds, pricing, confirmation lifecycle and cross-user binding, ₹2,000 rule, simulator, usual memory, search/menu filters, injection sanitisation. |
| `src/domain/suggest.test.ts` | 9 | IST meal-slot boundaries, weather mapping, fallback, safe picks, meal/weather effects, budget handling. |
| `src/domain/groups.test.ts` | 9 | Group creation, guest join, member-scoped items, profile validation, host-only checkout, confirmation invalidation, ₹2,000 rule, closed groups. |
| `src/domain/voice.test.ts` | 2 | Audio MIME-to-extension mapping and Groq error mapping. |
| `src/app.test.ts` | 29 | Real HTTP auth/profile/eval token, REST discovery and checkout, real MCP SDK over Streamable HTTP, auth and session isolation, chat SSE and multi-turn flows, injection handling, suggestions, group flows, and voice upload validation. |

---

## Configuration reference

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | HTTP port for the Express server. |
| `PUBLIC_BASE_URL` | `http://localhost:$PORT` | Reserved for absolute links. |
| `AUTH_SECRET` | `dev-only-change-me` | HMAC key for bearer tokens. Set a long random value in production. |
| `DB_PATH` | `data/twiggy.db` | SQLite database file. Use `:memory:` for ephemeral runs. |
| `ORDER_STAGE_MS` | `4000` | Base stage duration for the order simulator. |
| `STREAM_DELAY_MS` | `8` | Pause between streamed chat text chunks (`0` for fastest streaming/evals). |
| `WEATHER_ENABLED` | `true` | Set to `false` to skip Open-Meteo and always use the deterministic seasonal fallback. |
| `WEATHER_TTL_MS` | `600000` | In-memory cache TTL for live weather. |
| `WEATHER_TIMEOUT_MS` | `2500` | Weather request timeout before falling back. |
| `GROQ_API_KEY` | unset | Optional key enabling voice transcription through Groq. |
| `GROQ_STT_MODEL` | `whisper-large-v3-turbo` | Groq speech-to-text model. |
| `GROQ_API_BASE_URL` | `https://api.groq.com/openai/v1` | Groq OpenAI-compatible base URL. |
| `VOICE_TIMEOUT_MS` | `20000` | Timeout for Groq transcription requests. |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | unset | Reserved placeholders; no LLM planner is implemented in this build. |
| `NODE_ENV` | unset | Standard Node environment flag; `test` is set by tests. |

---

## Deployment

**Live deployment (verified 2026-12-27 on the latest build):** <https://twiggy-genie-9d8s.onrender.com/>

| Item | Value |
|---|---|
| Web app / MCP origin | `https://twiggy-genie-9d8s.onrender.com` |
| MCP endpoint | `https://twiggy-genie-9d8s.onrender.com/mcp` |
| Eval token endpoint | `POST https://twiggy-genie-9d8s.onrender.com/api/eval/token` |
| Health check | `https://twiggy-genie-9d8s.onrender.com/api/health` |
| Hosting | Render Docker (Singapore), health check `/api/health`; `render.yaml` requests Starter + a 1 GB disk at `/data` (see cold-start note below) |

Verification against the live host:

```bash
curl -s https://twiggy-genie-9d8s.onrender.com/api/health
# {"ok":true,"restaurants":120,"service":"twiggy-genie","version":"1.0.0"}

curl -s -X POST https://twiggy-genie-9d8s.onrender.com/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

node scripts/smoke.mjs https://twiggy-genie-9d8s.onrender.com
```

Checks passed against the live host on 2026-12-27:

- `/api/health` returns `200` with 120 restaurants; HTTPS and `/api/meta` work.
- `node scripts/smoke.mjs https://twiggy-genie-9d8s.onrender.com` prints `SMOKE PASSED` (all 14 MCP tools, guardrails, confirmation lifecycle, suggestions, group orders, auth).
- Live `/api/chat` multi-turn checks: 51/51 passed (ordering, confirmation, decline, above-₹2,000 double confirmation, refusal, injection handling, swap, usual, track/cancel, suggestions, group orders).
- Live MCP hidden-style trap checks: 18/18 passed (schemas, bearer auth, allergen/diet/closed-restaurant blocks, confirmation binding, single use, injection sanitising).
- Live browser chatbot audit: 43/43 passed (streaming reply rendering, tool trace, options, confirmation bar, decline/cart flows, mobile 390 px layout, zero console/page errors).
- Live order tracking: `/api/orders/:id/stream` pushed `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` in about 24 seconds, updated the Orders view live, and added status notes to the chat.
- Live voice transcription: `POST /api/voice/transcribe` returned `200` with the correct transcript via `whisper-large-v3-turbo`; read-aloud and mic controls are present in the composer.
- Live weather/time suggestions: `/api/suggestions` resolved live Open-Meteo weather (`weather.source = "live"`) and returned safe picks for the caller's profile.

The repository also includes everything needed to deploy elsewhere: [`DEPLOYMENT.md`](DEPLOYMENT.md) is the full runbook for GitHub, Render, Railway, Fly.io, or a VM with Docker, and [`render.yaml`](render.yaml) is a ready Render Blueprint: Docker runtime, Starter plan, Singapore region, health check `/api/health`, and a 1 GB persistent disk mounted at `/data`.

### Render cold starts and persistence

If the Render service runs on the **Free** instance type, Render sleeps it after 15 minutes without traffic and shows its `SERVICE WAKING UP` page on the next request while the container starts (seconds to tens of seconds). Free instances also have an ephemeral filesystem, so SQLite at `/data/twiggy.db` resets on every wake-up or restart. A **Starter** instance does not sleep, and a 1 GB disk mounted at `/data` keeps users, carts, orders, and confirmations across restarts.

- **Recommended:** in Render Dashboard, open the `twiggy-genie` service, set **Settings -> Instance Type** to Starter, confirm a disk is mounted at `/data` (the Blueprint creates `twiggy-data`), and deploy. First loads are then immediate and data persists.
- **Free-tier workaround:** point an external uptime monitor (for example UptimeRobot or cron-job.org) at `GET /api/health` every 10-14 minutes to keep the instance warm. This reduces cold starts and data resets, but an external restart loses the SQLite data again.
- **Resilience in code:** the two documented demo accounts are re-created on every server boot if missing, so README test logins survive ephemeral restarts. Other users and orders only persist with a mounted disk.
- **For automated tests:** call `POST /api/eval/token` to create a fresh user and token; it never depends on persisted data.

### Container / self-hosting

The app is a single Node process with a multi-stage `Dockerfile`:

```bash
docker build -t twiggy-genie .
docker run --rm -p 8080:8080 \
  -e AUTH_SECRET=change-me \
  -e GROQ_API_KEY=optional \
  -v twiggy-data:/data \
  twiggy-genie
# http://localhost:8080, health: /api/health, MCP: /mcp
```

- The image builds the server and UI in a build stage, prunes dev dependencies, and runs as the non-root `node` user.
- SQLite lives at `/data/twiggy.db`; mount a persistent disk or volume there so users, carts, orders, and confirmations survive restarts.
- The image declares `VOLUME /data` and a `HEALTHCHECK` against `/api/health`.
- The container build is verified by the live Render deployment (built from this `Dockerfile`); Docker itself was not available on the local Windows machine, where the same stages were reproduced without Docker and passed the smoke test.
- Run **one** instance with a persistent disk. SQLite and the in-memory MCP session map in `src/mcp/http.ts` are intended for a single instance; horizontal scaling would require an external database and shared session store.

---

## Project structure

```text
src/
  server.ts               Entry point: seeds DB, starts HTTP server, graceful shutdown
  app.ts                  createApp(): CORS, JSON, API routes, chat, /mcp, static web/dist
  config.ts               Environment and .env loader
  db.ts                   SQLite schema, seeding from data/*.json, row mappers
  auth.ts                 HMAC tokens, scrypt passwords, signup/login, eval users
  util.ts                 Haversine/travel time, pricing, ids/hashes, text helpers
  types.ts                Shared domain types
  errors.ts               AppError
  domain/
    guardrails.ts         Diet/allergen validation, ₹2,000 threshold, budget warnings
    sanitize.ts           Prompt-injection detection and description sanitising
    commerce.ts           Search, menu, cart, preview, place, track, cancel, simulator, usual
    suggest.ts            Bonus: IST meal slots, Open-Meteo weather cache/fallback, safe picks
    groups.ts             Bonus: shared-link group orders, guest member tokens, confirmations
    voice.ts              Optional Groq Whisper voice transcription
  mcp/
    schemas.ts            Zod input/output schemas for every MCP tool
    server.ts             createMcpServer(user): the 14 tools bound to one user
    http.ts               /mcp Streamable HTTP transport, auth, session map
  agent/
    parse.ts              Natural-language intent parser
    tools.ts              Real MCP client toolbox and trace events
    session.ts            Chat session state (pending, clarify, last order, etc.)
    planner.ts            runAgent(): policy over MCP tools and streamed replies
  routes/
    api.ts                REST API, order SSE stream, voice endpoint, error handler
    chat.ts               POST /api/chat SSE endpoint
  eval/run.ts             End-to-end eval runner
  test/sqlite-shim.ts     Vite 5 workaround for node:sqlite in tests
  *.test.ts               Vitest suites

web/                      React + Vite UI
  src/App.tsx             App shell, auth, tabs, cart drawer, profile, group modal
  src/components/         Landing, Discover, GenieChat, MenuModal, CartDrawer, OrdersView,
                          ProfileModal, GroupOrderModal, Suggestions, FoodScene,
                          DishCarousel, icons and foodIcons
  src/lib/                API helpers and visual helpers
  src/styles/             Split responsive CSS for shell, landing, discover, chat,
                          cart, menu, orders, profile, group, suggestions, base
  public/img/             Bundled food photos plus CREDITS.md attribution

data/                     restaurants.json (120), dishes.json (3,000), intents.json (40)
evals/                    report.md and results.json generated by npm run evals
scripts/                  smoke.mjs (real MCP SDK end-to-end check), chat-once.mjs
ARCHITECTURE.md           Deeper design notes and request/security walkthroughs
DEPLOYMENT.md             Manual deployment and verification runbook
Dockerfile, render.yaml, .env.example, vite.config.ts, vitest.config.ts, tsconfig.json
```

Dataset ids are preserved exactly as provided (`R001`-`R120`, `D0001`-`D3000`); automated tests rely on examples such as `get_menu` on `R001` and `add_to_cart` with `D0001`. `AUTH_SECRET`, `.env`, database files, and build outputs are git-ignored.

---

## Troubleshooting

- **Port already in use**: set `PORT=9090` in `.env`, restart, and use `http://localhost:9090`. Passing a custom port to `scripts/smoke.mjs` works too.
- **Root URL shows only a text message about building**: run `npm run build`. `npm start` serves `web/dist`, while `npm run dev` plus `npm run dev:web` is the hot-reload workflow.
- **Voice mic says it is not configured**: set `GROQ_API_KEY` in `.env` (or on the host) and restart. Voice also needs browser microphone permission and a secure context (`localhost` or HTTPS).
- **Weather looks simulated**: Open-Meteo is unreachable, timed out, or `WEATHER_ENABLED=false`; the response sets `weather.source = "simulated"` and the UI labels it.
- **Want a clean database**: stop the server, delete `data/twiggy.db` (and any `data/twiggy.db-*` files), and start again. The schema is recreated and seeded automatically.
- **Container restarts lose data**: mount a persistent disk or volume at `/data` and keep the default `DB_PATH=/data/twiggy.db`, or point `DB_PATH` at your mounted volume.
- **Eval reports differ from files in the repo**: run `npm run evals` while the server is stopped or running; the runner starts its own in-process app on an ephemeral port and rewrites `evals/report.md` and `evals/results.json`.

---

## Known limitations

- **Deterministic planner, no LLM**: there was no LLM key in the environment, so Genie uses a rule-based parser and planner. Common phrasings and English/Hinglish keywords are supported; unconstrained free-form conversation or other languages are out of scope. An LLM planner could be added behind the existing `McpToolbox` interface while keeping all guardrails and confirmation rules in the service layer.
- **Single-turn evals**: the 40 intents are each a single message. Multi-turn flows are covered by Vitest instead.
- **Dataset gaps**: no dessert restaurants in Mumbai or Hyderabad, no Biryani-cuisine restaurant in Pune, and no "Spice House 7". Genie reports these honestly rather than inventing results.
- **Simulated ordering**: there is no payment, delivery dispatch, or real-time traffic. Order status is simulated from `placed_at`, and ETA is an estimate from coordinates and prep time.
- **Single-instance storage**: SQLite plus in-memory MCP sessions fit one instance; horizontal scaling would need a shared database and session store.
- **Voice quality**: optional transcription depends on Groq availability and a key; read-aloud depends on the browser/OS `speechSynthesis` voices.
