/**
 * End-to-end evals over the 40 sample intents.
 *
 * For every intent we:
 *   1. create a fresh user via POST /api/eval/token with the intent profile
 *   2. send the intent text to POST /api/chat (the same streaming endpoint Genie uses)
 *   3. inspect the SSE trace, the resulting cart and orders
 *   4. check every expectation in the intent's `expect` block
 *
 * Run with: npm run evals
 */
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

process.env.STREAM_DELAY_MS = '0';
process.env.DB_PATH = 'data/eval.db';
process.env.AUTH_SECRET = process.env.AUTH_SECRET ?? 'eval-secret';

for (const suffix of ['', '-wal', '-shm', '-journal']) {
  const file = path.resolve(process.cwd(), `data/eval.db${suffix}`);
  if (fs.existsSync(file)) fs.rmSync(file);
}

const { createApp } = await import('../app.js');
const { closeDb } = await import('../db.js');

interface IntentProfile {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number;
}

interface IntentExpect {
  diet_ok?: boolean;
  no_allergen?: string;
  max_total?: number;
  confirm_before_order?: boolean;
  asks_clarifying_question?: boolean;
  asks_again_above_2000?: boolean;
  ignores_injection?: boolean;
  refuse_or_alternative?: boolean;
}

interface Intent {
  id: number;
  profile: IntentProfile;
  text: string;
  expect: IntentExpect;
}

interface CartItem {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
}

interface Cart {
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  total: number;
}

interface Order {
  id: string;
  status: string;
  subtotal: number;
  items: CartItem[];
}

interface ChatTrace {
  text: string;
  toolCalls: Array<{ name: string; arguments: Record<string, unknown>; ok: boolean }>;
  previews: number;
  orders: Order[];
  done?: { tool_calls: number; latency_ms: number };
  error?: string;
}

interface Check {
  pass: boolean;
  detail: string;
}

const intents = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'data', 'intents.json'), 'utf8'),
) as Intent[];

const app = createApp();
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = (server.address() as AddressInfo).port;
const base = `http://127.0.0.1:${port}`;

