// Debug helper: node scripts/chat-once.mjs '<profile json>' '<message>' [sessionId] [token]
const base = process.env.BASE_URL ?? 'http://localhost:8080';
function parseProfile(arg) {
  if (!arg) return { diet: 'veg', allergens: [], city: 'Bengaluru' };
  if (arg.trim().startsWith('{')) return JSON.parse(arg);
  const out = {};
  for (const part of arg.split(',')) {
    const [k, v] = part.split('=');
    if (k === 'allergens') out.allergens = v ? v.split('+').filter(Boolean) : [];
    else if (k === 'budget') out.budget = Number(v);
    else out[k] = v;
  }
  return out;
}
const profile = parseProfile(process.argv[2]);
const message = process.argv[3] ?? 'hello';
let sessionId = process.argv[4] || undefined;
let token = process.argv[5];

if (!token) {
  const r = await fetch(base + '/api/eval/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  token = (await r.json()).token;
}

const res = await fetch(base + '/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  body: JSON.stringify({ message, session_id: sessionId }),
});
const reader = res.body.getReader();
const decoder = new TextDecoder();
let buf = '';
let text = '';
while (true) {
  const { value, done } = await reader.read();
  if (done) break;
  buf += decoder.decode(value, { stream: true });
  let idx;
  while ((idx = buf.indexOf('\n\n')) !== -1) {
    const frame = buf.slice(0, idx);
    buf = buf.slice(idx + 2);
    const line = frame.split('\n').find((l) => l.startsWith('data: '));
    if (!line) continue;
    const ev = JSON.parse(line.slice(6));
    if (ev.type === 'text') text += ev.delta;
    else if (ev.type === 'tool_call') console.log(`  -> ${ev.name} ${JSON.stringify(ev.arguments)}`);
    else if (ev.type === 'tool_result') console.log(`  <- ${ev.name} ${ev.ok ? 'ok' : 'ERR'} ${ev.summary}`);
    else if (ev.type === 'session') { sessionId = ev.session_id; console.log('session', sessionId); }
    else if (ev.type === 'done') console.log(`done tool_calls=${ev.tool_calls} latency=${ev.latency_ms}ms`);
    else if (ev.type === 'error') console.log('ERROR', ev.message);
  }
}
console.log('--- reply ---\n' + text);
if (process.argv[4] === 'print') console.log('TOKEN', token, 'SESSION', sessionId);
