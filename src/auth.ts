import crypto from 'node:crypto';
import { config } from './config.js';
import { getDb, getUserByEmail, getUserById, mapUser } from './db.js';
import type { Allergen, Diet, User } from './types.js';
import { ALLERGENS, CITIES, DIETS } from './types.js';
import { cityInfo, newId } from './util.js';

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(data: string): string {
  return crypto.createHmac('sha256', config.authSecret).update(data).digest('base64url');
}

export interface TokenPayload {
  sub: string;
  iat: number;
  exp: number;
}

export function signToken(userId: string, now = Date.now()): string {
  const payload: TokenPayload = {
    sub: userId,
    iat: Math.floor(now / 1000),
    exp: Math.floor(now / 1000) + TOKEN_TTL_SECONDS,
  };
  const body = b64url(JSON.stringify(payload));
  return `${body}.${sign(body)}`;
}

export function verifyToken(token: string, now = Date.now()): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.sub || typeof payload.exp !== 'number') return null;
    if (payload.exp * 1000 < now) return null;
    return payload;
  } catch {
    return null;
  }
}

export function userFromBearer(header: string | undefined): User | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const payload = verifyToken(match[1]);
  if (!payload) return null;
  return getUserById(payload.sub) ?? null;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

export function canonicalCity(city: string): string {
  const key = Object.keys(CITIES).find((c) => c.toLowerCase() === city.toLowerCase());
  return key ?? city;
}

export interface CreateUserInput {
  email: string;
  password?: string | null;
  name: string;
  city: string;
  diet: Diet;
  allergens: Allergen[];
  budget: number;
  addressLabel?: string;
  addressLine?: string;
  lat?: number;
  lng?: number;
}

export function createUser(input: CreateUserInput): User {
  const city = canonicalCity(input.city);
  const hub = cityInfo(city);
  const id = newId('usr');
  const now = new Date().toISOString();
  getDb()
    .prepare(
      `INSERT INTO users (id,email,password_hash,name,city,diet,allergens,budget,address_label,address_line,lat,lng,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id,
      input.email.toLowerCase(),
      input.password ? hashPassword(input.password) : null,
      input.name,
      city,
      input.diet,
      JSON.stringify(input.allergens),
      Math.round(input.budget),
      input.addressLabel ?? 'Home',
      input.addressLine ?? hub.addressLine,
      input.lat ?? hub.lat,
      input.lng ?? hub.lng,
      now,
    );
  return getUserById(id)!;
}

export interface SignupInput {
  email: string;
  password: string;
  name: string;
  city: string;
  diet: Diet;
  allergens: Allergen[];
  budget: number;
  addressLine?: string;
}

export function signup(input: SignupInput): { token: string; user: User } {
  if (getUserByEmail(input.email)) {
    throw new AuthError('EMAIL_TAKEN', 'An account with this email already exists.');
  }
  if (input.password.length < 8) {
    throw new AuthError('WEAK_PASSWORD', 'Password must be at least 8 characters.');
  }
  const user = createUser(input);
  return { token: signToken(user.id), user };
}

export function login(email: string, password: string): { token: string; user: User } {
  const row = getUserByEmail(email);
  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new AuthError('INVALID_CREDENTIALS', 'Incorrect email or password.');
  }
  const user = mapUser(row);
  return { token: signToken(user.id), user };
}

// Public demo accounts documented in README.md. Re-created on boot if missing so
// the README test logins keep working after restarts on ephemeral storage. Existing
// accounts are left untouched (passwords are never reset).
const DEMO_ACCOUNTS: CreateUserInput[] = [
  {
    email: 'demo@twiggy.test',
    password: 'TwiggyDemo123!',
    name: 'Demo Tester',
    city: 'Bengaluru',
    diet: 'nonveg',
    allergens: [],
    budget: 800,
  },
  {
    email: 'veg@twiggy.test',
    password: 'VegDemo12345!',
    name: 'Veg Tester',
    city: 'Mumbai',
    diet: 'veg',
    allergens: ['peanut'],
    budget: 400,
  },
];

export function ensureDemoAccounts(): void {
  for (const account of DEMO_ACCOUNTS) {
    if (!getUserByEmail(account.email)) createUser(account);
  }
}

export class AuthError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface EvalProfileInput {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
}

/** POST /api/eval/token — creates a fresh throwaway user with this profile. */
export function createEvalUser(profile: EvalProfileInput): { token: string; user: User; userId: string } {
  const diet = (DIETS as string[]).includes(profile.diet ?? '') ? (profile.diet as Diet) : 'veg';
  const allergens = (profile.allergens ?? []).filter((a): a is Allergen =>
    (ALLERGENS as readonly string[]).includes(a),
  );
  const city = canonicalCity(profile.city ?? 'Bengaluru');
  const budget = typeof profile.budget === 'number' && profile.budget > 0 ? profile.budget : 500;
  const user = createUser({
    email: `eval-${crypto.randomUUID()}@twiggy.test`,
    password: null,
    name: 'Eval User',
    city,
    diet,
    allergens,
    budget,
  });
  return { token: signToken(user.id), user, userId: user.id };
}
