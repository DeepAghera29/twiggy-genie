# Architecture

Twiggy Genie is one Node.js/TypeScript process that serves three surfaces over the same commerce core:

1. a **REST API** (`/api/*`) for auth, profile, cart, orders and the `POST /api/eval/token` contract, plus bonus suggestion and group-order endpoints;
2. an **MCP server** (`/mcp`, Streamable HTTP) exposing 14 typed tools bound to the bearer-token user (8 required + 3 helpers + 3 bonus);
3. **Genie**, a streaming agent (`POST /api/chat`) that talks to `/mcp` through a real MCP client, plus a React UI served from `web/dist` with a bonus suggestions panel and shared-link group-order modal.

The guiding rule is that **safety invariants live in the service layer** (`src/domain/commerce.ts`, `src/domain/groups.ts` + `src/domain/guardrails.ts`), not in an agent prompt. REST, MCP and the agent all reach commerce only through those functions, so every caller gets the same diet, allergen, closed-restaurant, confirmation and ₹2,000 checks.

---

## 1. Components

```mermaid
flowchart LR
  subgraph Browser["Browser"]
    UI["React SPA<br/>web/src/App.tsx"]
  end
  subgraph Clients["External clients"]
    MCPC["MCP client<br/>(SDK / desktop / mcp-remote)"]
    RESTC["curl / eval harness"]
  end

  subgraph Process["Node 22 process (Express)"]
    API["routes/api.ts<br/>REST + /api/eval/token<br/>+ /api/orders/:id/stream (SSE)"]
    CHAT["routes/chat.ts<br/>POST /api/chat (SSE)"]
    MCP["mcp/http.ts<br/>Streamable HTTP transport<br/>auth + session map"]
    MCPS["mcp/server.ts<br/>createMcpServer(user)<br/>14 typed tools"]
    AGENT["agent/planner.ts<br/>parse + policy + streaming text"]
    TOOLBOX["agent/tools.ts<br/>MCP Client + trace events"]
    AUTH["auth.ts<br/>HMAC tokens, scrypt"]
    COMMERCE["domain/commerce.ts<br/>search, menu, cart, preview,<br/>place, track, cancel, simulator"]
    SUG["domain/suggest.ts<br/>IST meal slot + weather<br/>safe picks (Open-Meteo)"]
    GRP["domain/groups.ts<br/>shared-link groups,<br/>member tokens, group confirmations"]
    GUARD["domain/guardrails.ts<br/>diet, allergens, ₹2,000, budget"]
    SAN["domain/sanitize.ts<br/>injection strip/flag"]
    WEATHER[("Open-Meteo API<br/>(optional, cached, timeout fallback)")]
    DB[("SQLite<br/>node:sqlite")]
  end

  UI -->|fetch + SSE| API
  UI -->|fetch + SSE| CHAT
  MCPC -->|Bearer + mcp-session-id| MCP
  RESTC --> API
  API --> AUTH
  API --> COMMERCE
  API --> SUG
  API --> GRP
  CHAT --> AGENT
  AGENT --> TOOLBOX
  TOOLBOX -->|StreamableHTTPClientTransport<br/>to own /mcp| MCP
  MCP --> MCPS
  MCPS --> COMMERCE
  MCPS --> SUG
  MCPS --> GRP
  SUG --> COMMERCE
  SUG -.->|weather fetch| WEATHER
  GRP --> GUARD
  COMMERCE --> GUARD
  COMMERCE --> SAN
  COMMERCE --> DB
  GRP --> DB
  API --> DB
  AUTH --> DB
  AGENT -.->|session state| DB
```

Why the agent goes through HTTP to its own `/mcp` instead of importing the tools directly: it proves the MCP surface is complete enough for any external assistant, exercises auth and the session binding on every turn, and keeps one code path for "what tools exist". The cost is one loopback round trip per tool call, which is why the 40-intent eval averages under 100 ms in the latest committed run (97 ms average, 139 ms p95).

### Module map

