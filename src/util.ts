import crypto from 'node:crypto';
import type { Allergen } from './types.js';
import { ALLERGENS, CITIES } from './types.js';

export function haversineKm(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Delivery ETA = food prep time + travel time.
 * Bikes average ~27 km/h in city traffic; add a 4 minute pickup/handoff buffer.
 */
export function travelMinutes(distanceKm: number): number {
  return Math.ceil(distanceKm * 2.2) + 4;
}

export function deliveryFee(priceBand: number): number {
  return 19 + 5 * Math.max(1, Math.min(4, priceBand));
}

export function taxesFor(subtotal: number): number {
  return Math.round(subtotal * 0.05);
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
}

export function orderId(): string {
  const n = crypto.randomInt(0, 36 ** 5).toString(36).toUpperCase().padStart(5, '0');
  return `TWG-${n}`;
}

/** Short, easy-to-read share code for group orders (no 0/O/1/I ambiguity). */
export function groupCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += alphabet[crypto.randomInt(alphabet.length)];
  return out;
}

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9₹\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PLURAL_FIXES: Array<[RegExp, string]> = [
  [/\bbiryanis\b/g, 'biryani'],
  [/\bdosas\b/g, 'dosa'],
  [/\bcurries\b/g, 'curry'],
  [/\bnoodles\b/g, 'noodle'],
  [/\bdesserts\b/g, 'dessert'],
  [/\bthalis\b/g, 'thali'],
];

export function singularize(text: string): string {
  let out = text;
  for (const [re, replacement] of PLURAL_FIXES) out = out.replace(re, replacement);
  return out;
}

export function baseDishName(name: string): string {
  return name.replace(/\s*\((Regular|Special|Combo|Large)\)\s*$/i, '').trim();
}

export function toPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function formatRupees(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function isAllergen(value: string): value is Allergen {
  return (ALLERGENS as readonly string[]).includes(value);
}

export function parseAllergens(raw: unknown): Allergen[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((v): v is Allergen => typeof v === 'string' && isAllergen(v)))];
}

export function cityInfo(city: string) {
  return CITIES[city] ?? CITIES.Bengaluru;
}

export function hashCart(parts: {
  restaurantId: string | null;
  items: Array<{ dishId: string; quantity: number }>;
  subtotal: number;
}): string {
  const canonical = JSON.stringify({
    r: parts.restaurantId,
    i: [...parts.items]
      .map((i) => [i.dishId, i.quantity] as const)
      .sort((a, b) => a[0].localeCompare(b[0])),
    s: parts.subtotal,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
