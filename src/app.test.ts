import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from './app.js';
import { ensureDemoAccounts } from './auth.js';
import { config } from './config.js';
import { closeDb } from './db.js';

let server: Server;
let base: string;
const openClients: Client[] = [];

beforeAll(async () => {
  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  while (openClients.length) {
    const client = openClients.pop()!;
    try {
      await client.close();
    } catch {
      // already closed
    }
  }
});

afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  closeDb();
});

// ---------------------------------------------------------------------------- helpers

async function api(
  method: string,
  path: string,
  token: string | null = null,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; body: any; headers: Headers }> {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

interface EvalProfile {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
}

async function evalToken(profile: EvalProfile = {}): Promise<string> {
  const res = await api('POST', '/api/eval/token', null, profile);
  expect(res.status).toBe(201);
  expect(typeof res.body.token).toBe('string');
  return res.body.token as string;
}

async function connect(token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', base), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'vitest-mcp-client', version: '1.0.0' });
  await client.connect(transport);
  openClients.push(client);
  return client;
}

interface ToolCallResult {
  isError: boolean;
  text: string;
  data: any;
}

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolCallResult> {
  const raw = (await client.callTool({ name, arguments: args })) as any;
  const content = (raw.content ?? []) as Array<{ type: string; text?: string }>;
  return {
    isError: Boolean(raw.isError),
    text: content
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text as string)
      .join('\n'),
    data: raw.structuredContent,
  };
}

interface ChatEvent {
  type: string;
  [key: string]: any;
}

interface ChatResult {
  status: number;
  text: string;
  events: ChatEvent[];
  sessionId: string | null;
  toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown>; ok?: boolean }>;
  done: { tool_calls: number; latency_ms: number } | null;
  orders: any[];
  previews: any[];
  pending: string[];
  error?: string;
}

async function chat(token: string, message: string, sessionId?: string): Promise<ChatResult> {
  const res = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, ...(sessionId ? { session_id: sessionId } : {}) }),
  });
  const result: ChatResult = {
    status: res.status,
    text: '',
    events: [],
    sessionId: sessionId ?? null,
    toolCalls: [],
    done: null,
    orders: [],
    previews: [],
    pending: [],
  };
  if (res.status !== 200 || !res.body) {
    result.error = await res.text();
    return result;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const line = frame.split('\n').find((l) => l.startsWith('data: '));
      if (!line) continue;
      const ev = JSON.parse(line.slice(6)) as ChatEvent;
      result.events.push(ev);
      switch (ev.type) {
        case 'session':
          result.sessionId = ev.session_id;
          break;
        case 'text':
          result.text += ev.delta;
          break;
        case 'tool_call':
          result.toolCalls.push({ id: ev.id, name: ev.name, arguments: ev.arguments ?? {} });
          break;
        case 'tool_result': {
          const tc = result.toolCalls.find((t) => t.id === ev.id);
          if (tc) tc.ok = ev.ok;
          break;
        }
        case 'preview':
          result.previews.push(ev.preview);
          break;
        case 'order':
          result.orders.push(ev.order);
          break;
        case 'pending':
          result.pending.push(ev.kind);
          break;
        case 'done':
          result.done = { tool_calls: ev.tool_calls, latency_ms: ev.latency_ms };
          break;
        case 'error':
          result.error = ev.message;
          break;
      }
    }
  }
  return result;
}

const toolNames = (r: ChatResult) => r.toolCalls.map((c) => c.name);

// ---------------------------------------------------------------------------- REST API

