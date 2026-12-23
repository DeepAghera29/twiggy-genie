// Quick end-to-end smoke test against a running server.
// Usage: node scripts/smoke.mjs [baseUrl]
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const base = process.argv[2] ?? 'http://localhost:8080';

async function json(path, options = {}) {
  const res = await fetch(base + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(base + '/api/health');
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server did not start');
}

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('ok  :', msg);
  }
}

await waitForServer();

const tokenRes = await json('/api/eval/token', {
  method: 'POST',
  body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
});
assert(tokenRes.status === 201 && tokenRes.body.token, 'eval token created');
const token = tokenRes.body.token;

const transport = new StreamableHTTPClientTransport(new URL('/mcp', base), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
});
const client = new Client({ name: 'smoke', version: '1.0.0' });
await client.connect(transport);

const tools = await client.listTools();
const names = tools.tools.map((t) => t.name);
for (const required of [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
]) {
  assert(names.includes(required), `tool ${required} exposed`);
}
for (const bonus of [
  'get_suggestions',
  'create_group_order',
  'get_group_order',
  'update_cart_item',
  'clear_cart',
  'get_profile',
]) {
  assert(names.includes(bonus), `bonus tool ${bonus} exposed`);
}
assert(tools.tools.every((t) => t.outputSchema), 'every tool has an output schema');

const search = await client.callTool({
  name: 'search_restaurants',
  arguments: { veg: true, max_price: 300, max_eta_minutes: 30, spice_min: 3 },
});
assert(!search.isError && search.structuredContent.count > 0, 'search_restaurants returns results');
const best = search.structuredContent.restaurants.find((r) => r.best_dish)?.best_dish;
assert(best && best.price <= 300 && best.eta_minutes <= 30, 'best dish respects price and ETA filters');

const menu = await client.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R001' } });
assert(!menu.isError && menu.structuredContent.count === 25, 'get_menu R001 returns 25 dishes');

// Guardrail: find a peanut dish and try to add it.
const peanutDish = menu.structuredContent.dishes.find((d) => d.allergens.includes('peanut'));
if (peanutDish) {
  const blocked = await client.callTool({
    name: 'add_to_cart',
    arguments: { dish_id: peanutDish.id },
  });
  assert(blocked.isError && /GUARDRAIL_BLOCKED/.test(blocked.content[0].text), 'peanut dish blocked in code');
}

const add = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: best.id } });
assert(!add.isError && add.structuredContent.cart.itemCount === 1, 'add_to_cart works');

const noConfirm = await client.callTool({
  name: 'place_order',
  arguments: { confirmation_id: 'cfm_fake' },
});
assert(noConfirm.isError, 'place_order rejects a fake confirmation id');

const preview = await client.callTool({ name: 'preview_order', arguments: {} });
assert(!preview.isError && preview.structuredContent.confirmation_id, 'preview_order returns confirmation id');
const cid = preview.structuredContent.confirmation_id;

const placed = await client.callTool({ name: 'place_order', arguments: { confirmation_id: cid } });
assert(!placed.isError && placed.structuredContent.order.status === 'PLACED', 'place_order succeeds with confirmation');
const orderId = placed.structuredContent.order.id;

const reuse = await client.callTool({ name: 'place_order', arguments: { confirmation_id: cid } });
assert(reuse.isError, 'confirmation id is single-use');

const track = await client.callTool({ name: 'track_order', arguments: { order_id: orderId } });
assert(!track.isError && track.structuredContent.order.id === orderId, 'track_order works');

const cancel = await client.callTool({ name: 'cancel_order', arguments: { order_id: orderId } });
assert(!cancel.isError && cancel.structuredContent.order.status === 'CANCELLED', 'cancel_order works');

// Cross-user isolation: another token must not see the first user's order.
const other = await json('/api/eval/token', {
  method: 'POST',
  body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Delhi' }),
});
const otherTransport = new StreamableHTTPClientTransport(new URL('/mcp', base), {
  requestInit: { headers: { Authorization: `Bearer ${other.body.token}` } },
});
const otherClient = new Client({ name: 'smoke2', version: '1.0.0' });
await otherClient.connect(otherTransport);
const stolen = await otherClient.callTool({ name: 'track_order', arguments: { order_id: orderId } });
assert(stolen.isError, 'another user cannot track the order');
await otherClient.close();

// Unauthenticated MCP request must be 401.
const unauth = await fetch(base + '/mcp', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
});
assert(unauth.status === 401, 'MCP endpoint requires a bearer token');

// ---- Bonus: time-of-day + weather suggestions over REST ----
const sugRes = await json('/api/suggestions?occasion=dinner&weather_hint=rain', {
  headers: { Authorization: `Bearer ${token}` },
});
assert(
  sugRes.status === 200 &&
    sugRes.body.weather?.effective_condition === 'rain' &&
    sugRes.body.suggestions?.length > 0,
  'REST /api/suggestions returns weather-aware picks',
);
assert(
  sugRes.body.suggestions.every((s) => s.safe && s.veg_type !== 'nonveg'),
  'suggestions respect the caller diet and allergens',
);
const badSug = await json('/api/suggestions?occasion=brunch', {
  headers: { Authorization: `Bearer ${token}` },
});
assert(badSug.status === 400, 'invalid suggestion occasion is rejected');