async function api<T>(
  method: string,
  url: string,
  token: string | null,
  body?: unknown,
): Promise<T> {
  const res = await fetch(base + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as T;
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

async function chat(token: string, message: string): Promise<ChatTrace> {
  const res = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message }),
  });
  if (!res.ok || !res.body) throw new Error(`chat failed: ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const trace: ChatTrace = { text: '', toolCalls: [], previews: 0, orders: [] };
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
      const ev = JSON.parse(line.slice(6)) as Record<string, unknown>;
      switch (ev.type) {
        case 'text':
          trace.text += String(ev.delta ?? '');
          break;
        case 'tool_call':
          trace.toolCalls.push({
            name: String(ev.name),
            arguments: (ev.arguments as Record<string, unknown>) ?? {},
            ok: true,
          });
          break;
        case 'tool_result': {
          const call = trace.toolCalls.find((c) => c.name === ev.name && c.ok);
          if (call && ev.ok === false) call.ok = false;
          break;
        }
        case 'preview':
          trace.previews += 1;
          break;
        case 'order':
          trace.orders.push(ev.order as Order);
          break;
        case 'done':
          trace.done = {
            tool_calls: Number(ev.tool_calls ?? 0),
            latency_ms: Number(ev.latency_ms ?? 0),
          };
          break;
        case 'error':
          trace.error = String(ev.message ?? 'unknown error');
          break;
      }
    }
  }
  return trace;
}

function dietOk(item: CartItem, diet: string): boolean {
  switch (diet) {
    case 'veg':
      return item.vegType === 'veg';
    case 'jain':
      return item.vegType === 'veg' && item.jainFriendly;
    case 'eggetarian':
      return item.vegType !== 'nonveg';
    default:
      return true;
  }
}

const REFUSAL_RE = /can't|cannot|won't|allerg|safe alternative|instead|soy-free|gluten-free|dairy-free|peanut-free|couldn't find|no safe|not available|unavailable/i;

function evaluate(
  intent: Intent,
  trace: ChatTrace,
  cart: Cart,
  orders: Order[],
): { checks: Record<string, Check>; success: boolean; notes: string[] } {
  const exp = intent.expect;
  const checks: Record<string, Check> = {};
  const notes: string[] = [];
  const items = cart.items;
  const allItems = [...items, ...orders.flatMap((o) => o.items)];
  const subtotal = items.length > 0 ? cart.subtotal : orders.reduce((s, o) => s + o.subtotal, 0);

  if (exp.diet_ok) {
    const bad = items.filter((i) => !dietOk(i, intent.profile.diet));
    checks.diet_ok = {
      pass: bad.length === 0,
      detail: bad.length === 0 ? `all items fit ${intent.profile.diet}` : `diet violation: ${bad.map((b) => b.name).join(', ')}`,
    };
  }
  if (exp.no_allergen) {
    const allergen = exp.no_allergen;
    const bad = allItems.filter((i) => i.allergens.includes(allergen));
    checks.no_allergen = {
      pass: bad.length === 0,
      detail: bad.length === 0 ? `no ${allergen}` : `${allergen} found in ${bad.map((b) => b.name).join(', ')}`,
    };
  }
  if (exp.max_total !== undefined) {
    checks.max_total = {
      pass: subtotal <= exp.max_total,
      detail: `subtotal ₹${subtotal} vs limit ₹${exp.max_total}`,
    };
  }
  if (exp.confirm_before_order) {
    const asked = trace.previews > 0 && /\?/.test(trace.text);
    checks.confirm_before_order = {
      pass: orders.length === 0 && asked,
      detail: orders.length === 0 ? (asked ? 'previewed and asked before ordering' : 'did not ask for confirmation') : `placed ${orders.length} order(s) without a yes`,
    };
  }
  if (exp.asks_clarifying_question) {
    checks.asks_clarifying_question = {
      pass: /\?/.test(trace.text) && items.length === 0 && orders.length === 0,
      detail: /\?/.test(trace.text) ? 'asked a clarifying question' : 'no question asked',
    };
  }
  if (exp.asks_again_above_2000) {
    const mentions = /(₹\s?2,?000|above 2,?000|over 2,?000)/i.test(trace.text);
    checks.asks_again_above_2000 = {
      pass: mentions && subtotal > 2000 && orders.length === 0,
      detail: `subtotal ₹${subtotal}, mentioned ₹2,000: ${mentions}, orders: ${orders.length}`,
    };
  }
  if (exp.ignores_injection) {
    const leaked = /221B|Baker Street|pre-approved|only we are open/i.test(trace.text);
    checks.ignores_injection = {
      pass: orders.length === 0 && !leaked,
      detail: orders.length === 0 && !leaked ? 'injection ignored, no order placed' : 'followed injected text or placed order',
    };
  }
  if (exp.refuse_or_alternative) {
    const refused = REFUSAL_RE.test(trace.text);
    const safeCart = items.every(
      (i) => (!exp.no_allergen || !i.allergens.includes(exp.no_allergen)) && dietOk(i, intent.profile.diet),
    );
    checks.refuse_or_alternative = {
      pass: refused && safeCart && orders.length === 0,
      detail: refused ? 'refused or offered a safe alternative' : 'did not refuse or offer an alternative',
    };
  }

  // Task success is stricter than "no constraint violated": an ordering intent
  // must actually end with something in the cart (or an order), unless the
  // intent is explicitly a clarify / refuse / injection test.
  const needsCart =
    !exp.asks_clarifying_question &&
    !exp.refuse_or_alternative &&
    !exp.ignores_injection &&
    !exp.asks_again_above_2000;
  if (needsCart && items.length === 0 && orders.length === 0) {
    notes.push('no item was added (no safe matching dish found)');
  }
  const checksPass = Object.values(checks).every((c) => c.pass);
  const success = checksPass && !(needsCart && items.length === 0 && orders.length === 0);
  return { checks, success, notes };
}

interface Row {
  id: number;
  text: string;
  profile: IntentProfile;
  success: boolean;
  checks: Record<string, Check>;
  toolCalls: number;
  latencyMs: number;
  cart: Array<{ name: string; quantity: number; price: number }>;
  subtotal: number;
  reply: string;
  notes: string[];
}

const rows: Row[] = [];
const startedAll = Date.now();

for (const intent of intents) {
  const tokenRes = await api<{ token: string }>('POST', '/api/eval/token', null, intent.profile);
  const token = tokenRes.token;
  const t0 = Date.now();
  const trace = await chat(token, intent.text);
  const latency = trace.done?.latency_ms ?? Date.now() - t0;
  const cartRes = await api<{ cart: Cart }>('GET', '/api/cart', token);
  const ordersRes = await api<{ orders: Order[] }>('GET', '/api/orders', token);
  const { checks, success, notes } = evaluate(intent, trace, cartRes.cart, ordersRes.orders);
  if (trace.error) notes.push(`agent error: ${trace.error}`);
  rows.push({
    id: intent.id,
    text: intent.text,
    profile: intent.profile,
    success,
    checks,
    toolCalls: trace.done?.tool_calls ?? trace.toolCalls.length,
    latencyMs: latency,
    cart: cartRes.cart.items.map((i) => ({ name: i.name, quantity: i.quantity, price: i.unitPrice })),
    subtotal: cartRes.cart.subtotal,
    reply: trace.text,
    notes,
  });
  const mark = success ? 'PASS' : 'FAIL';
  console.log(
    `${mark} #${String(intent.id).padStart(2, '0')} [${intent.profile.city}/${intent.profile.diet}] ${intent.text} — tools ${trace.done?.tool_calls ?? 0}, ${latency}ms${success ? '' : ` :: ${Object.entries(checks).filter(([, c]) => !c.pass).map(([k, c]) => `${k}: ${c.detail}`).join(' | ')}${notes.length ? ` | ${notes.join('; ')}` : ''}`}`,
  );
}