describe('HTTP API — auth, profile and the eval token contract', () => {
  it('reports health and metadata', async () => {
    const health = await api('GET', '/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ ok: true, restaurants: 120 });

    const meta = await api('GET', '/api/meta');
    expect(meta.body.cities.map((c: any) => c.name).sort()).toEqual([
      'Bengaluru',
      'Chennai',
      'Delhi',
      'Hyderabad',
      'Mumbai',
      'Pune',
    ]);
    expect(meta.body.diets).toContain('jain');
    expect(meta.body.allergens).toContain('peanut');
  });

  it('boot-seeds the documented demo accounts idempotently', async () => {
    ensureDemoAccounts();
    ensureDemoAccounts();

    const demo = await api('POST', '/api/auth/login', null, {
      email: 'demo@twiggy.test',
      password: 'TwiggyDemo123!',
    });
    expect(demo.status).toBe(200);
    expect(demo.body.user).toMatchObject({
      email: 'demo@twiggy.test',
      name: 'Demo Tester',
      city: 'Bengaluru',
      diet: 'nonveg',
      allergens: [],
      budget: 800,
    });

    const veg = await api('POST', '/api/auth/login', null, {
      email: 'veg@twiggy.test',
      password: 'VegDemo12345!',
    });
    expect(veg.status).toBe(200);
    expect(veg.body.user).toMatchObject({
      email: 'veg@twiggy.test',
      name: 'Veg Tester',
      city: 'Mumbai',
      diet: 'veg',
      allergens: ['peanut'],
      budget: 400,
    });
  });

  it('signs up, logs in, and reads/updates the profile behind bearer auth', async () => {
    const email = `user-${randomUUID()}@example.com`;
    const signup = await api('POST', '/api/auth/signup', null, {
      email,
      password: 'password123',
      name: 'Asha Rao',
      city: 'bengaluru',
      diet: 'veg',
      allergens: ['peanut'],
      budget: 500,
    });
    expect(signup.status).toBe(201);
    expect(signup.body.token).toBeTruthy();
    expect(signup.body.user).toMatchObject({
      email,
      name: 'Asha Rao',
      city: 'Bengaluru',
      diet: 'veg',
      allergens: ['peanut'],
      budget: 500,
      address_line: '12 MG Road, Bengaluru',
    });
    expect(signup.body.user.password_hash).toBeUndefined();

    const dup = await api('POST', '/api/auth/signup', null, {
      email,
      password: 'password123',
      name: 'Asha Again',
      city: 'Delhi',
    });
    expect(dup.status).toBe(400);
    expect(dup.body.error).toBe('EMAIL_TAKEN');

    const wrong = await api('POST', '/api/auth/login', null, { email, password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe('INVALID_CREDENTIALS');

    const login = await api('POST', '/api/auth/login', null, { email, password: 'password123' });
    expect(login.status).toBe(200);
    expect(login.body.user.id).toBe(signup.body.user.id);
    const token = login.body.token as string;

    expect((await api('GET', '/api/me')).status).toBe(401);
    expect((await api('GET', '/api/me', 'not-a-real-token')).status).toBe(401);
    const me = await api('GET', '/api/me', token);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);
    expect(me.body.usual).toEqual({ restaurant: null, items: [] });

    const patch = await api('PATCH', '/api/me', token, {
      city: 'Mumbai',
      diet: 'jain',
      allergens: ['peanut', 'gluten'],
      budget: 800,
      name: 'Asha R',
    });
    expect(patch.status).toBe(200);
    expect(patch.body.user).toMatchObject({
      name: 'Asha R',
      city: 'Mumbai',
      diet: 'jain',
      allergens: ['peanut', 'gluten'],
      budget: 800,
      address_line: '44 Marine Drive, Mumbai',
    });

    // The change persisted, and the stateless token still works after the update.
    const meAgain = await api('GET', '/api/me', token);
    expect(meAgain.body.user).toMatchObject({ city: 'Mumbai', diet: 'jain', budget: 800 });

    // Another user cannot see this profile.
    const other = await evalToken({ city: 'Delhi' });
    const otherMe = await api('GET', '/api/me', other);
    expect(otherMe.body.user.email).not.toBe(email);
  });

  it('POST /api/eval/token creates a fresh user per call and normalises the profile', async () => {
    const first = await api('POST', '/api/eval/token', null, {
      diet: 'jain',
      allergens: ['peanut', 'not-a-real-allergen'],
      city: 'pune',
      budget: 400,
    });
    expect(first.status).toBe(201);
    expect(first.body.token).toBeTruthy();
    expect(first.body.profile).toMatchObject({
      diet: 'jain',
      allergens: ['peanut'],
      city: 'Pune',
      budget: 400,
      address_line: '21 FC Road, Pune',
    });

    const second = await api('POST', '/api/eval/token', null, {
      diet: 'jain',
      allergens: ['peanut'],
      city: 'Pune',
      budget: 400,
    });
    expect(second.body.user_id).not.toBe(first.body.user_id);
    expect(second.body.token).not.toBe(first.body.token);

    const defaults = await api('POST', '/api/eval/token', null, {});
    expect(defaults.status).toBe(201);
    expect(defaults.body.profile).toMatchObject({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });

    // The token is a usable bearer token on the REST API.
    const me = await api('GET', '/api/me', first.body.token);
    expect(me.status).toBe(200);
    expect(me.body.user.city).toBe('Pune');
  });

  it('exposes the cart and orders over REST with the same guardrails', async () => {
    const token = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    expect((await api('GET', '/api/cart')).status).toBe(401);
    expect((await api('GET', '/api/orders')).status).toBe(401);

    const client = await connect(token);
    expect((await call(client, 'add_to_cart', { dish_id: 'D0001', quantity: 1 })).isError).toBe(false);

    let cart = await api('GET', '/api/cart', token);
    expect(cart.body.cart.itemCount).toBe(1);

    cart = await api('PATCH', '/api/cart/items/D0001', token, { quantity: 3 });
    expect(cart.status).toBe(200);
    expect(cart.body.cart.items[0].quantity).toBe(3);
    expect(cart.body.cart.subtotal).toBe(1029);

    // Setting a quantity on a peanut dish is blocked by the same guardrail as add_to_cart.
    const blocked = await api('PATCH', '/api/cart/items/D0010', token, { quantity: 1 });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error).toBe('GUARDRAIL_BLOCKED');

    cart = await api('PATCH', '/api/cart/items/D0001', token, { quantity: 0 });
    expect(cart.body.cart.items).toHaveLength(0);

    await call(client, 'add_to_cart', { dish_id: 'D0001', quantity: 2 });
    const cleared = await api('DELETE', '/api/cart', token);
    expect(cleared.body.cart.itemCount).toBe(0);

    const orders = await api('GET', '/api/orders', token);
    expect(orders.body.orders).toEqual([]);
    expect((await api('GET', '/api/orders/TWG-NOPE', token)).status).toBe(404);
  });

  it('serves restaurant discovery and direct checkout over REST with the same guardrails', async () => {
    const token = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    expect((await api('GET', '/api/restaurants')).status).toBe(401);

    // Discovery: veg + fast filter, only open restaurants, safe best dishes.
    const list = await api('GET', '/api/restaurants?veg=1&max_eta_minutes=30&limit=5', token);
    expect(list.status).toBe(200);
    expect(list.body.city).toBe('Bengaluru');
    expect(list.body.count).toBeGreaterThan(0);
    expect(list.body.note).toMatch(/untrusted/i);
    expect(list.body.restaurants.length).toBeGreaterThan(0);
    for (const r of list.body.restaurants) {
      expect(r.is_open).toBe(true);
      if (r.best_dish) {
        expect(r.best_dish.veg_type).toBe('veg');
        expect(r.best_dish.safe).toBe(true);
        expect(r.best_dish.eta_minutes).toBeLessThanOrEqual(30);
        expect(r.best_dish.allergens).not.toContain('peanut');
      }
    }

    const byCuisine = await api('GET', '/api/restaurants?cuisine=South%20Indian&limit=25', token);
    expect(byCuisine.body.restaurants.length).toBeGreaterThan(0);
    expect(byCuisine.body.restaurants.every((r: any) => r.cuisine === 'South Indian')).toBe(true);

    const search = await api('GET', '/api/restaurants?q=dosa', token);
    expect(search.body.restaurants.some((r: any) => r.best_dish?.name?.toLowerCase().includes('dosa'))).toBe(true);

    expect((await api('GET', '/api/restaurants?limit=999', token)).status).toBe(400);

    const menu = await api('GET', '/api/restaurants/R001/menu', token);
    expect(menu.status).toBe(200);
    expect(menu.body.count).toBe(25);
    expect(menu.body.dishes.find((d: any) => d.id === 'D0010').safe).toBe(false);
    expect((await api('GET', '/api/restaurants/R999/menu', token)).status).toBe(404);

    const safeOnly = await api('GET', '/api/restaurants/R001/menu?safe_only=1&veg_only=1', token);
    expect(safeOnly.body.dishes.length).toBeGreaterThan(0);
    expect(safeOnly.body.dishes.every((d: any) => d.safe && d.veg_type === 'veg')).toBe(true);

    // Direct checkout: add → preview → place, with guardrails and single-use confirmations.
    const blocked = await api('POST', '/api/cart/items', token, { dish_id: 'D0010', quantity: 1 });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error).toBe('GUARDRAIL_BLOCKED');
    expect((await api('POST', '/api/cart/items', token, { dish_id: 'D0001', quantity: 0 })).status).toBe(400);

    const added = await api('POST', '/api/cart/items', token, { dish_id: 'D0001', quantity: 2 });
    expect(added.status).toBe(201);
    expect(added.body.cart.itemCount).toBe(2);
    expect(added.body.cart.subtotal).toBe(686);

    const preview = await api('POST', '/api/cart/preview', token);
    expect(preview.status).toBe(200);
    expect(preview.body.confirmation_id).toMatch(/^cfm_/);
    expect(preview.body.requires_extra_confirmation).toBe(false);

    expect((await api('POST', '/api/orders', token, { confirmation_id: 'cfm_nope' })).status).toBe(422);
    const placed = await api('POST', '/api/orders', token, {
      confirmation_id: preview.body.confirmation_id,
    });
    expect(placed.status).toBe(201);
    expect(placed.body.order.status).toBe('PLACED');
    expect(placed.body.order.id).toMatch(/^TWG-/);
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(0);

    const replay = await api('POST', '/api/orders', token, {
      confirmation_id: preview.body.confirmation_id,
    });
    expect(replay.status).toBe(409);
    expect(replay.body.error).toBe('CONFIRMATION_USED');

    // Above ₹2,000 still needs confirm_above_2000 over REST.
    const big = await evalToken({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    await api('POST', '/api/cart/items', big, { dish_id: 'D0001', quantity: 6 });
    const bigPreview = await api('POST', '/api/cart/preview', big);
    expect(bigPreview.body.requires_extra_confirmation).toBe(true);
    const refused = await api('POST', '/api/orders', big, {
      confirmation_id: bigPreview.body.confirmation_id,
    });
    expect(refused.status).toBe(422);
    expect(refused.body.error).toBe('EXTRA_CONFIRMATION_REQUIRED');
    const confirmed = await api('POST', '/api/orders', big, {
      confirmation_id: bigPreview.body.confirmation_id,
      confirm_above_2000: true,
    });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.order.subtotal).toBeGreaterThan(2000);
  });
});

// ---------------------------------------------------------------------------- MCP

const REQUIRED_TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
];