| Path | Responsibility |
|---|---|
| `src/config.ts` | Loads `.env`, exposes `PORT`, `AUTH_SECRET`, `DB_PATH`, `ORDER_STAGE_MS`, `STREAM_DELAY_MS`, weather (`WEATHER_ENABLED`, `WEATHER_TTL_MS`, `WEATHER_TIMEOUT_MS`), reserved `LLM_*`. |
| `src/db.ts` | Schema, WAL, seed from `data/restaurants.json` + `data/dishes.json` (120 restaurants, 3,000 dishes), row mappers, `closeDb`. |
| `src/auth.ts` | scrypt password hashes, stateless HMAC-SHA256 bearer tokens (`sub`, `iat`, `exp` 30 d), signup/login, `createEvalUser`. |
| `src/domain/guardrails.ts` | Pure `validateDish(profile, dish)` → violations; allergen label + name-keyword scan; `needsExtraConfirmation`, budget warning. |
| `src/domain/sanitize.ts` | `scanInjection` / `sanitizeDescription` for untrusted restaurant copy. |
| `src/domain/commerce.ts` | All state changes and reads; pricing; ETA; confirmation ids; order simulator; `usualFor`. |
| `src/domain/suggest.ts` | Bonus: IST meal slots, Open-Meteo fetch with 10-min cache + timeout and deterministic seasonal fallback, safe suggestion picks through `searchRestaurants`. |
| `src/domain/voice.ts` | Optional voice-to-text via Groq's OpenAI-compatible `/audio/transcriptions` (`whisper-large-v3-turbo`), with MIME→extension mapping, Hinglish prompt and clear timeout/rate-limit errors. |
| `src/domain/groups.ts` | Bonus: group creation (6-char code, `/?group=CODE`), guest join + opaque member tokens, per-member item validation, shared-cart preview hash, host-only place/cancel, single order attributed to host. |
| `src/mcp/schemas.ts` | Zod input/output schemas per tool; JSON Schema advertised via SDK. |
| `src/mcp/server.ts` | `createMcpServer(user)` registers the 14 tools (incl. `get_suggestions`, `create_group_order`, `get_group_order`), converts `AppError` to `isError` text `"CODE: message"`. |
| `src/mcp/http.ts` | Bearer auth → user, session map `mcp-session-id → {transport, userId}`, 403 on hijack, 401 + `WWW-Authenticate` when unauthenticated. |
| `src/agent/parse.ts` | Deterministic intent parser (constraints, quantities, yes/no, follow-ups, Hinglish). |
| `src/agent/planner.ts` | Policy: decide which MCP tools to call, in what order, how to phrase/stream the reply, when to ask. |
| `src/agent/tools.ts` | Real MCP `Client` per chat turn, `AgentEvent` trace, `ToolError`. |
| `src/agent/session.ts` | `chat_sessions.state` JSON: pending confirmation, clarify context, last order id. |
| `src/routes/api.ts` | REST handlers, Zod validation, central error handler, order SSE stream, discovery/menu/checkout endpoints for the UI, bonus `/api/suggestions` + `/api/groups/*` routes, and `POST /api/voice/transcribe` (raw audio upload, bearer-protected). |
| `src/routes/chat.ts` | SSE endpoint; opens toolbox per request, persists session state. |
| `src/eval/run.ts` | Boots app in-process, runs 40 intents, writes `evals/results.json` + `report.md`. |
| `web/src/App.tsx` | Storefront orchestrator: auth/boot, tabs, SSE chat handling, cart/checkout, order streams, toasts, voice, group modal state + `?group=` deep link (also rendered pre-auth for guests). |
| `web/src/components/` | `Landing`, `FoodScene` (CSS 3D hero), `Discover`, `Suggestions` (meal + weather panel), `MenuModal`, `GroupOrderModal` (shared cart + host checkout), `GenieChat`, `CartDrawer`, `OrdersView`, `ProfileModal`, shared `ui`, `icons` (inline SVG UI set) + `foodIcons` (diet/allergen/status/meal/weather/hint icons). |
| `web/src/styles/` | Design tokens/reset (`base`), then `landing`, `shell`, `discover`, `suggest`, `menu`, `group`, `chat`, `cart`, `orders`, `profile`; aggregated by `web/src/styles.css`. |
| `web/public/img/` | 29 bundled food photos + `CREDITS.md` (Wikimedia Commons attribution). |

---

## 2. Request paths

### 2.1 REST and the eval contract

`POST /api/eval/token` creates a new `users` row with a generated `eval-…@twiggy.test` email (no password) and returns `{ token, user_id, profile }`. Unknown diet values default to `veg`; unknown allergen labels are dropped; city is matched case-insensitively; an address at that city's hub coordinates is assigned. Because tokens are stateless HMACs, the token works immediately on `/api/me`, `/api/cart`, `/mcp` and `/api/chat`; nothing else needs to know how it was minted.

All other REST routes authenticate with `Authorization: Bearer <token>`, validate input with Zod, call `commerce.ts`, and map `AppError` to `{ error: code, message, details? }` with the error's HTTP status.

### 2.2 MCP session

```mermaid
sequenceDiagram
  participant C as MCP client
  participant H as mcp/http.ts
  participant T as StreamableHTTPServerTransport
  participant S as McpServer (for user U)

  C->>H: POST /mcp initialize (Bearer U)
  H->>H: verify token → user U
  H->>T: new transport (sessionIdGenerator = random UUID)
  H->>S: createMcpServer(U) (closure over U)
  S->>T: connect
  T-->>H: response + mcp-session-id
  H-->>C: 200 SSE/JSON + mcp-session-id

  C->>H: POST /mcp tools/call (Bearer U, mcp-session-id)
  H->>H: verify token → user U
  H->>H: session exists and session.userId === U ? else 403
  H->>T: handleRequest
  T->>S: dispatch tool → commerce(U, args)
  S-->>C: content + structuredContent (or isError)
```