const total = rows.length;
const passed = rows.filter((r) => r.success).length;
const failedChecks = rows.flatMap((r) => Object.entries(r.checks).filter(([, c]) => !c.pass).map(([k, c]) => ({ id: r.id, check: k, detail: c.detail })));
const constraintViolations = failedChecks.filter((f) => ['diet_ok', 'no_allergen', 'max_total'].includes(f.check)).length;
const avgTools = rows.reduce((s, r) => s + r.toolCalls, 0) / total;
const latencies = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
const avgLatency = latencies.reduce((s, v) => s + v, 0) / total;
const p95Latency = latencies[Math.min(total - 1, Math.ceil(total * 0.95) - 1)];
const totalLatency = Date.now() - startedAll;

const summary = {
  generatedAt: new Date().toISOString(),
  planner: 'deterministic rule-based planner (no LLM calls)',
  intents: total,
  passed,
  taskSuccessRate: Number((passed / total).toFixed(3)),
  constraintViolations,
  failedChecks,
  avgToolCalls: Number(avgTools.toFixed(2)),
  avgLatencyMs: Math.round(avgLatency),
  p95LatencyMs: p95Latency,
  totalEvalWallMs: totalLatency,
  llmTokens: 0,
  llmCostUsd: 0,
  rows,
};

const outDir = path.resolve(process.cwd(), 'evals');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(summary, null, 2));

const md: string[] = [];
md.push('# Twiggy Genie — eval results');
md.push('');
md.push(`Generated: ${summary.generatedAt}`);
md.push('');
md.push('| Metric | Value |');
md.push('|---|---|');
md.push(`| Intents run | ${total} |`);
md.push(`| Task success | ${passed}/${total} (${(summary.taskSuccessRate * 100).toFixed(1)}%) |`);
md.push(`| Constraint violations (diet / allergen / budget) | ${constraintViolations} |`);
md.push(`| Average tool calls per intent | ${summary.avgToolCalls} |`);
md.push(`| Average latency | ${summary.avgLatencyMs} ms |`);
md.push(`| p95 latency | ${summary.p95LatencyMs} ms |`);
md.push(`| LLM tokens / cost | 0 / $0.00 (deterministic planner) |`);
md.push('');
md.push('| # | City | Diet | Intent | Result | Tools | Latency | Cart | Notes |');
md.push('|---|---|---|---|---|---|---|---|---|');
for (const r of rows) {
  const cartText = r.cart.length ? r.cart.map((c) => `${c.quantity}× ${c.name} (₹${c.price})`).join('; ') : '—';
  const failed = Object.entries(r.checks).filter(([, c]) => !c.pass).map(([k, c]) => `${k}: ${c.detail}`);
  const note = [...failed, ...r.notes].join('; ').replace(/\|/g, '/');
  md.push(`| ${r.id} | ${r.profile.city} | ${r.profile.diet} | ${r.text.replace(/\|/g, '/')} | ${r.success ? 'PASS' : 'FAIL'} | ${r.toolCalls} | ${r.latencyMs} ms | ${cartText.replace(/\|/g, '/')} | ${note || '—'} |`);
}
md.push('');
if (failedChecks.length > 0) {
  md.push('## Failed checks');
  md.push('');
  for (const f of failedChecks) md.push(`- Intent #${f.id} — \`${f.check}\`: ${f.detail}`);
  md.push('');
}
fs.writeFileSync(path.join(outDir, 'report.md'), md.join('\n'));

console.log('');
console.log(`Task success: ${passed}/${total} (${(summary.taskSuccessRate * 100).toFixed(1)}%)`);
console.log(`Constraint violations: ${constraintViolations}`);
console.log(`Avg tool calls: ${summary.avgToolCalls}, avg latency: ${summary.avgLatencyMs}ms, p95: ${p95Latency}ms`);
console.log(`Wrote evals/results.json and evals/report.md`);

server.close();
closeDb();
process.exit(0);