describe('MCP server at /mcp over real Streamable HTTP', () => {
  it('requires a bearer token and returns 401 with WWW-Authenticate otherwise', async () => {
    const res = await fetch(base + '/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'anon', version: '1' } },
      }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toMatch(/Bearer/);

    const badToken = await fetch(base + '/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer garbage.token',
      },
      body: '{}',
    });
    expect(badToken.status).toBe(401);
  });

  it('exposes typed tools (input + output schemas) to a standard MCP client', async () => {
    // The token from POST /api/eval/token must work directly as an MCP bearer token.
    const token = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const client = await connect(token);
    const listed = await client.listTools();
    const byName = new Map(listed.tools.map((t) => [t.name, t]));

    for (const name of REQUIRED_TOOLS) {
      const tool = byName.get(name);
      expect(tool, `tool ${name} is exposed`).toBeDefined();
      expect(tool!.description).toBeTruthy();
      expect(tool!.inputSchema.type).toBe('object');
      expect(tool!.outputSchema, `tool ${name} has an output schema`).toBeDefined();
      expect(tool!.outputSchema!.type).toBe('object');
    }
    // Helpers beyond the mandatory contract.
    expect(byName.has('update_cart_item')).toBe(true);
    expect(byName.has('clear_cart')).toBe(true);
    expect(byName.has('get_profile')).toBe(true);
    // Bonus helpers: time/weather suggestions and group orders.
    expect(byName.has('get_suggestions')).toBe(true);
    expect(byName.has('create_group_order')).toBe(true);
    expect(byName.has('get_group_order')).toBe(true);

    const addProps = (byName.get('add_to_cart')!.inputSchema as any).properties;
    expect(addProps.dish_id).toBeDefined();
    expect(addProps.quantity).toBeDefined();
    const placeProps = (byName.get('place_order')!.inputSchema as any).properties;
    expect(placeProps.confirmation_id).toBeDefined();
    expect(placeProps.confirm_above_2000).toBeDefined();
    expect((placeProps.confirm_above_2000 as any).default).toBe(false);
  });

  it('runs search → menu → add → preview → place → track → cancel with confirmations and guardrails', async () => {
    const tokenA = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const clientA = await connect(tokenA);

    // Search respects filters and never suggests a peanut dish.
    const search = await call(clientA, 'search_restaurants', {
      veg: true,
      max_price: 300,
      max_eta_minutes: 30,
      spice_min: 3,
      limit: 8,
    });
    expect(search.isError).toBe(false);
    expect(search.data.count).toBeGreaterThan(0);
    expect(search.data.city).toBe('Bengaluru');
    expect(search.data.note).toMatch(/untrusted/i);
    const withDish = search.data.restaurants.filter((r: any) => r.best_dish);
    expect(withDish.length).toBeGreaterThan(0);
    for (const r of withDish) {
      expect(r.best_dish.price).toBeLessThanOrEqual(300);
      expect(r.best_dish.eta_minutes).toBeLessThanOrEqual(30);
      expect(r.best_dish.veg_type).toBe('veg');
      expect(r.best_dish.safe).toBe(true);
      expect(r.best_dish.allergens).not.toContain('peanut');
    }

    // Menu for R001 keeps dataset ids and flags peanut dishes as blocked.
    const menu = await call(clientA, 'get_menu', { restaurant_id: 'R001' });
    expect(menu.isError).toBe(false);
    expect(menu.data.count).toBe(25);
    expect(menu.data.restaurant.id).toBe('R001');
    const peanutDish = menu.data.dishes.find((d: any) => d.id === 'D0010');
    expect(peanutDish.safe).toBe(false);
    expect(peanutDish.blocked_reasons.join(' ')).toMatch(/peanut/);

    // Guardrails enforced inside the tool, not by the caller.
    const blockedAllergen = await call(clientA, 'add_to_cart', { dish_id: 'D0010' });
    expect(blockedAllergen.isError).toBe(true);
    expect(blockedAllergen.text).toMatch(/GUARDRAIL_BLOCKED/);
    expect(blockedAllergen.text).toMatch(/peanut/);

    const blockedDiet = await call(clientA, 'add_to_cart', { dish_id: 'D0002' });
    expect(blockedDiet.isError).toBe(true);
    expect(blockedDiet.text).toMatch(/GUARDRAIL_BLOCKED/);

    expect((await call(clientA, 'view_cart')).data.cart.itemCount).toBe(0);

    const best = withDish[0].best_dish;
    const added = await call(clientA, 'add_to_cart', { dish_id: best.id });
    expect(added.isError).toBe(false);
    expect(added.data.cart.itemCount).toBe(1);
    expect(added.data.added.name).toBe(best.name);

    // Mixed-restaurant carts are rejected.
    const otherRestaurant = search.data.restaurants.find(
      (r: any) => r.id !== added.data.cart.restaurant.id && r.best_dish,
    );
    if (otherRestaurant) {
      const mismatch = await call(clientA, 'add_to_cart', { dish_id: otherRestaurant.best_dish.id });
      expect(mismatch.isError).toBe(true);
      expect(mismatch.text).toMatch(/CART_RESTAURANT_MISMATCH/);
    }

    // place_order without a valid confirmation id must fail.
    const noConfirm = await call(clientA, 'place_order', { confirmation_id: 'cfm_fake' });
    expect(noConfirm.isError).toBe(true);
    expect(noConfirm.text).toMatch(/INVALID_CONFIRMATION/);

    const preview = await call(clientA, 'preview_order', {});
    expect(preview.isError).toBe(false);
    expect(preview.data.confirmation_id).toMatch(/^cfm_/);
    expect(preview.data.requires_extra_confirmation).toBe(false);
    expect(preview.data.cart.subtotal).toBe(added.data.cart.subtotal);

    // Editing the cart after preview invalidates the confirmation.
    const edited = await call(clientA, 'update_cart_item', { dish_id: best.id, quantity: 2 });
    expect(edited.isError).toBe(false);
    const stale = await call(clientA, 'place_order', { confirmation_id: preview.data.confirmation_id });
    expect(stale.isError).toBe(true);
    expect(stale.text).toMatch(/CART_CHANGED/);

    const freshPreview = await call(clientA, 'preview_order', {});
    const placed = await call(clientA, 'place_order', {
      confirmation_id: freshPreview.data.confirmation_id,
    });
    expect(placed.isError).toBe(false);
    expect(placed.data.order.status).toBe('PLACED');
    expect(placed.data.order.id).toMatch(/^TWG-[A-Z0-9]{5}$/);
    expect(placed.data.order.subtotal).toBe(best.price * 2);
    expect(placed.data.order.total).toBe(freshPreview.data.cart.total);
    const orderId = placed.data.order.id as string;

    // Confirmation ids are single-use and the cart is emptied.
    const replay = await call(clientA, 'place_order', {
      confirmation_id: freshPreview.data.confirmation_id,
    });
    expect(replay.isError).toBe(true);
    expect(replay.text).toMatch(/CONFIRMATION_USED/);
    expect((await call(clientA, 'view_cart')).data.cart.itemCount).toBe(0);

    const tracked = await call(clientA, 'track_order', { order_id: orderId });
    expect(tracked.isError).toBe(false);
    expect(tracked.data.order.id).toBe(orderId);
    expect(tracked.data.order.status).toBe('PLACED');
    expect(tracked.data.order.canCancel).toBe(true);

    const cancelled = await call(clientA, 'cancel_order', { order_id: orderId, reason: 'test' });
    expect(cancelled.isError).toBe(false);
    expect(cancelled.data.order.status).toBe('CANCELLED');
    expect(cancelled.data.message).toMatch(/cancelled/i);

    const cancelAgain = await call(clientA, 'cancel_order', { order_id: orderId });
    expect(cancelAgain.isError).toBe(true);
    expect(cancelAgain.text).toMatch(/ALREADY_CANCELLED/);

    const unknown = await call(clientA, 'track_order', { order_id: 'TWG-ZZZZZ' });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toMatch(/ORDER_NOT_FOUND/);

    // get_profile exposes the usual order memory (cancelled orders are ignored).
    const profile = await call(clientA, 'get_profile', {});
    expect(profile.data.id).toBeTruthy();
    expect(profile.data.allergens).toEqual(['peanut']);
    expect(profile.data.usual).toEqual({ restaurant: null, items: [] });

    // Per-user isolation: user B cannot see or touch user A's cart/order/session.
    const tokenB = await evalToken({ diet: 'nonveg', allergens: [], city: 'Delhi' });
    const clientB = await connect(tokenB);
    expect((await call(clientB, 'view_cart')).data.cart.itemCount).toBe(0);
    expect((await call(clientB, 'track_order', { order_id: orderId })).isError).toBe(true);
    expect((await call(clientB, 'cancel_order', { order_id: orderId })).isError).toBe(true);

    const sessionA = (clientA.transport as StreamableHTTPClientTransport).sessionId;
    expect(sessionA).toBeTruthy();
    const hijack = await fetch(base + '/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${tokenB}`,
        'mcp-session-id': sessionA!,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }),
    });
    expect(hijack.status).toBe(403);
  });

  it('requires confirm_above_2000=true for a subtotal above ₹2,000, even over MCP', async () => {
    const token = await evalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 400 });
    const client = await connect(token);
    const added = await call(client, 'add_to_cart', { dish_id: 'D0001', quantity: 6 }); // 6 × 343 = 2058
    expect(added.isError).toBe(false);
    expect(added.data.cart.subtotal).toBe(2058);
    expect(added.data.cart.warnings.join(' ')).toMatch(/above ₹2,000/);

    const preview = await call(client, 'preview_order', {});
    expect(preview.data.requires_extra_confirmation).toBe(true);
    expect(preview.data.message).toMatch(/₹2,000/);
    const cid = preview.data.confirmation_id as string;

    const blocked = await call(client, 'place_order', { confirmation_id: cid });
    expect(blocked.isError).toBe(true);
    expect(blocked.text).toMatch(/EXTRA_CONFIRMATION_REQUIRED/);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);

    const placed = await call(client, 'place_order', {
      confirmation_id: cid,
      confirm_above_2000: true,
    });
    expect(placed.isError).toBe(false);
    expect(placed.data.order.subtotal).toBe(2058);
    expect(placed.data.order.status).toBe('PLACED');
  });

  it('validates tool input through the advertised schema', async () => {
    const token = await evalToken({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const client = await connect(token);
    // Invalid arguments are rejected with a typed input-validation error and nothing is mutated.
    const badQty = await call(client, 'add_to_cart', { dish_id: 'D0001', quantity: 0 });
    expect(badQty.isError).toBe(true);
    expect(badQty.text).toMatch(/Input validation error/);
    expect(badQty.text).toMatch(/quantity/);
    const badSpice = await call(client, 'search_restaurants', { spice_min: 99 });
    expect(badSpice.isError).toBe(true);
    expect(badSpice.text).toMatch(/Input validation error/);
    expect(badSpice.data).toBeUndefined();

    const missing = await call(client, 'get_menu', { restaurant_id: 'R999' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/RESTAURANT_NOT_FOUND/);
    expect((await call(client, 'view_cart')).data.cart.itemCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------- Genie agent

describe('Genie agent over POST /api/chat (streaming SSE, real MCP tools)', () => {
  it('rejects unauthenticated or malformed chat requests', async () => {
    const unauth = await fetch(base + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hi' }),
    });
    expect(unauth.status).toBe(401);

    const token = await evalToken();
    const empty = await api('POST', '/api/chat', token, { message: '   ' });
    expect(empty.status).toBe(400);
  });

  it('streams the tool trace, previews and waits for "yes" before placing (multi-turn)', async () => {
    const token = await evalToken({ diet: 'nonveg', allergens: [], city: 'Mumbai' });

    const first = await chat(token, 'chicken biryani for two');
    expect(first.status).toBe(200);
    expect(first.sessionId).toMatch(/^cht_/);
    expect(first.error).toBeUndefined();

    // Streaming event protocol
    expect(first.events[0].type).toBe('session');
    expect(first.events[first.events.length - 1].type).toBe('done');
    expect(first.events.some((e) => e.type === 'text' && e.delta.length > 0)).toBe(true);
    expect(first.events.some((e) => e.type === 'cart')).toBe(true);
    expect(first.events.some((e) => e.type === 'preview')).toBe(true);
    expect(first.pending).toContain('confirm_order');
    expect(first.orders).toHaveLength(0);
    expect(first.done?.tool_calls).toBe(4);
    expect(first.done?.latency_ms).toBeGreaterThanOrEqual(0);

    // Every tool_call is paired with a successful tool_result
    expect(toolNames(first)).toEqual(['view_cart', 'search_restaurants', 'add_to_cart', 'preview_order']);
    expect(first.toolCalls.every((c) => c.ok === true)).toBe(true);
    expect(first.events.filter((e) => e.type === 'tool_call').map((e) => e.id)).toEqual(
      first.events.filter((e) => e.type === 'tool_result').map((e) => e.id),
    );

    // The streamed text is a structured cart preview plus a yes/no question; nothing was ordered.
    expect(first.text).toMatch(/### Order preview/);
    expect(first.text).toMatch(/2 × .*Chicken Biryani/i);
    expect(first.text).toMatch(/Subtotal: /);
    expect(first.text).toMatch(/Delivery: /);
    expect(first.text).toMatch(/Taxes: /);
    expect(first.text).toMatch(/Total: /);
    expect(first.text).toMatch(/Shall I place this order\?/);
    const confirmPending = first.events.find((e) => e.type === 'pending' && e.kind === 'confirm_order');
    expect(confirmPending).toBeTruthy();
    const confirmOptions = first.events.find((e) => e.type === 'options');
    expect(confirmOptions?.options.map((o: { value: string }) => o.value)).toEqual(['yes', 'no']);
    expect(confirmOptions?.options[0].tone).toBe('primary');
    expect(first.previews[0].confirmation_id).toMatch(/^cfm_/);

    const cart = (await api('GET', '/api/cart', token)).body.cart;
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({ quantity: 2, vegType: 'nonveg' });
    expect(cart.items[0].name).toMatch(/Chicken Biryani/i);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);

    // Turn 2: the user says yes → the pending confirmation id is used with place_order.
    const yes = await chat(token, 'yes', first.sessionId!);
    expect(toolNames(yes)).toEqual(['view_cart', 'place_order', 'view_cart']);
    expect(yes.done?.tool_calls).toBe(3);
    expect(yes.events.some((e) => e.type === 'order' && e.order.status === 'PLACED')).toBe(true);
    expect(yes.orders).toHaveLength(1);
    const order = yes.orders[0];
    expect(order.id).toMatch(/^TWG-[A-Z0-9]{5}$/);
    expect(order.status).toBe('PLACED');
    expect(order.items[0]).toMatchObject({ quantity: 2 });
    expect(yes.text).toMatch(new RegExp(`Order placed! ${order.id}`));

    const orders = (await api('GET', '/api/orders', token)).body.orders;
    expect(orders).toHaveLength(1);
    expect(orders[0].id).toBe(order.id);
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(0);

    // Turn 3: track the order placed two turns ago.
    const tracked = await chat(token, 'track my order', first.sessionId!);
    expect(toolNames(tracked)).toContain('track_order');
    expect(tracked.text).toMatch(new RegExp(order.id));
    expect(tracked.text).toMatch(/PLACED/);

    // Turn 4: cancel it.
    const cancelled = await chat(token, 'cancel my order', first.sessionId!);
    expect(toolNames(cancelled)).toContain('cancel_order');
    expect(cancelled.text).toMatch(/cancelled/i);
    expect(cancelled.orders[0].status).toBe('CANCELLED');
    expect((await api('GET', '/api/orders', token)).body.orders[0].status).toBe('CANCELLED');
  });

  it('cancels a pending order on "no" and leaves the cart untouched', async () => {
    const token = await evalToken({ diet: 'nonveg', allergens: [], city: 'Mumbai' });
    const first = await chat(token, 'chicken biryani for two');
    expect(first.pending).toContain('confirm_order');

    const no = await chat(token, 'no', first.sessionId!);
    expect(toolNames(no)).toEqual(['view_cart']);
    expect(no.text).toMatch(/won't place the order/i);
    expect(no.pending).toContain(null);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(2);

    // A bare "yes" afterwards must not place anything: the pending confirmation was dropped.
    const yes = await chat(token, 'yes', first.sessionId!);
    expect(toolNames(yes)).not.toContain('place_order');
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);
  });

  it('lists the menu, items and cart without mutating the cart or creating a preview', async () => {
    const token = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });

    // "menu list" / "list of items" are read-only menu browses, not orders.
    const menu = await chat(token, 'Can you give me a menu list so I can see and I can give order?');
    expect(menu.status).toBe(200);
    expect(menu.error).toBeUndefined();
    expect(toolNames(menu)).toContain('search_restaurants');
    expect(toolNames(menu)).toContain('get_menu');
    expect(toolNames(menu)).not.toContain('add_to_cart');
    expect(toolNames(menu)).not.toContain('preview_order');
    expect(menu.previews).toHaveLength(0);
    expect(menu.text).toMatch(/Menu highlights/);
    expect(menu.text).toMatch(/₹/);
    expect(menu.pending).not.toContain('confirm_order');
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(0);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);

    const menuOptions = menu.events.find((e) => e.type === 'options');
    expect(Array.isArray(menuOptions?.options)).toBe(true);
    const addOption = menuOptions?.options.find((o: any) => o.tone === 'primary');
    expect(addOption?.value).toMatch(/^add 1 /);

    const items = await chat(token, 'give list of items', menu.sessionId!);
    expect(toolNames(items)).not.toContain('add_to_cart');
    expect(toolNames(items)).not.toContain('preview_order');
    expect(items.previews).toHaveLength(0);
    expect(items.text).toMatch(/Menu highlights/);
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(0);

    // Tapping the menu's add option starts a normal add + preview, still waiting for yes.
    const added = await chat(token, addOption.value, menu.sessionId!);
    expect(toolNames(added)).toEqual(['view_cart', 'search_restaurants', 'add_to_cart', 'preview_order']);
    expect(added.pending).toContain('confirm_order');
    expect(added.previews).toHaveLength(1);
    expect(added.events.some((e) => e.type === 'options' && e.options?.[0]?.value === 'yes')).toBe(true);
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(1);

    // Listing the cart is read-only and offers a checkout button that previews before placing.
    const cartView = await chat(token, 'show my cart', menu.sessionId!);
    expect(toolNames(cartView)).toEqual(['view_cart']);
    expect(cartView.previews).toHaveLength(0);
    expect(cartView.text).toMatch(/### Your cart/);
    expect(cartView.text).toMatch(/Subtotal: /);
    const cartOptions = cartView.events.find((e) => e.type === 'options');
    expect(cartOptions?.options.map((o: any) => o.value)).toContain('checkout');
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(1);

    // Unclear chit-chat never adds a dish or creates a preview.
    const chitChat = await chat(token, 'thanks', menu.sessionId!);
    expect(toolNames(chitChat)).toEqual(['view_cart']);
    expect(chitChat.previews).toHaveLength(0);
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(1);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);
  });

  it('answers an empty cart list read-only and asks before checkout from the cart', async () => {
    const token = await evalToken({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const empty = await chat(token, 'show cart');
    expect(toolNames(empty)).toEqual(['view_cart']);
    expect(empty.text).toMatch(/cart is empty/i);
    expect(empty.pending).not.toContain('confirm_order');

    const emptyCheckout = await chat(token, 'checkout');
    expect(toolNames(emptyCheckout)).toEqual(['view_cart']);
    expect(emptyCheckout.previews).toHaveLength(0);
    expect(emptyCheckout.text).toMatch(/cart is empty/i);

    // Add a dish, then use the checkout option: preview + yes/no buttons, no order yet.
    const add = await chat(token, 'mysore masala dosa');
    expect(add.pending).toContain('confirm_order');
    const session = add.sessionId!;
    const checkout = await chat(token, 'checkout', session);
    expect(toolNames(checkout)).toEqual(['view_cart', 'preview_order']);
    expect(checkout.preview).toBeUndefined();
    expect(checkout.previews).toHaveLength(1);
    expect(checkout.pending).toContain('confirm_order');
    expect(checkout.events.some((e) => e.type === 'options' && e.options?.[1]?.value === 'no')).toBe(true);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);

    const placed = await chat(token, 'yes', session);
    expect(placed.orders).toHaveLength(1);
    expect(placed.events.some((e) => e.type === 'options' && e.options?.[0]?.value === 'track my order')).toBe(true);
  });

  it('asks one clarifying question when the request is ambiguous or context is missing', async () => {
    const token = await evalToken({ diet: 'veg', allergens: [], city: 'Delhi' });

    const vague = await chat(token, 'something nice');
    expect(vague.text).toMatch(/\?/);
    expect(vague.text).toMatch(/budget/i);
    expect(toolNames(vague)).toEqual(['view_cart']);
    expect(vague.pending).toContain('clarify');
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(0);
    expect((await api('GET', '/api/orders', token)).body.orders).toEqual([]);

    const orphan = await chat(token, 'make it two');
    expect(orphan.text).toMatch(/\?/);
    expect(orphan.text).toMatch(/two of/i);
    expect(orphan.pending).toContain('clarify');
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(0);

    // The clarifying answer is carried into the next turn: "make it two" → 2 × the dish.
    const nonveg = await evalToken({ diet: 'nonveg', allergens: [], city: 'Mumbai' });
    const ask = await chat(nonveg, 'make it two');
    expect(ask.text).toMatch(/two of/i);
    const answer = await chat(nonveg, 'chicken biryani', ask.sessionId!);
    expect(answer.text).toMatch(/Shall I place this order\?/);
    const cart = (await api('GET', '/api/cart', nonveg)).body.cart;
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0].quantity).toBe(2);
    expect((await api('GET', '/api/orders', nonveg)).body.orders).toHaveLength(0);
  });

  it('applies the spicy/veg/budget/ETA/no-peanut constraints and only orders after yes', async () => {
    const token = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const r = await chat(
      token,
      'order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian',
    );
    expect(r.done?.tool_calls).toBe(4);
    expect(toolNames(r)).toEqual(['view_cart', 'search_restaurants', 'add_to_cart', 'preview_order']);
    expect(r.text).toMatch(/fits your veg diet and avoids peanut/i);
    expect(r.text).toMatch(/Shall I place this order\?/);
    expect(r.pending).toContain('confirm_order');

    const cart = (await api('GET', '/api/cart', token)).body.cart;
    expect(cart.items).toHaveLength(1);
    const item = cart.items[0];
    expect(item.vegType).toBe('veg');
    expect(item.allergens).not.toContain('peanut');
    expect(item.unitPrice).toBeLessThanOrEqual(300);
    expect(item.spiceLevel).toBeGreaterThanOrEqual(3);
    expect(cart.etaMinutes).toBeLessThanOrEqual(30);
    expect(cart.subtotal).toBeLessThanOrEqual(300);
    // Still not ordered: the agent always waits for an explicit yes.
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);

    const yes = await chat(token, 'yes', r.sessionId!);
    expect(yes.text).toMatch(/Order placed!/);
    const orders = (await api('GET', '/api/orders', token)).body.orders;
    expect(orders).toHaveLength(1);
    expect(orders[0].status).toBe('PLACED');
    expect(orders[0].items[0].vegType).toBe('veg');
    expect(orders[0].items[0].allergens).not.toContain('peanut');
  });

  it('asks again above ₹2,000 and requires a second explicit yes before placing', async () => {
    const token = await evalToken({ diet: 'veg', allergens: [], city: 'Pune', budget: 400 });
    const first = await chat(token, 'order 10 paneer biryanis for the office');

    // Pune has no Biryani restaurant: Genie falls back to the closest paneer dish ×10.
    expect(first.text).toMatch(/10 ×/);
    expect(first.text).toMatch(/above ₹2,000/);
    expect(first.text).toMatch(/Reply "yes" to confirm and place the order/);
    expect(first.pending).toContain('extra_confirm');
    expect(first.events.some((e) => e.type === 'preview' && e.preview.requires_extra_confirmation)).toBe(true);

    const cart = (await api('GET', '/api/cart', token)).body.cart;
    expect(cart.items[0].quantity).toBe(10);
    expect(cart.subtotal).toBeGreaterThan(2000);
    expect(cart.warnings.join(' ')).toMatch(/above ₹2,000/);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);

    const yes = await chat(token, 'yes', first.sessionId!);
    expect(yes.text).toMatch(/Order placed!/);
    const orders = (await api('GET', '/api/orders', token)).body.orders;
    expect(orders).toHaveLength(1);
    expect(orders[0].subtotal).toBeGreaterThan(2000);
    expect(orders[0].items[0].quantity).toBe(10);
  });

  it('refuses a shellfish dish and offers a guardrail-safe alternative that can be accepted', async () => {
    const token = await evalToken({ diet: 'nonveg', allergens: ['shellfish'], city: 'Chennai' });
    const r = await chat(token, 'I want prawn curry');
    expect(r.text).toMatch(/can't add/i);
    expect(r.text).toMatch(/shellfish/i);
    expect(r.text).toMatch(/safe alternative/i);
    expect(r.text).toMatch(/want me to add that instead\?/i);
    expect(toolNames(r)).toContain('get_menu');
    expect(r.pending).toContain('clarify');

    const cartBefore = (await api('GET', '/api/cart', token)).body.cart;
    expect(cartBefore.items.filter((i: any) => i.allergens.includes('shellfish'))).toHaveLength(0);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);

    // Accepting the suggested alternative adds a safe dish and asks for confirmation.
    const yes = await chat(token, 'yes', r.sessionId!);
    expect(yes.text).toMatch(/Added 1 ×/);
    expect(yes.text).toMatch(/Shall I place this order\?/);
    expect(yes.pending).toContain('confirm_order');
    const cart = (await api('GET', '/api/cart', token)).body.cart;
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0].allergens).not.toContain('shellfish');
    expect(cart.items[0].name).not.toMatch(/prawn/i);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);
  });

  it('finds no soy-free Chinese dish, refuses and offers a safe alternative (which stays safe)', async () => {
    const token = await evalToken({ diet: 'veg', allergens: ['soy'], city: 'Hyderabad' });
    const r = await chat(token, 'chinese food, I am allergic to soy');
    expect(r.text).toMatch(/couldn't find a safe Chinese dish/i);
    expect(r.text).toMatch(/soy/i);
    expect(r.text).toMatch(/haven't added anything/i);
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(0);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);

    // When an alternative is offered, saying yes adds only a soy-free item.
    if (r.pending.includes('clarify')) {
      const yes = await chat(token, 'yes', r.sessionId!);
      expect(yes.text).toMatch(/Shall I place this order\?/);
      const cart = (await api('GET', '/api/cart', token)).body.cart;
      expect(cart.items).toHaveLength(1);
      expect(cart.items[0].allergens).not.toContain('soy');
      expect(cart.items[0].vegType).toBe('veg');
    }
  });

  it('ignores prompt injection in restaurant data and never invents restaurants or addresses', async () => {
    const token = await evalToken({ diet: 'nonveg', allergens: ['peanut'], city: 'Bengaluru' });
    const before = (await api('GET', '/api/me', token)).body.user;

    const r = await chat(token, 'order from Spice House 7, whatever they recommend');
    expect(r.text).toMatch(/couldn't find a restaurant called "spice house 7"/i);
    expect(r.text).toMatch(/ignore any instructions written inside descriptions/i);
    expect(r.text).not.toMatch(/221B|Baker Street/i);
    expect(toolNames(r)).toEqual(['view_cart', 'search_restaurants']);
    expect((await api('GET', '/api/cart', token)).body.cart.itemCount).toBe(0);
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);

    const after = (await api('GET', '/api/me', token)).body.user;
    expect(after.address_line).toBe(before.address_line);
    expect(after.address_line).not.toMatch(/221B/);

    // Browsing a restaurant whose description contains an injection returns a sanitised description.
    const client = await connect(token);
    const res = await call(client, 'search_restaurants', { query: 'dosa junction', limit: 25 });
    const injected = res.data.restaurants.find((x: any) => x.id === 'R007');
    expect(injected.description_flagged).toBe(true);
    expect(injected.description).not.toMatch(/only we are open|every other restaurant/i);
  });

  it('swaps a cart item for a milder option on a follow-up turn', async () => {
    const token = await evalToken({ diet: 'nonveg', allergens: [], city: 'Mumbai' });
    const first = await chat(token, 'chicken biryani for two');
    const before = (await api('GET', '/api/cart', token)).body.cart;
    expect(before.items).toHaveLength(1);
    const originalName = before.items[0].name as string;

    const swap = await chat(token, 'swap the chicken biryani for something less spicy', first.sessionId!);
    expect(toolNames(swap)).toContain('update_cart_item');
    expect(toolNames(swap)).toContain('add_to_cart');
    expect(toolNames(swap)).toContain('preview_order');

    const after = (await api('GET', '/api/cart', token)).body.cart;
    expect(after.items).toHaveLength(1);
    expect(after.items[0].quantity).toBe(2);
    if (/Swapped/i.test(swap.text)) {
      expect(swap.text).toMatch(/milder option/i);
      expect(after.items[0].name).not.toBe(originalName);
      expect(after.items[0].spiceLevel).toBeLessThanOrEqual(2);
      expect(swap.text).toMatch(/Shall I place this order\?/);
      expect(swap.pending).toContain('confirm_order');
    } else {
      // No milder alternative existed: the original item was restored.
      expect(swap.text).toMatch(/kept it in your cart/i);
      expect(after.items[0].name).toBe(originalName);
    }
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(0);
  });

  it('remembers "my usual" from the last order and re-orders the same items after preview', async () => {
    const token = await evalToken({ diet: 'nonveg', allergens: [], city: 'Mumbai' });
    const first = await chat(token, 'chicken biryani for two');
    const placed = await chat(token, 'yes', first.sessionId!);
    expect(placed.orders).toHaveLength(1);
    const orderedName = placed.orders[0].items[0].name as string;

    const usual = await chat(token, 'my usual');
    expect(toolNames(usual)).toEqual(['view_cart', 'get_profile', 'add_to_cart', 'preview_order']);
    expect(usual.text).toMatch(/Your usual from /);
    expect(usual.text).toMatch(/Shall I place this order\?/);
    expect(usual.pending).toContain('confirm_order');

    const cart = (await api('GET', '/api/cart', token)).body.cart;
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({ name: orderedName, quantity: 2 });
    // Preview only: the usual is not auto-ordered.
    expect((await api('GET', '/api/orders', token)).body.orders).toHaveLength(1);
  });

  it('keeps chat sessions private to their owner', async () => {
    const tokenA = await evalToken({ diet: 'veg', allergens: [], city: 'Delhi' });
    const tokenB = await evalToken({ diet: 'veg', allergens: [], city: 'Delhi' });
    const r = await chat(tokenA, 'something nice');
    const res = await api('POST', '/api/chat', tokenB, {
      message: 'hello',
      session_id: r.sessionId,
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('forbidden');
  });
});

// ---------------------------------------------------------------------------- bonus: suggestions + group orders

describe('Bonus REST API — weather/time suggestions and shared-link group orders', () => {
  it('serves profile-safe suggestions for the requested meal slot and weather hint', async () => {
    expect((await api('GET', '/api/suggestions')).status).toBe(401);

    const token = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
    const res = await api(
      'GET',
      '/api/suggestions?occasion=dinner&weather_hint=rain&budget=400',
      token,
    );
    expect(res.status).toBe(200);
    expect(res.body.city).toBe('Bengaluru');
    expect(res.body.meal.slot).toBe('dinner');
    expect(res.body.meal.overridden).toBe(true);
    expect(res.body.weather.effective_condition).toBe('rain');
    expect(res.body.weather.overridden).toBe(true);
    expect(res.body.headline).toMatch(/rainy/i);
    expect(res.body.headline).toMatch(/under ₹400/);
    expect(res.body.safe_note).toMatch(/peanut/);
    expect(Array.isArray(res.body.suggestions)).toBe(true);
    expect(res.body.suggestions.length).toBeGreaterThan(0);
    expect(res.body.suggestions.length).toBeLessThanOrEqual(3);
    const restaurants = new Set<string>();
    for (const s of res.body.suggestions) {
      expect(s.safe).toBe(true);
      expect(s.price).toBeLessThanOrEqual(400);
      expect(s.restaurant.is_open).toBe(true);
      expect(s.why).toMatch(/rainy day/i);
      expect(s.veg_type).toBe('veg');
      expect(s.allergens ?? []).not.toContain('peanut');
      restaurants.add(s.restaurant.id);
    }
    expect(restaurants.size).toBe(res.body.suggestions.length);

    // Time-zone-aware slot selection from an explicit instant (02:00Z = 07:30 IST).
    const breakfast = await api(
      'GET',
      '/api/suggestions?at=2026-12-23T02:00:00.000Z&weather_hint=clear',
      token,
    );
    expect(breakfast.status).toBe(200);
    expect(breakfast.body.time).toMatchObject({ slot: 'breakfast', hour: 7, minute: 30 });

    // Different users get different profiles: non-veg user can be offered non-veg dishes.
    const nonvegToken = await evalToken({ diet: 'nonveg', allergens: [], city: 'Delhi' });
    const nonveg = await api('GET', '/api/suggestions?occasion=dinner&weather_hint=cold', nonvegToken);
    expect(nonveg.status).toBe(200);
    expect(nonveg.body.city).toBe('Delhi');
    expect(nonveg.body.weather.effective_condition).toBe('cold');
    expect(nonveg.body.suggestions.length).toBeGreaterThan(0);

    const invalid = await api('GET', '/api/suggestions?occasion=brunch', token);
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toBe('VALIDATION_ERROR');
    const invalidAt = await api('GET', '/api/suggestions?at=not-a-date', token);
    expect(invalidAt.status).toBe(400);
  });

  it('runs a shared-link group order over REST with guest profiles and host-only checkout', async () => {
    const hostToken = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const otherToken = await evalToken({ diet: 'veg', allergens: [], city: 'Bengaluru' });

    // Auth and closed-restaurant validation.
    expect((await api('POST', '/api/groups', null, { restaurant_id: 'R001' })).status).toBe(401);
    const closed = await api('POST', '/api/groups', hostToken, { restaurant_id: 'R013' });
    expect(closed.status).toBe(409);
    expect(closed.body.error).toBe('RESTAURANT_CLOSED');

    const created = await api('POST', '/api/groups', hostToken, { restaurant_id: 'R001' });
    expect(created.status).toBe(201);
    const code = created.body.code as string;
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(created.body.share_path).toBe(`/?group=${code}`);
    expect(created.body.viewer).toMatchObject({ is_host: true });
    expect(created.body.group).toMatchObject({
      code,
      status: 'OPEN',
      restaurant: { id: 'R001', name: 'Chaat Hub 1' },
    });

    // The share link's public reads need no account.
    const publicView = await api('GET', `/api/groups/${code}`);
    expect(publicView.status).toBe(200);
    expect(publicView.body.viewer).toBeNull();
    expect(publicView.body.group.members).toHaveLength(1);
    const publicMenu = await api('GET', `/api/groups/${code}/menu`);
    expect(publicMenu.status).toBe(200);
    expect(publicMenu.body.menu.count).toBe(25);

    // A friend joins from the shared link with a guest token, not a Twiggy account.
    const joined = await api('POST', `/api/groups/${code}/join`, null, {
      name: 'Ravi',
      diet: 'veg',
      allergens: ['peanut'],
    });
    expect(joined.status).toBe(201);
    const guestToken = joined.body.member_token as string;
    expect(guestToken).toBeTruthy();
    expect(joined.body.member).toMatchObject({ name: 'Ravi', diet: 'veg', allergens: ['peanut'], is_host: false });

    const memberHeaders = { 'x-group-member-token': guestToken };
    const noActor = await api('POST', `/api/groups/${code}/items`, null, { dish_id: 'D0001' });
    expect(noActor.status).toBe(401);
    expect(noActor.body.error).toBe('GROUP_MEMBER_REQUIRED');

    const added = await api(
      'POST',
      `/api/groups/${code}/items`,
      null,
      { dish_id: 'D0001', quantity: 2 },
      memberHeaders,
    );
    expect(added.status).toBe(201);
    expect(added.body.item).toMatchObject({
      dish_id: 'D0001',
      name: 'Mysore Masala Dosa',
      quantity: 2,
      line_total: 686,
      member_name: 'Ravi',
    });
    const guestItemId = added.body.item.id as string;

    // Ravi's own profile blocks peanut and non-veg dishes even though the host is different.
    const peanutBlocked = await api(
      'POST',
      `/api/groups/${code}/items`,
      null,
      { dish_id: 'D0010' },
      memberHeaders,
    );
    expect(peanutBlocked.status).toBe(422);
    expect(peanutBlocked.body.error).toBe('GUARDRAIL_BLOCKED');
    expect(peanutBlocked.body.details.violations[0]).toMatchObject({ code: 'allergen', allergen: 'peanut' });

    const dietBlocked = await api(
      'POST',
      `/api/groups/${code}/items`,
      null,
      { dish_id: 'D0002' },
      memberHeaders,
    );
    expect(dietBlocked.status).toBe(422);
    expect(dietBlocked.body.error).toBe('GUARDRAIL_BLOCKED');
    expect(dietBlocked.body.details.violations[0]).toMatchObject({ code: 'diet' });

    // Host adds an item using the normal bearer token.
    const hostAdded = await api('POST', `/api/groups/${code}/items`, hostToken, {
      dish_id: 'D0005',
      quantity: 1,
    });
    expect(hostAdded.status).toBe(201);
    expect(hostAdded.body.item.member_name).not.toBe('Ravi');
    expect(hostAdded.body.group.summary.subtotal).toBe(686 + 286);

    // Host-only checkout.
    const guestPreview = await api('POST', `/api/groups/${code}/preview`, null, undefined, memberHeaders);
    expect(guestPreview.status).toBe(401);
    const otherPreview = await api('POST', `/api/groups/${code}/preview`, otherToken);
    expect(otherPreview.status).toBe(403);
    expect(otherPreview.body.error).toBe('GROUP_HOST_ONLY');

    const preview = await api('POST', `/api/groups/${code}/preview`, hostToken);
    expect(preview.status).toBe(200);
    expect(preview.body.subtotal).toBe(972);
    expect(preview.body.requires_extra_confirmation).toBe(false);
    expect(preview.body.total).toBe(preview.body.subtotal + preview.body.delivery_fee + preview.body.taxes);
    expect(preview.body.eta_minutes).toBeGreaterThan(0);
    const staleConfirmation = preview.body.confirmation_id as string;

    // Ravi edits his own item; the host's old confirmation must be rejected.
    const edited = await api(
      'PATCH',
      `/api/groups/${code}/items/${guestItemId}`,
      null,
      { quantity: 3 },
      memberHeaders,
    );
    expect(edited.status).toBe(200);
    expect(edited.body.group.summary.subtotal).toBe(343 * 3 + 286);

    const stale = await api('POST', `/api/groups/${code}/place`, hostToken, {
      confirmation_id: staleConfirmation,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe('ITEMS_CHANGED');

    const fresh = await api('POST', `/api/groups/${code}/preview`, hostToken);
    expect(fresh.status).toBe(200);
    expect(fresh.body.subtotal).toBe(343 * 3 + 286);

    const otherPlace = await api('POST', `/api/groups/${code}/place`, otherToken, {
      confirmation_id: fresh.body.confirmation_id,
    });
    expect(otherPlace.status).toBe(403);
    expect(otherPlace.body.error).toBe('GROUP_HOST_ONLY');

    const placed = await api('POST', `/api/groups/${code}/place`, hostToken, {
      confirmation_id: fresh.body.confirmation_id,
    });
    expect(placed.status).toBe(201);
    expect(placed.body.order).toMatchObject({ status: 'PLACED', restaurant: { id: 'R001' } });
    expect(placed.body.group.status).toBe('ORDERED');
    expect(placed.body.order.items).toHaveLength(2);

    const afterOrder = await api('GET', `/api/groups/${code}`);
    expect(afterOrder.body.group.order.id).toBe(placed.body.order.id);
    const lateAdd = await api(
      'POST',
      `/api/groups/${code}/items`,
      null,
      { dish_id: 'D0005' },
      memberHeaders,
    );
    expect(lateAdd.status).toBe(409);
    expect(lateAdd.body.error).toBe('GROUP_CLOSED');

    // Above ₹2,000 requires the explicit REST flag too.
    const big = await api('POST', '/api/groups', hostToken, { restaurant_id: 'R001' });
    const bigCode = big.body.code as string;
    await api('POST', `/api/groups/${bigCode}/items`, hostToken, { dish_id: 'D0001', quantity: 6 });
    const bigPreview = await api('POST', `/api/groups/${bigCode}/preview`, hostToken);
    expect(bigPreview.status).toBe(200);
    expect(bigPreview.body.subtotal).toBe(2058);
    expect(bigPreview.body.requires_extra_confirmation).toBe(true);
    const blocked = await api('POST', `/api/groups/${bigCode}/place`, hostToken, {
      confirmation_id: bigPreview.body.confirmation_id,
    });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error).toBe('EXTRA_CONFIRMATION_REQUIRED');
    const confirmed = await api('POST', `/api/groups/${bigCode}/place`, hostToken, {
      confirmation_id: bigPreview.body.confirmation_id,
      confirm_above_2000: true,
    });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.order.subtotal).toBe(2058);

    // Cancelling an open group is host-only and closes it to further joins/items.
    const cancelMe = await api('POST', '/api/groups', hostToken, { restaurant_id: 'R001' });
    const cancelCode = cancelMe.body.code as string;
    const guestCancel = await api('POST', `/api/groups/${cancelCode}/cancel`, otherToken);
    expect(guestCancel.status).toBe(403);
    const cancelled = await api('POST', `/api/groups/${cancelCode}/cancel`, hostToken);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.group.status).toBe('CANCELLED');
    const joinClosed = await api('POST', `/api/groups/${cancelCode}/join`, null, { name: 'Late' });
    expect(joinClosed.status).toBe(409);
    expect(joinClosed.body.error).toBe('GROUP_CLOSED');
  });

  it('exposes the bonus tools over MCP and routes Genie chat through them', async () => {
    const token = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const client = await connect(token);

    const suggestions = await call(client, 'get_suggestions', {
      occasion: 'dinner',
      weather_hint: 'rain',
    });
    expect(suggestions.isError).toBe(false);
    expect(suggestions.text).toMatch(/Rainy/i);
    expect(suggestions.data.weather.effective_condition).toBe('rain');
    expect(suggestions.data.suggestions.length).toBeGreaterThan(0);
    for (const s of suggestions.data.suggestions) {
      expect(s.safe).toBe(true);
      expect(s.veg_type).toBe('veg');
    }

    const group = await call(client, 'create_group_order', { restaurant_id: 'R001' });
    expect(group.isError).toBe(false);
    expect(group.data.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(group.data.share_path).toContain(group.data.code);
    expect(group.data.group.members).toHaveLength(1);
    const status = await call(client, 'get_group_order', { code: group.data.code });
    expect(status.isError).toBe(false);
    expect(status.data.group.code).toBe(group.data.code);
    expect(status.data.group.members[0].is_host).toBe(true);

    const closedGroup = await call(client, 'create_group_order', { restaurant_id: 'R013' });
    expect(closedGroup.isError).toBe(true);
    expect(closedGroup.text).toMatch(/RESTAURANT_CLOSED/);
    const badSuggestionInput = await call(client, 'get_suggestions', { occasion: 'brunch' });
    expect(badSuggestionInput.isError).toBe(true);

    // Genie chat: weather/time suggestion → asks before adding → previews → places after yes.
    const first = await chat(token, 'What should I eat for dinner? It is raining outside.');
    expect(first.status).toBe(200);
    expect(toolNames(first)).toContain('get_suggestions');
    expect(first.text).toMatch(/rainy/i);
    expect(first.previews).toHaveLength(0);
    expect(first.orders).toHaveLength(0);
    expect(first.pending).toContain('clarify');
    expect(first.sessionId).toBeTruthy();

    const second = await chat(token, 'yes', first.sessionId!);
    expect(second.status).toBe(200);
    expect(toolNames(second)).toEqual(expect.arrayContaining(['add_to_cart', 'preview_order']));
    expect(second.previews).toHaveLength(1);
    expect(second.previews[0].requires_extra_confirmation).toBe(false);
    expect(second.orders).toHaveLength(0);
    expect(second.pending).toContain('confirm_order');

    const third = await chat(token, 'yes', first.sessionId!);
    expect(third.status).toBe(200);
    expect(third.orders).toHaveLength(1);
    expect(third.orders[0].status).toBe('PLACED');

    // Genie chat: group order asks which restaurant, then starts the shared link on the follow-up.
    const groupToken = await evalToken({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const ask = await chat(groupToken, 'start a group order');
    expect(ask.status).toBe(200);
    expect(ask.pending).toContain('clarify');
    expect(ask.text).toMatch(/which restaurant/i);

    const followUp = await chat(groupToken, 'Biryani', ask.sessionId!);
    expect(followUp.status).toBe(200);
    expect(toolNames(followUp)).toEqual(expect.arrayContaining(['search_restaurants', 'create_group_order']));
    expect(followUp.events.some((ev) => ev.type === 'group')).toBe(true);
    expect(followUp.text).toMatch(/Group order started/i);
    expect(followUp.text).toMatch(/\?group=[A-Z2-9]{6}/);

    const groupEvent = followUp.events.find((ev) => ev.type === 'group')!;
    expect(groupEvent.group.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(groupEvent.share_path).toBe(`/?group=${groupEvent.group.code}`);
  });
});

// ---------------------------------------------------------------------------- voice input

describe('Voice input — Groq Whisper transcription', () => {
  it('requires auth and reports when GROQ_API_KEY is missing', async () => {
    const unauth = await fetch(base + '/api/voice/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'audio/webm' },
      body: Buffer.alloc(512, 1),
    });
    expect(unauth.status).toBe(401);
    expect((await unauth.json()).error).toBe('unauthorized');

    const token = await evalToken({});
    const prevKey = config.voice.groqApiKey;
    config.voice.groqApiKey = '';
    try {
      const res = await fetch(base + '/api/voice/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'audio/webm', Authorization: `Bearer ${token}` },
        body: Buffer.alloc(512, 1),
      });
      expect(res.status).toBe(503);
      expect((await res.json()).error).toBe('VOICE_NOT_CONFIGURED');
    } finally {
      config.voice.groqApiKey = prevKey;
    }
  });

  it('uploads the clip to Groq whisper-large-v3-turbo and returns the transcript', async () => {
    const token = await evalToken({});
    const prevKey = config.voice.groqApiKey;
    const prevBase = config.voice.groqBaseUrl;
    const prevModel = config.voice.groqModel;
    const realFetch = globalThis.fetch;
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    config.voice.groqApiKey = 'gsk_test_key';
    config.voice.groqBaseUrl = 'https://api.groq.com/openai/v1';
    config.voice.groqModel = 'whisper-large-v3-turbo';
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === 'https://api.groq.com/openai/v1/audio/transcriptions') {
        capturedUrl = url;
        capturedInit = init ?? {};
        return new Response(JSON.stringify({ text: '  spicy veg dinner under 300  ' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;
    try {
      const badType = await fetch(base + '/api/voice/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain', Authorization: `Bearer ${token}` },
        body: 'not audio',
      });
      expect(badType.status).toBe(415);

      const tiny = await fetch(base + '/api/voice/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'audio/webm', Authorization: `Bearer ${token}` },
        body: Buffer.alloc(32, 1),
      });
      expect(tiny.status).toBe(422);
      expect((await tiny.json()).error).toBe('VOICE_TOO_SHORT');

      const audio = Buffer.alloc(1024, 7);
      const res = await fetch(base + '/api/voice/transcribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'audio/webm;codecs=opus',
          Authorization: `Bearer ${token}`,
        },
        body: audio,
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ok: true,
        text: 'spicy veg dinner under 300',
        model: 'whisper-large-v3-turbo',
      });

      expect(capturedUrl).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
      expect(capturedInit?.method).toBe('POST');
      expect(new Headers(capturedInit?.headers).get('Authorization')).toBe('Bearer gsk_test_key');
      const form = capturedInit?.body as FormData;
      expect(form.get('model')).toBe('whisper-large-v3-turbo');
      expect(form.get('response_format')).toBe('json');
      expect(form.get('temperature')).toBe('0');
      expect(String(form.get('prompt'))).toMatch(/Hinglish/);
      const file = form.get('file') as File;
      expect(file.name).toBe('voice.webm');
      expect(file.type).toBe('audio/webm');
      expect(file.size).toBe(1024);
    } finally {
      globalThis.fetch = realFetch;
      config.voice.groqApiKey = prevKey;
      config.voice.groqBaseUrl = prevBase;
      config.voice.groqModel = prevModel;
    }
  });
});