// ---- Bonus: MCP suggestion + shared-link group tools ----
const mcpSug = await client.callTool({
  name: 'get_suggestions',
  arguments: { occasion: 'dinner', weather_hint: 'rain' },
});
assert(
  !mcpSug.isError && mcpSug.structuredContent.suggestions.length > 0,
  'MCP get_suggestions works',
);
const mcpGroup = await client.callTool({
  name: 'create_group_order',
  arguments: { restaurant_id: 'R001' },
});
assert(
  !mcpGroup.isError && /^[A-Z2-9]{6}$/.test(mcpGroup.structuredContent.code),
  'MCP create_group_order returns a share code',
);
const mcpGroupView = await client.callTool({
  name: 'get_group_order',
  arguments: { code: mcpGroup.structuredContent.code },
});
assert(
  !mcpGroupView.isError && mcpGroupView.structuredContent.group.code === mcpGroup.structuredContent.code,
  'MCP get_group_order reads the group order',
);

// ---- Bonus: shared-link group order over REST with guest profiles and host-only checkout ----
const created = await json('/api/groups', {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify({ restaurant_id: 'R001' }),
});
assert(created.status === 201 && created.body.code, 'host starts a group order');
const groupCode = created.body.code;
assert(created.body.share_path === `/?group=${groupCode}`, 'group order returns a share link');

const joined = await json(`/api/groups/${groupCode}/join`, {
  method: 'POST',
  body: JSON.stringify({ name: 'Ravi', diet: 'veg', allergens: ['peanut'] }),
});
assert(joined.status === 201 && joined.body.member_token, 'friend joins from the shared link as a guest');
const guestHeaders = { 'x-group-member-token': joined.body.member_token };
const guestAdd = await json(`/api/groups/${groupCode}/items`, {
  method: 'POST',
  headers: guestHeaders,
  body: JSON.stringify({ dish_id: 'D0001', quantity: 2 }),
});
assert(guestAdd.status === 201 && guestAdd.body.item.member_name === 'Ravi', 'guest adds their own dish');
const guestItemId = guestAdd.body.item.id;
const guestBlocked = await json(`/api/groups/${groupCode}/items`, {
  method: 'POST',
  headers: guestHeaders,
  body: JSON.stringify({ dish_id: 'D0010' }),
});
assert(
  guestBlocked.status === 422 && guestBlocked.body.error === 'GUARDRAIL_BLOCKED',
  "guest's own allergen blocks a peanut dish",
);
const guestPreview = await json(`/api/groups/${groupCode}/preview`, { method: 'POST' });
assert(guestPreview.status === 401, 'guests cannot preview the group order');
const hostAdd = await json(`/api/groups/${groupCode}/items`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify({ dish_id: 'D0005' }),
});
assert(hostAdd.status === 201, 'host adds their own dish to the shared cart');

const stalePreview = await json(`/api/groups/${groupCode}/preview`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
});
assert(stalePreview.status === 200 && stalePreview.body.confirmation_id, 'host previews the combined group cart');
const guestEdit = await json(`/api/groups/${groupCode}/items/${guestItemId}`, {
  method: 'PATCH',
  headers: guestHeaders,
  body: JSON.stringify({ quantity: 1 }),
});
assert(guestEdit.status === 200, 'guest edits their own item');
const stalePlace = await json(`/api/groups/${groupCode}/place`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify({ confirmation_id: stalePreview.body.confirmation_id }),
});
assert(stalePlace.status === 409 && stalePlace.body.error === 'ITEMS_CHANGED', 'confirmation is bound to the shared cart');
const freshPreview = await json(`/api/groups/${groupCode}/preview`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
});
const groupPlaced = await json(`/api/groups/${groupCode}/place`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify({ confirmation_id: freshPreview.body.confirmation_id }),
});
assert(
  groupPlaced.status === 201 &&
    groupPlaced.body.order.status === 'PLACED' &&
    groupPlaced.body.group.status === 'ORDERED' &&
    groupPlaced.body.order.items.length === 2,
  'host places the group order after re-previewing',
);
const groupTrack = await json(`/api/orders/${groupPlaced.body.order.id}`, {
  headers: { Authorization: `Bearer ${token}` },
});
assert(
  groupTrack.status === 200 && groupTrack.body.order.id === groupPlaced.body.order.id,
  'placed group order appears in the host order tracking',
);
const groupReplay = await json(`/api/groups/${groupCode}/place`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify({ confirmation_id: freshPreview.body.confirmation_id }),
});
assert(groupReplay.status >= 400, 'group confirmation id cannot be reused after placing');

await client.close();
console.log(process.exitCode ? 'SMOKE FAILED' : 'SMOKE PASSED');