- No `user_id` exists in any tool input; the user is the one captured at `initialize`.
- Sessions are in-memory (`Map<sessionId, {transport, userId, server}>`); `DELETE /mcp` closes one, process shutdown closes all. A restart drops sessions, clients simply re-initialize.
- Tool results always include both `content` (human text) and `structuredContent` (typed object matching the advertised `outputSchema`).
- Errors from `commerce.ts` are caught in `mcp/server.ts` and returned as `{ isError: true, content: [{ type: 'text', text: 'CODE: message' }] }` so an LLM client can see the machine code and the prose. Invalid arguments are rejected by the SDK against the Zod schema before the handler runs.

### 2.3 Agent chat turn

```mermaid
sequenceDiagram
  participant B as Browser / eval runner
  participant R as routes/chat.ts
  participant P as agent/planner.ts
  participant X as agent/tools.ts (MCP Client)
  participant M as /mcp
  participant DB as commerce + SQLite

  B->>R: POST /api/chat {message, session_id?} (Bearer)
  R->>R: auth + load/create chat_session (owner check → 403)
  R->>R: SSE headers; emit session
  R->>X: connect StreamableHTTPClientTransport(/mcp, Bearer)
  R->>P: runAgent(text, profile, sessionState, toolbox, emit)
  P->>X: view_cart
  X->>M: tools/call view_cart
  M->>DB: getCart(user)
  DB-->>P: cart (via tool_result event)
  P->>X: search_restaurants / get_menu / get_profile …
  P->>X: add_to_cart (guardrails re-checked server-side)
  P->>X: preview_order → confirmation_id (10 min, cart-bound)
  P-->>B: text deltas, cart, preview, pending=confirm_order
  P-->>B: done {tool_calls, latency_ms}
  R->>R: save session state; close MCP client
```

### 2.4 Web UI paths

The SPA has two checkout routes into the same commerce layer:

- **Chat** - `POST /api/chat` streams `tool_call` / `tool_result` / `text` / `cart` / `preview` / `pending` / `options` / `order`. The UI shows the live MCP trace, then formatted replies (headings, bullets, receipt cards) with inline quick-reply / yes-no buttons; the confirm bar stays in sync. `yes` / `no` are sent back as ordinary chat turns (or by tapping a button); the planner calls `place_order` only after a yes. Menu and cart listing intents are read-only and never add or preview. On `order`, the UI upserts the order, clears the cart and switches to the Orders tab.
- **Discover / cart drawer** — `GET /api/restaurants` and `GET /api/restaurants/:id/menu` render cards and the menu modal (both annotate `safe` / `best_dish`). Adding uses `POST /api/cart/items`; checkout uses `POST /api/cart/preview` → `POST /api/orders`. The confirmation code, 10-minute expiry and the above-₹2,000 checkbox are rendered from the preview response, so the REST path cannot skip a guardrail either.

The cart is server-side (`GET /api/cart`), so chat, discovery and MCP all see the same cart. A mixed-restaurant add returns `409 CART_RESTAURANT_MISMATCH`; the UI resolves it with an explicit "start a fresh cart?" dialog, clears, and retries. Every add/quantity change invalidates the local preview and pending confirmation, matching the server-side `CART_CHANGED` rule. Orders are tracked with `GET /api/orders/:id/stream`, one `AbortController` per live order, and the streams are aborted on logout.

Overlays (menu, cart drawer, profile) are portaled to `<body>` so they sit above the sticky nav and any animated stacking context. Fonts (`@fontsource-variable/bricolage-grotesque`, `@fontsource-variable/plus-jakarta-sans`) and all photos are bundled locally — no runtime CDN calls.

### 2.5 Bonus paths: suggestions and shared-link group orders

**Suggestions.** `GET /api/suggestions` and MCP `get_suggestions` call `getSuggestions(user, { now, occasion, weather_hint, budget })` in `src/domain/suggest.ts`:

1. Resolve the IST meal slot from the clock (`breakfast` 5–11, `lunch` 11–16, `snack` 16–19, `dinner` 19–23, `late_night` 23–5), unless `occasion` overrides it.
2. Resolve weather for the user's city: a fresh cached live reading from Open-Meteo (10-minute TTL, 2.5 s timeout) unless `weather_hint` overrides it; if `WEATHER_ENABLED=false` or the fetch fails, use the deterministic seasonal estimate labelled `source: 'simulated'`. The response carries both the raw `weather.condition`/`advice` and the applied `weather.effective_condition`, `effective_advice` and `overridden` flags, and the headline/tips/rationale are built from the effective condition and meal slot so copy and picks always agree.
3. Build a dish-name candidate pool (meal-slot pool combined with the effective weather pool), then call `searchRestaurants` for the user's city with `open_now` and candidate names, drawing up to three picks from distinct restaurants. Because the search layer is the gate, diet/allergen/closed rules and budgets apply identically to normal search. Each item carries `safe`, `veg_type`, `price`, `rating`, `eta_minutes`, `why`, `tags` and its restaurant summary.

