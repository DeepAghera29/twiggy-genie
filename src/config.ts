import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';

// Prefer IPv4 for outbound calls (Groq voice, Open-Meteo weather). On dual-stack
// hosts where IPv6 is advertised but not routable, Node's fetch can otherwise
// spend its connect timeout on an unreachable IPv6 address and fail.
dns.setDefaultResultOrder('ipv4first');

function loadDotEnv(file = '.env'): void {
  const full = path.resolve(process.cwd(), file);
  if (!fs.existsSync(full)) return;
  for (const raw of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadDotEnv();

export const config = {
  port: Number(process.env.PORT ?? 8080),
  publicBaseUrl: process.env.PUBLIC_BASE_URL ?? `http://localhost:${process.env.PORT ?? 8080}`,
  authSecret: process.env.AUTH_SECRET ?? 'dev-only-change-me',
  dbPath: process.env.DB_PATH ?? 'data/twiggy.db',
  orderStageMs: Number(process.env.ORDER_STAGE_MS ?? 4000),
  streamDelayMs: Number(process.env.STREAM_DELAY_MS ?? 8),
  weatherEnabled: !['0', 'false', 'off', 'no'].includes((process.env.WEATHER_ENABLED ?? 'true').toLowerCase()),
  weatherTtlMs: Number(process.env.WEATHER_TTL_MS ?? 10 * 60 * 1000),
  weatherTimeoutMs: Number(process.env.WEATHER_TIMEOUT_MS ?? 2500),
  llm: {
    baseUrl: process.env.LLM_BASE_URL ?? '',
    apiKey: process.env.LLM_API_KEY ?? '',
    model: process.env.LLM_MODEL ?? '',
  },
  voice: {
    groqApiKey: process.env.GROQ_API_KEY ?? '',
    groqBaseUrl: process.env.GROQ_API_BASE_URL ?? 'https://api.groq.com/openai/v1',
    groqModel: process.env.GROQ_STT_MODEL ?? 'whisper-large-v3-turbo',
    timeoutMs: Number(process.env.VOICE_TIMEOUT_MS ?? 20000),
  },
  isTest: process.env.NODE_ENV === 'test',
};