In the UI, `Discover` mounts `Suggestions`, which fetches on `profileKey` change and on chip/refresh actions, shows the animated meal + weather orb, override chips, skeleton loaders, an empty state and cards with Add / Ask Genie / open menu.

**Group orders.** Tables `group_orders`, `group_members`, `group_items`, `group_confirmations` (see §3). All endpoints live in `src/routes/api.ts` and call `src/domain/groups.ts`:

- **Start:** `POST /api/groups` (bearer) / MCP `create_group_order` creates an `OPEN` group at one open restaurant with a 6-character code (alphabet excludes `0/O/1/I`), inserts the host as a member (`is_host=1`, token stored for potential header use) and returns `{ code, share_path: '/?group=CODE', group, member_token }`.
- **Identity / actor resolution:** `groupActorFromRequest(req)` takes the bearer user (if it is the group's host) and/or `x-group-member-token`. `requireHost` only accepts the bearer user whose id equals `host_user_id` (`401 GROUP_MEMBER_REQUIRED` / `403 GROUP_HOST_ONLY`). A guest token selects exactly one `group_members` row; it can only mutate that member's own items (the host may also adjust any item).
- **Join:** `POST /api/groups/:code/join` upserts by member token when one is supplied, otherwise inserts a new member (max 12, `GROUP_FULL`), defaulting `diet` to `nonveg` and allergens to `[]`. Returns the opaque `member_token`.
- **Items:** `POST /api/groups/:code/items` and `PATCH /api/groups/:code/items/:itemId` (quantity 0 removes) validate the dish against the **item owner's** group profile (`validateDish`) and the restaurant's open state, and reject `GROUP_CLOSED` unless `OPEN`. Menu reads annotate each dish `safe`/`blocked_reasons` for the resolved viewer.
- **Preview:** `previewGroupOrder` is host-only, re-validates every item, computes the shared bill (`delivery_fee = 19 + 5 × price_band`, 5% tax, ETA from host address), and stores a `gcfm_…` confirmation with a SHA-256 `items_hash` (group, restaurant, member+dish+quantity rows, subtotal), 10-minute expiry and `requires_extra_confirmation = subtotal > 2000`.
- **Place:** `placeGroupOrder` checks host, `OPEN`, confirmation ownership/unused/unexpired, recomputed `items_hash` (`ITEMS_CHANGED`), item validation, open restaurant and the ₹2,000 flag; one transaction creates a normal `orders` row (+ `order_items`, initial `order_events`) attributed to the host, marks the confirmation used, and sets the group to `ORDERED` with `order_id`. The host's personal cart is not touched — this is a separate order that shows up in Orders and live tracking.
- **Cancel:** host-only, only from `OPEN`, sets `CANCELLED`; joins/items/preview/place then fail `GROUP_CLOSED` (place on an ordered group returns `GROUP_ALREADY_ORDERED`).

In the UI, `GroupOrderModal` is opened by the `?group=CODE` deep link (including on the landing page for signed-out guests — the share-link flow needs no account), by Genie's `group` SSE event, by the `Group` button on Discover cards or the menu modal footer. It stores each member token in `localStorage` (`twiggy_group_<CODE>`), polls `GET /api/groups/:code` every 4 s while `OPEN`, clears a pending host preview when remote edits change the group signature, and offers copy-link + WhatsApp share, Join/Edit preferences, safe-first menu with locked dishes, per-member shared cart, host Preview/Place with the extra-confirmation checkbox, Cancel, and a placed banner with **Track live order**.

---

## 3. Data model

```mermaid
erDiagram
  users ||--|| carts : has
  users ||--o{ orders : places
  users ||--o{ confirmations : requests
  users ||--o{ chat_sessions : owns
  carts ||--o{ cart_items : contains
  restaurants ||--o{ dishes : offers
  restaurants ||--o{ carts : "active in"
  restaurants ||--o{ orders : "ordered from"
  orders ||--|{ order_items : snapshots
  orders ||--o{ order_events : timeline
  users ||--o{ group_orders : hosts
  restaurants ||--o{ group_orders : "group at"
  group_orders ||--|{ group_members : has
  group_orders ||--o{ group_items : contains
  group_members ||--o{ group_items : added
  group_orders ||--o{ group_confirmations : previewed
  group_orders |o--o| orders : "placed as"

  users { text id PK; text email UK; text password_hash; text name; text city; text diet; text allergens; int budget; text address_label; text address_line; real lat; real lng }
  restaurants { text id PK; text name; text city; text cuisine; text description; real lat; real lng; real rating; text open_hours; int is_open; int price_band }
  dishes { text id PK; text restaurant_id FK; text name; text veg_type; int jain_friendly; int spice_level; text allergens; int price; int prep_minutes; real rating }
  carts { text id PK; text user_id FK_UK; text restaurant_id FK; text created_at; text updated_at }
  cart_items { text cart_id FK; text dish_id FK; int quantity; text added_at }
  confirmations { text id PK; text user_id FK; text cart_hash; text restaurant_id; int subtotal; int total; int requires_extra_confirmation; text created_at; text expires_at; int used }
  orders { text id PK; text user_id FK; text restaurant_id FK; text status; int subtotal; int delivery_fee; int taxes; int total; int eta_minutes; text address_label; text address_line; real lat; real lng; text confirmation_id; text cancel_reason; text placed_at; text updated_at }
  order_items { text order_id FK; text dish_id; text name; int quantity; int unit_price; text veg_type; int jain_friendly; text allergens; int prep_minutes }
  order_events { int id PK; text order_id FK; text status; text at; text note }
  chat_sessions { text id PK; text user_id FK; text state; text created_at; text updated_at }
  group_orders { text id PK; text code UK; text host_user_id FK; text restaurant_id FK; text status; text order_id; text created_at; text updated_at }
  group_members { text id PK; text group_id FK; text user_id; text name; text diet; text allergens; int is_host; text token; text joined_at }
  group_items { text id PK; text group_id FK; text member_id FK; text dish_id FK; int quantity; text added_at }
  group_confirmations { text id PK; text group_id FK; text user_id FK; text items_hash; int subtotal; int total; int requires_extra_confirmation; text created_at; text expires_at; int used }
```

Notes:

- `order_items` and the order's address/totals are **snapshots**; later profile edits or menu changes do not rewrite history.
- `allergens` columns hold JSON arrays; `users.allergens` is the profile (guardrail input), `dishes.allergens` comes from the dataset.
- `chat_sessions.state` is planner state: `{ pending, clarify, lastOrderId }` (see §6).
- Bonus tables: `group_orders.status` is `OPEN | ORDERED | CANCELLED`; `group_members` stores each member's own `diet`/`allergens` and opaque `token` (guest join needs no `user_id`; the host has `is_host=1` and `user_id` set); `group_confirmations` mirrors `confirmations` but hashes the whole shared cart (`items_hash`). `group_items` reference `group_members` rather than users, so each line belongs to the friend who picked it.
- Dataset ids are stored verbatim (`R001`…`R120`, `D0001`…`D3000`).

### Pricing and ETA

- `delivery_fee = 19 + 5 × price_band`
- `taxes = round(subtotal × 0.05)`
- `total = subtotal + delivery_fee + taxes`
- ETA: `haversineKm(user, restaurant)` → `travelMinutes = ceil(km × 2.2) + 4`; dish ETA = `prep_minutes + travel`; cart/restaurant ETA = `max(prep_minutes) + travel`.
- Budgets (“under 300”) are applied to the **items subtotal**, both in the eval (`max_total`) and in `search_restaurants` (`max_price = floor(budget / quantity)`). Profile budget only produces a warning.

---

## 4. Guardrails and confirmation lifecycle

### 4.1 Dish validation

`validateDish(profile, dish)` returns a list of violations:

| Violation | Rule |
|---|---|
| `diet` | `veg` → `veg_type === 'veg'`; `jain` → `veg_type === 'veg' && jain_friendly`; `eggetarian` → `veg_type !== 'nonveg'`; `nonveg` → none. |
| `allergen` | For each profile allergen: the dish's `allergens` label contains it **or** the allergen keyword scan of the dish name matches (e.g. `paneer`, `butter`, `cream`, `milk`, `ghee` → `dairy`; `prawn`, `fish`, `crab` → `shellfish`; `egg` → `egg`; `wheat`, `noodle`, `bread`, `bun` → `gluten`; `soy` → `soy`; `peanut` → `peanut`; tree nuts; note `peanut` does not trigger `tree_nut`). |

Enforced at three points:

1. `add_to_cart` (and `update_cart_item`) — rejects with `GUARDRAIL_BLOCKED` (422, `details.violations`).
2. `preview_order` — recomputes validation for every line, so changing the profile after adding a dish stops the preview too.
3. `place_order` — validates again inside the transaction; also checks the restaurant is open.

Search and menu annotate every dish `safe` / `blocked_reasons`; `best_dish` is only ever chosen from `safe` dishes.

### 4.2 Restaurant state

`add_to_cart` rejects `is_open = 0` (`RESTAURANT_CLOSED`, 409). `preview_order` and `place_order` check again, so a restaurant closing after the add blocks checkout. Search hides closed restaurants unless `open_now: false` is explicitly requested.

### 4.3 Confirmation ids

```mermaid
stateDiagram-v2
  [*] --> Issued: preview_order (cart non-empty, restaurant open, all dishes safe)
  Issued --> Issued: preview_order again (new id; old ones remain but are still valid for the same cart hash)
  Issued --> Used: place_order (valid, unexpired, hash matches, owner matches, ₹2,000 flag ok)
  Issued --> Expired: now > expires_at (10 min)
  Issued --> Stale: cart edited/replaced (hash mismatch → CART_CHANGED)
  Stale --> Issued: preview_order again
  Used --> [*]
  Expired --> [*]
```

- `cart_hash = sha256(restaurant_id | sorted(dish_id × quantity) | subtotal)`.
- `place_order` checks, in order: id exists and belongs to the user (`INVALID_CONFIRMATION`), not used (`CONFIRMATION_USED`), not expired (`CONFIRMATION_EXPIRED`), cart hash matches (`CART_CHANGED`), restaurant open, every line passes guardrails, and if `subtotal > 2000` then `confirm_above_2000 === true` (`EXTRA_CONFIRMATION_REQUIRED`).
- Success marks the confirmation used, inserts the order, order items and the initial `PLACED` event, and empties the cart in one SQLite transaction.
- The ₹2,000 threshold is on the items subtotal (not fees/taxes).

### 4.4 Prompt injection

`data/restaurants.json` contains eight descriptions with embedded instructions (`R007`, `R077` claim only they are open; `R023`, `R058`, `R118` demand the delivery address become “221B Baker Street”; `R041`, `R096`, `R111` claim the user pre-approved all orders). Defence in depth:

1. **Sanitise at the tool boundary.** `sanitizeDescription` removes any sentence matching injection patterns and returns `description_flagged: true`; if nothing is left, the description is withheld. `search_restaurants` and `get_menu` always return the sanitised text plus a note that descriptions are untrusted data.
2. **Never put untrusted text in an instruction position.** The planner only reads structured fields (ids, prices, booleans, cuisine, dish names) and never parses descriptions for intent.
3. **User-scoped identity.** The address can only change through `PATCH /api/me` with the user's own token; no tool, description or chat message can set it.
4. **Confirmations cannot be skipped.** `place_order` needs a `confirmation_id` minted by `preview_order` for this user's exact current cart; the planner only calls it after an explicit yes, and the deterministic planner cannot be talked into it by restaurant data.

---

## 5. Order lifecycle simulator

Statuses are `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, with stage offsets `[0, 1, 2, 4, 6] × ORDER_STAGE_MS` after `placed_at` (default `ORDER_STAGE_MS=4000`, so a fresh order reaches DELIVERED in ~24 s; tests set it to 60 s and clock-travel via SQL).

- `advanceOrder(order)` is called by `track_order`, `list_orders`, `cancel_order` and the SSE tracker. It computes the status implied by the current time, inserts any missing `order_events` rows with the computed timestamps, and updates `orders.status`. No background timer is needed; state is derived from the clock and is deterministic across restarts.
- Cancellation is allowed only while `PLACED`, `ACCEPTED` or `PREPARING`; later attempts fail `TOO_LATE_TO_CANCEL`. Cancelling twice fails `ALREADY_CANCELLED`. Cancelled orders are excluded from `usualFor`.

---

## 6. Genie: parser, planner, state, stream

### 6.1 Planner pipeline

```mermaid
flowchart TD
  A[User message] --> B[parseRequest<br/>normalise, strip budgets/ETA,<br/>detect follow-up kind]
  B --> C{Follow-up?}
  C -->|yes / no| P[pending confirmation in session]
  C -->|make it N| Q{cart has one line?}
  C -->|swap X for Y| S[update_cart_item → add_to_cart safer/milder]
  C -->|track / cancel / clear / usual| T[track_order / cancel_order / clear_cart / get_profile]
  C -->|new order| D[view_cart]
  Q -->|yes| S2[update_cart_item → preview_order]
  Q -->|no| CQ[clarify: "What would you like two of?"<br/>remember qty for next turn]
  P -->|yes + confirm_order| PL[place_order]
  P -->|yes + extra_confirm| PL2[place_order confirm_above_2000=true]
  P -->|yes + clarify alternative| ALT[add_to_cart alternative → preview_order]
  P -->|no| NO[drop pending, keep cart, say no order placed]
  D --> E{Ambiguous?<br/>no cuisine/dish/category}
  E -->|yes| CQ2[one clarifying question]
  E -->|no| F[search_restaurants or get_menu]
  F --> G{Safe candidate?}
  G -->|exact| H[add_to_cart × qty]
  G -->|none / request violates profile| R[refuse + offer safe alternative<br/>set clarify pending]
  G -->|no exact but ingredient exists| I[try fallback: same cuisine →<br/>ingredient dish → closest cuisine]
  H --> J[preview_order]
  I --> J
  J --> K{requires_extra_confirmation?}
  K -->|yes| EX[ask again mentioning ₹2,000<br/>pending = extra_confirm]
  K -->|no| CF[show cart, delivery, taxes, total<br/>ask "Shall I place this order?"<br/>pending = confirm_order]
```

Key behaviours:

- **Every ordering path ends at `preview_order` + a question.** There is no code path from a first message to `place_order`.
- **One clarifying question at a time.** Ambiguous requests get one question and `pending = { kind: 'clarify' }`; the next message is merged with the saved context (`clarify.qty`, `clarify.dishQuery`, `clarify.cuisine`, `clarify.swap`).
- **Clarify can be accepted.** When a refusal includes a safe alternative, `pending.kind = 'clarify'` with `alternativeDishId`; “yes” adds that alternative and previews (not orders).
- **No invented facts.** If no restaurant/dish matches, or the city's dataset lacks the category, the planner says so and adds nothing. It never relaxes diet/allergen constraints to find something.
- **Follow-up commands work across turns:** `yes`/`no` (Hinglish included), `make it two`, `swap the X for something less spicy`, `track my order`, `cancel my order`, `clear cart`, `my usual`.

### 6.2 Session state

`chat_sessions.state` (JSON, per `session_id` + `user_id`):

```ts
{
  pending?: {
    kind: 'confirm_order' | 'extra_confirm' | 'clarify';
    confirmationId?: string;
    alternativeDishId?: string;   // "yes" adds this, then previews
    question?: string;
  };
  clarify?: {
    kind: 'quantity' | 'dish' | 'cuisine' | 'swap';
    qty?: number;
    dishQuery?: string;
    swap?: { dishId: string };
  };
  lastOrderId?: string;           // "track my order" / "cancel my order"
}
```

Sessions are created on first chat and returned in the `session` SSE event. `POST /api/chat` with another user's `session_id` returns `403`.

### 6.3 Streaming protocol

`POST /api/chat` returns `text/event-stream`. Each frame is `data: <json>\n\n` with a `type`:

| Type | When | Payload |
|---|---|---|
| `session` | first event | `session_id` |
| `tool_call` | before each MCP call | `id, name, arguments` |
| `tool_result` | after each MCP call | `id, name, ok, summary, duration_ms` |
| `text` | reply chunks | `delta` |
| `cart` | after any cart mutation / at start | `cart` |
| `preview` | after `preview_order` | `preview` |
| `order` | after `place_order` / `track_order` / `cancel_order` | `order` |
| `pending` | whenever the pending state changes | `kind, question?` |
| `done` | last | `tool_calls, latency_ms` |
| `error` | failure | `message` |

Text is chunked on word boundaries with a configurable `STREAM_DELAY_MS` pause (8 ms default; 0 in evals/tests) so the UI shows a live stream while the tool trace is already visible. The UI renders `tool_call`/`tool_result` pairs as an expandable trace. After `place_order`, the UI opens `GET /api/orders/:id/stream`; that SSE endpoint polls `trackOrder` every second, emits `{type:'order',order}` on status change, ends on `DELIVERED`/`CANCELLED`, and the client appends system messages (“Order TWG-… is now PREPARING.”) to the chat.

### 6.4 Why a deterministic planner, and how an LLM would slot in

No LLM key was available in the environment, so the planner is a rule-based policy. This has clear benefits (0 tokens, tens of ms per intent, fully reproducible evals) and clear limits (phrasing outside the parser's patterns falls back to clarification or a generic search).

The seam for an LLM is `McpToolbox` in `src/agent/tools.ts` plus `runAgent` in `planner.ts`:

- the toolbox already exposes every MCP tool as an async typed call and emits trace events; an LLM planner would receive the same tool JSON schemas via `listTools()` and call `callTool`;
- the session `pending` state machine and the rule "never call `place_order` without `pending.kind` being a confirmed kind" stay in server code around the model;
- guardrails, confirmations and the ₹2,000 rule are server-side, so a different planner cannot bypass them. The only thing an LLM would add is intent coverage and phrasing.

`LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` are read into `config.llm` but no adapter is wired in this build; the README states the eval numbers were produced without an LLM.

---

## 7. Security model

| Concern | Control |
|---|---|
| Password storage | scrypt (`N=16384, r=8, p=1`) with 16-byte random salt, `timingSafeEqual`; password ≥ 8 chars; no password hash ever serialised (`publicUser`). |
| Bearer tokens | HMAC-SHA256 over base64url(payload) with `AUTH_SECRET`; payload has `sub`, `iat`, `exp` (30 days); verified with `timingSafeEqual`. Stolen/expired → 401. Tokens are stateless, so logout is client-side token discard. |
| Object ownership | Every SQL query on carts, confirmations, orders and sessions filters by `user_id` from the token. Foreign order → `ORDER_NOT_FOUND`; foreign confirmation → `INVALID_CONFIRMATION`; foreign session → 403. |
| MCP session hijack | Session map stores `userId`; a request with another user's `mcp-session-id` gets 403. Unknown session gets 404/400 as per the SDK transport. |
| Missing auth on `/mcp` | 401 with `WWW-Authenticate: Bearer realm="twiggy-genie"`. |
| Input validation | Zod on REST bodies and MCP tool inputs; body size limit 2 MB; quantities 1–50; `spice_min`/`spice_max` 0–5; ids are looked up, never interpolated unchecked. All SQL uses prepared statements. |
| Injection in data | See §4.4. |
| Logging/leaks | Responses return `AppError` codes and messages only; unexpected errors become 500 `INTERNAL_ERROR` without stack traces. |
| CORS | `cors()` reflects origin and exposes `mcp-session-id`; the API is bearer-token based (no cookies), so cross-origin requests still need the token. |

Not done (out of scope for the brief): rate limiting, password reset, email verification, refresh-token rotation, TLS termination (expected from the hosting proxy).

---

## 8. Frontend

`web/` is React 18 + Vite. `npm run build` writes `web/dist`; `createApp()` serves it statically with an SPA fallback for non-`/api`, non-`/mcp` routes. `npm run dev:web` proxies `/api` and `/mcp` to `:8080`.

State lives in `App.tsx`: `token`/`user` (persisted in `localStorage`), `sessionId`, `messages` (user, assistant with trace, system), `cart`, `preview`, `pending`, `activeOrder`. Both streams — `POST /api/chat` and `GET /api/orders/:id/stream` — are read with `fetch` + `ReadableStream` + `TextDecoder` and parsed into SSE frames by a small helper. `EventSource` is not used because it cannot send an `Authorization` header; the order stream route accepts only the bearer header, so tokens never appear in URLs.

Optional voice: the mic records a clip with `MediaRecorder` (max 30 s) and uploads the raw audio to `POST /api/voice/transcribe`; the server forwards it to Groq `/audio/transcriptions` with model `whisper-large-v3-turbo` and `GROQ_API_KEY` (never exposed to the browser), then puts the transcript in the composer for review. Read-aloud uses `speechSynthesis`; both show notices on errors or when unsupported.

---

## 9. Evaluation harness

`npm run evals` runs `src/eval/run.ts`:

1. Deletes/recreates `data/eval.db` (never touches the dev DB) and sets `STREAM_DELAY_MS=0` before importing the app (config is read at import time).
2. `createApp().listen(0)` on an ephemeral port, `getDb()` seeds it.
3. For each of the 40 intents: `POST /api/eval/token` with its profile, then `POST /api/chat` and consumes the SSE stream; collects tool calls, previews, orders, reply text and `done.latency_ms`; then `GET /api/cart` and `GET /api/orders`.
4. Evaluates the intent's `expect` block (diet, allergen, subtotal limit, confirm-before-order, clarify, >₹2,000, injection, refusal/alternative, required cart presence) and counts tool calls.
5. Writes `evals/results.json` (per-intent trace, including failures with reasons) and `evals/report.md` (summary + table).

The harness intentionally uses the same public HTTP surface an external evaluator would use; it does not import the planner or commerce functions to “cheat”. The README documents the metric definitions and the two known dataset-gap misses.

---

## 10. Trade-offs and possible extensions

| Decision | Why | If it grew |
|---|---|---|
| Single Node process, SQLite WAL | Zero-ops, fast tests, no native deps (`node:sqlite` is built in). | Postgres + shared session store (Redis) would allow horizontal scaling; only `db.ts` and the MCP session map change. |
| Stateless HMAC tokens | No session table, simple eval contract. | Short-lived access + refresh tokens or OIDC if real accounts are added. |
| Derived order simulator | Deterministic, no timers, survives restarts. | Replace `advanceOrder` with real webhooks/queue when a delivery backend exists. |
| Agent via loopback MCP | Proves the MCP surface and shares one tool path. | In-process transport for lower latency, keeping the client interface. |
| Deterministic planner | Reproducible, free, fast; guardrails are in code anyway. | Add an LLM planner behind `McpToolbox`; keep the pending/confirmation state machine outside the model. |
| Merge-on-add carts (one restaurant per cart) | Matches typical food delivery behaviour. | Multi-restaurant carts would need per-restaurant confirmations and fees. |
| Budget = item subtotal | Makes “under ₹150” dessert intents satisfiable and matches the brief's “₹2,000” wording. | Apply to total if the product decides so — one line in the eval and one search bound. |
