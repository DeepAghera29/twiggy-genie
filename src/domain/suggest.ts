import { config } from '../config.js';
import { searchRestaurants } from './commerce.js';
import { CITIES, type User } from '../types.js';
import { baseDishName, formatRupees, normalizeText } from '../util.js';

// ============================================================================ time of day

export type MealSlot = 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'late_night';

export interface TimeSlotInfo {
  slot: MealSlot;
  label: string;
  greeting: string;
  emoji: string;
  tagline: string;
  hour: number;
  minute: number;
  is_late_night: boolean;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** Wall-clock time in India (IST) regardless of the server timezone. */
export function istParts(now = new Date()): { hour: number; minute: number; month: number; day: number } {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return {
    hour: ist.getUTCHours(),
    minute: ist.getUTCMinutes(),
    month: ist.getUTCMonth() + 1,
    day: ist.getUTCDate(),
  };
}

export function slotForHour(hour: number): MealSlot {
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 16 && hour < 19) return 'snack';
  if (hour >= 19 && hour < 23) return 'dinner';
  return 'late_night';
}

const SLOT_META: Record<MealSlot, { label: string; emoji: string; tagline: string }> = {
  breakfast: {
    label: 'Breakfast',
    emoji: '🌅',
    tagline: 'Start the day with something hot and light.',
  },
  lunch: {
    label: 'Lunch',
    emoji: '☀️',
    tagline: 'A proper midday plate to power through the afternoon.',
  },
  snack: {
    label: 'Evening snacks',
    emoji: '🌆',
    tagline: 'Something to share while the evening rolls in.',
  },
  dinner: {
    label: 'Dinner',
    emoji: '🌙',
    tagline: 'A satisfying dinner that still fits your profile.',
  },
  late_night: {
    label: 'Late-night cravings',
    emoji: '🌃',
    tagline: 'Quick, easy bites for when the kitchen is still awake.',
  },
};

export function timeSlot(now = new Date()): TimeSlotInfo {
  const { hour, minute } = istParts(now);
  const slot = slotForHour(hour);
  const meta = SLOT_META[slot];
  const greeting =
    hour >= 5 && hour < 12
      ? 'Good morning'
      : hour >= 12 && hour < 17
        ? 'Good afternoon'
        : hour >= 17 && hour < 21
          ? 'Good evening'
          : 'Hello, night owl';
  return {
    slot,
    label: meta.label,
    greeting,
    emoji: meta.emoji,
    tagline: meta.tagline,
    hour,
    minute,
    is_late_night: slot === 'late_night',
  };
}

// ============================================================================ weather

export type WeatherCondition =
  | 'clear'
  | 'cloudy'
  | 'rain'
  | 'drizzle'
  | 'thunderstorm'
  | 'fog'
  | 'snow'
  | 'hot'
  | 'cold';

export type WeatherHint = 'rain' | 'hot' | 'cold' | 'clear' | 'cloudy';

export interface WeatherSnapshot {
  condition: WeatherCondition;
  label: string;
  emoji: string;
  temp_c: number;
  description: string;
  source: 'live' | 'simulated';
  city: string;
  fetched_at: string;
  advice: string;
}

const WEATHER_META: Record<
  WeatherCondition,
  { label: string; emoji: string; advice: string; phrase: string }
> = {
  clear: {
    label: 'Clear skies',
    emoji: '☀️',
    advice: 'Pleasant weather — a good time to try something new.',
    phrase: 'A fresh pick for clear skies',
  },
  cloudy: {
    label: 'Cloudy',
    emoji: '☁️',
    advice: 'Cloudy and easy — go for something comforting.',
    phrase: 'Cosy and comforting under a cloudy sky',
  },
  rain: {
    label: 'Rainy',
    emoji: '🌧️',
    advice: 'Rainy day — comfort food that travels well and arrives hot.',
    phrase: 'Hot and comforting for a rainy day',
  },
  drizzle: {
    label: 'Light drizzle',
    emoji: '🌦️',
    advice: 'A light drizzle is in the air — warm snacks hit the spot.',
    phrase: 'Warm and snacky for a drizzly day',
  },
  thunderstorm: {
    label: 'Thunderstorms',
    emoji: '⛈️',
    advice: 'Stormy out there — pick something hearty that holds up in transit.',
    phrase: 'Hearty comfort food for a stormy day',
  },
  fog: {
    label: 'Foggy',
    emoji: '🌫️',
    advice: 'Foggy and cool — a hot plate sounds right.',
    phrase: 'Warm and cosy for a foggy day',
  },
  snow: {
    label: 'Snowy',
    emoji: '❄️',
    advice: 'Cold outside — go for something warming.',
    phrase: 'Warming food for a cold day',
  },
  hot: {
    label: 'Hot & sunny',
    emoji: '🥵',
    advice: 'Hot out — keep it light and cooling.',
    phrase: 'Light and cooling for a hot day',
  },
  cold: {
    label: 'Chilly',
    emoji: '🧣',
    advice: 'Chilly out — something warm and filling will help.',
    phrase: 'Warm and hearty for a chilly day',
  },
};

/** WMO weather code → condition, with temperature nudging clear/cloudy into hot/cold. */
export function weatherFromCode(code: number, tempC: number): WeatherCondition {
  let base: WeatherCondition;
  if (code === 0) base = 'clear';
  else if (code === 1 || code === 2) base = 'cloudy';
  else if (code === 3) base = 'cloudy';
  else if (code === 45 || code === 48) base = 'fog';
  else if (code >= 51 && code <= 57) base = 'drizzle';
  else if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) base = 'rain';
  else if ((code >= 71 && code <= 77) || code === 85 || code === 86) base = 'snow';
  else if (code >= 95) base = 'thunderstorm';
  else base = 'cloudy';

  if (base === 'clear' || base === 'cloudy') {
    if (tempC >= 35) return 'hot';
    if (tempC <= 13) return 'cold';
  }
  return base;
}

const HINT_CONDITION: Record<WeatherHint, WeatherCondition> = {
  rain: 'rain',
  hot: 'hot',
  cold: 'cold',
  clear: 'clear',
  cloudy: 'cloudy',
};

function weatherPoolKey(condition: WeatherCondition): 'rain' | 'hot' | 'cold' | 'cloudy' | 'clear' {
  if (condition === 'rain' || condition === 'drizzle' || condition === 'thunderstorm') return 'rain';
  if (condition === 'hot') return 'hot';
  if (condition === 'cold' || condition === 'snow') return 'cold';
  if (condition === 'fog' || condition === 'cloudy') return 'cloudy';
  return 'clear';
}

function cityFromName(cityName: string) {
  const key = Object.keys(CITIES).find((c) => c.toLowerCase() === cityName.toLowerCase());
  return CITIES[key ?? cityName] ?? CITIES.Bengaluru;
}

function snapshot(
  condition: WeatherCondition,
  tempC: number,
  city: string,
  source: 'live' | 'simulated',
  description: string,
  fetchedAt: string,
): WeatherSnapshot {
  const meta = WEATHER_META[condition];
  return {
    condition,
    label: meta.label,
    emoji: meta.emoji,
    temp_c: Math.round(tempC * 10) / 10,
    description,
    source,
    city,
    fetched_at: fetchedAt,
    advice: meta.advice,
  };
}

/**
 * Deterministic seasonal estimate used when live weather is unavailable (offline, or
 * WEATHER_ENABLED=false in tests). Stable for a given city + 3-day window so the UI
 * does not flicker between requests.
 */
export function simulatedWeather(cityName: string, now = new Date()): WeatherSnapshot {
  const city = cityFromName(cityName);
  const { month, day, hour } = istParts(now);
  const seed = [...city.name].reduce((a, c) => a + c.charCodeAt(0), 0) + month * 31 + Math.floor(day / 3) * 7;
  const weighted: Array<{ condition: WeatherCondition; temp: number; weight: number }> = [];

  if (month >= 6 && month <= 9) {
    const wet = ['Mumbai', 'Pune', 'Chennai', 'Hyderabad', 'Bengaluru'].includes(city.name);
    if (wet) {
      weighted.push(
        { condition: 'rain', temp: 26 + (seed % 3), weight: 6 },
        { condition: 'drizzle', temp: 27, weight: 3 },
        { condition: 'cloudy', temp: 29, weight: 2 },
        { condition: 'clear', temp: 31, weight: 1 },
      );
    } else {
      weighted.push(
        { condition: 'cloudy', temp: 31 + (seed % 3), weight: 3 },
        { condition: 'drizzle', temp: 30, weight: 3 },
        { condition: 'rain', temp: 28, weight: 2 },
        { condition: 'clear', temp: 34, weight: 2 },
      );
    }
  } else if (month >= 4 && month <= 5) {
    weighted.push(
      { condition: 'hot', temp: 35 + (seed % 4), weight: 5 },
      { condition: 'clear', temp: 33, weight: 3 },
      { condition: 'cloudy', temp: 31, weight: 2 },
    );
  } else if (month === 12 || month === 1) {
    const north = ['Delhi', 'Pune'].includes(city.name);
    if (north) {
      weighted.push(
        { condition: 'cold', temp: 11 + (seed % 4), weight: 4 },
        { condition: 'fog', temp: 12, weight: 3 },
        { condition: 'clear', temp: 17, weight: 3 },
      );
    } else {
      weighted.push(
        { condition: 'clear', temp: 24 + (seed % 3), weight: 4 },
        { condition: 'cloudy', temp: 26, weight: 3 },
        { condition: 'cold', temp: 15, weight: 1 },
      );
    }
  } else {
    weighted.push(
      { condition: 'clear', temp: 28 + (seed % 4), weight: 4 },
      { condition: 'cloudy', temp: 29, weight: 3 },
      { condition: 'hot', temp: 34, weight: 1 },
      { condition: 'drizzle', temp: 27, weight: 1 },
    );
  }

  const total = weighted.reduce((n, w) => n + w.weight, 0);
  let ticket = seed % total;
  let chosen = weighted[0];
  for (const option of weighted) {
    if (ticket < option.weight) {
      chosen = option;
      break;
    }
    ticket -= option.weight;
  }
  const temp = chosen.temp - (hour < 6 || hour >= 21 ? 3 : 0);
  return snapshot(
    chosen.condition,
    temp,
    city.name,
    'simulated',
    `Seasonal estimate for ${city.name} (live weather feed unavailable)`,
    now.toISOString(),
  );
}

const weatherCache = new Map<string, { at: number; snap: WeatherSnapshot }>();

export function resetWeatherCache(): void {
  weatherCache.clear();
}

async function fetchLiveWeather(
  cityName: string,
  now: Date,
): Promise<WeatherSnapshot | null> {
  const city = cityFromName(cityName);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.weatherTimeoutMs);
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lng}` +
      '&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&timezone=Asia%2FKolkata';
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
    };
    const temp = body.current?.temperature_2m;
    const code = body.current?.weather_code;
    if (typeof temp !== 'number' || typeof code !== 'number') return null;
    const condition = weatherFromCode(code, temp);
    return snapshot(
      condition,
      temp,
      city.name,
      'live',
      `Live weather for ${city.name} (Open-Meteo, WMO code ${code})`,
      now.toISOString(),
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Live weather with a 10-minute cache; falls back to a deterministic seasonal estimate. */
export async function getWeatherSnapshot(
  cityName: string,
  options: { now?: Date; allowNetwork?: boolean } = {},
): Promise<WeatherSnapshot> {
  const now = options.now ?? new Date();
  const city = cityFromName(cityName);
  const cached = weatherCache.get(city.name);
  if (cached && now.getTime() - cached.at < config.weatherTtlMs) return cached.snap;

  const allowNetwork = options.allowNetwork ?? config.weatherEnabled;
  let snap: WeatherSnapshot | null = null;
  if (allowNetwork) snap = await fetchLiveWeather(city.name, now);
  if (!snap) snap = simulatedWeather(city.name, now);
  weatherCache.set(city.name, { at: now.getTime(), snap });
  return snap;
}

// ============================================================================ suggestions

export interface SuggestionOptions {
  now?: Date;
  weather?: WeatherSnapshot;
  weather_hint?: string | null;
  occasion?: string | null;
  budget?: number | null;
  allowNetwork?: boolean;
}

export interface SuggestionRestaurant {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  eta_minutes: number;
  delivery_fee: number;
  is_open: boolean;
}

export interface SuggestionItem {
  dish_id: string;
  dish_name: string;
  price: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  spice_level: number;
  safe: boolean;
  eta_minutes: number;
  rating: number;
  why: string;
  tags: string[];
  restaurant: SuggestionRestaurant;
}

export interface SuggestionsResult {
  generated_at: string;
  city: string;
  time: TimeSlotInfo;
  meal: {
    slot: MealSlot;
    label: string;
    emoji: string;
    tagline: string;
    overridden: boolean;
  };
  weather: WeatherSnapshot & {
    effective_condition: WeatherCondition;
    effective_label: string;
    effective_emoji: string;
    overridden: boolean;
    effective_advice: string;
  };
  headline: string;
  tips: string[];
  safe_note: string;
  suggestions: SuggestionItem[];
}

export const MEAL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'snack', 'dinner', 'late_night'];
export const WEATHER_HINTS: WeatherHint[] = ['rain', 'hot', 'cold', 'clear', 'cloudy'];

const SLOT_POOLS: Record<MealSlot, string[]> = {
  breakfast: [
    'Masala Dosa',
    'Idli Sambar',
    'Rava Upma',
    'Aloo Paratha',
    'Chole Bhature',
    'Medu Vada',
    'Fruit Custard',
  ],
  lunch: [
    'Veg Thali',
    'Paneer Biryani',
    'Hyderabadi Chicken Biryani',
    'Millet Khichdi',
    'Chole Bhature',
    'Schezwan Fried Rice',
    'Dal Makhani',
    'Lemon Rice',
  ],
  snack: [
    'Pani Puri',
    'Vada Pav',
    'Pav Bhaji',
    'Bhel Puri',
    'Veg Manchurian',
    'Masala Dosa',
    'Sprouts Chaat',
  ],
  dinner: [
    'Paneer Butter Masala',
    'Butter Chicken',
    'Hyderabadi Chicken Biryani',
    'Dal Makhani',
    'Kadai Paneer',
    'Veg Thali',
    'Masala Dosa',
    'Veg Dum Biryani',
    'Rogan Josh',
  ],
  late_night: [
    'Masala Dosa',
    'Vada Pav',
    'Pav Bhaji',
    'Egg Fried Rice',
    'Veg Hakka Noodles',
    'Paneer Biryani',
    'Bhel Puri',
    'Gulab Jamun',
  ],
};

const WEATHER_POOLS: Record<'rain' | 'hot' | 'cold' | 'cloudy' | 'clear', string[]> = {
  rain: [
    'Masala Dosa',
    'Pav Bhaji',
    'Dal Makhani',
    'Veg Manchurian',
    'Chole Bhature',
    'Millet Khichdi',
    'Gulab Jamun',
    'Idli Sambar',
  ],
  hot: [
    'Fruit Custard',
    'Rasmalai',
    'Sprouts Chaat',
    'Millet Khichdi',
    'Paneer Tikka Salad',
    'Lemon Rice',
    'Bhel Puri',
    'Quinoa Salad',
    'Grilled Chicken Bowl',
    'Veg Thali',
  ],
  cold: [
    'Aloo Paratha',
    'Dal Makhani',
    'Butter Chicken',
    'Paneer Butter Masala',
    'Veg Thali',
    'Masala Dosa',
    'Hyderabadi Chicken Biryani',
    'Rogan Josh',
    'Millet Khichdi',
  ],
  cloudy: [
    'Masala Dosa',
    'Paneer Tikka Salad',
    'Chole Bhature',
    'Veg Dum Biryani',
    'Pav Bhaji',
    'Idli Sambar',
    'Paneer Biryani',
  ],
  clear: [
    'Masala Dosa',
    'Paneer Biryani',
    'Pav Bhaji',
    'Veg Thali',
    'Bhel Puri',
    'Hyderabadi Chicken Biryani',
    'Fruit Custard',
    'Chole Bhature',
  ],
};

const SLOT_PHRASE: Record<MealSlot, string> = {
  breakfast: 'a breakfast favourite',
  lunch: 'a satisfying lunch',
  snack: 'a perfect evening snack',
  dinner: 'a crowd-pleasing dinner',
  late_night: 'an easy late-night bite',
};

function queryMatchesDish(name: string, query: string): boolean {
  const n = normalizeText(baseDishName(name));
  const q = normalizeText(query);
  if (n.includes(q)) return true;
  const tokens = q.split(' ').filter((t) => t.length > 1);
  return tokens.length > 0 && tokens.every((t) => n.includes(t));
}

function cap(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function safeNoteFor(user: Pick<User, 'diet' | 'allergens'>, count: number): string {
  const allergenText = user.allergens.length
    ? ` and avoid ${user.allergens.map((a) => a.replace('_', ' ')).join(', ')}`
    : '';
  if (count === 0) {
    return `Nothing matched those filters for your ${user.diet} profile${allergenText} right now — try asking Genie for something specific.`;
  }
  return `All ${count} picks pass your ${user.diet} diet${allergenText}.`;
}

interface Candidate {
  item: SuggestionItem;
  score: number;
}

export async function getSuggestions(
  user: User,
  options: SuggestionOptions = {},
): Promise<SuggestionsResult> {
  const now = options.now ?? new Date();
  const time = timeSlot(now);
  const actualWeather = options.weather ?? (await getWeatherSnapshot(user.city, { now, allowNetwork: options.allowNetwork }));

  const occasion = MEAL_SLOTS.includes(options.occasion as MealSlot)
    ? (options.occasion as MealSlot)
    : null;
  const hint = WEATHER_HINTS.includes(options.weather_hint as WeatherHint)
    ? (options.weather_hint as WeatherHint)
    : null;

  const effectiveSlot = occasion ?? time.slot;
  const effectiveCondition = hint ? HINT_CONDITION[hint] : actualWeather.condition;
  const effectiveMeta = WEATHER_META[effectiveCondition];
  const poolKey = weatherPoolKey(effectiveCondition);

  const weatherPool = WEATHER_POOLS[poolKey];
  const slotPool = SLOT_POOLS[effectiveSlot];
  const budget = options.budget && options.budget > 0 ? Math.round(options.budget) : null;

  const weights = new Map<string, { weight: number; first: number }>();
  let order = 0;
  weatherPool.forEach((q) => {
    weights.set(q, { weight: 20 - Math.min(order, 8), first: order });
    order += 1;
  });
  slotPool.forEach((q) => {
    const existing = weights.get(q);
    if (existing) existing.weight += 12;
    else weights.set(q, { weight: 12 - Math.min(order - weatherPool.length, 8), first: order });
    order += 1;
  });

  const byDish = new Map<string, Candidate>();
  const queries = [...weights.keys()];
  for (const query of queries) {
    const meta = weights.get(query)!;
    const res = searchRestaurants(user, {
      query,
      city: user.city,
      open_now: true,
      limit: 6,
      max_price: budget ?? undefined,
    });
    for (const restaurant of res.restaurants) {
      const dish = restaurant.best_dish;
      if (!dish || !dish.safe) continue;
      if (!queryMatchesDish(dish.name, query)) continue;
      if (budget !== null && dish.price > budget) continue;
      const score =
        meta.weight +
        restaurant.rating * 6 +
        dish.rating * 4 -
        dish.eta_minutes * 0.35 -
        dish.price * 0.02;
      const existing = byDish.get(dish.id);
      if (!existing || score > existing.score) {
        byDish.set(dish.id, {
          score,
          item: {
            dish_id: dish.id,
            dish_name: baseDishName(dish.name),
            price: dish.price,
            veg_type: dish.veg_type,
            spice_level: dish.spice_level,
            safe: true,
            eta_minutes: dish.eta_minutes,
            rating: dish.rating,
            why: `${cap(effectiveMeta.phrase)}; ${SLOT_PHRASE[effectiveSlot]}.`,
            tags: [
              effectiveMeta.label,
              SLOT_META[effectiveSlot].label,
              `${dish.veg_type === 'veg' ? '🌱 Veg' : dish.veg_type === 'egg' ? '🥚 Egg' : '🍗 Non-veg'}`,
            ],
            restaurant: {
              id: restaurant.id,
              name: restaurant.name,
              cuisine: restaurant.cuisine,
              rating: restaurant.rating,
              eta_minutes: restaurant.eta_minutes,
              delivery_fee: restaurant.delivery_fee,
              is_open: restaurant.is_open,
            },
          },
        });
      }
    }
  }

  let ranked = [...byDish.values()].sort((a, b) => b.score - a.score);
  const picked: Candidate[] = [];
  for (const c of ranked) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.item.restaurant.id === c.item.restaurant.id)) picked.push(c);
  }
  for (const c of ranked) {
    if (picked.length >= 3) break;
    if (!picked.includes(c)) picked.push(c);
  }

  // Last-resort fallback: open kitchens with any safe dish in the city.
  if (picked.length === 0 && budget === null) {
    const res = searchRestaurants(user, { city: user.city, open_now: true, limit: 10 });
    ranked = res.restaurants
      .filter((r) => r.best_dish?.safe)
      .map((r) => ({
        score: r.rating * 10 - r.eta_minutes * 0.3,
        item: {
          dish_id: r.best_dish!.id,
          dish_name: baseDishName(r.best_dish!.name),
          price: r.best_dish!.price,
          veg_type: r.best_dish!.veg_type,
          spice_level: r.best_dish!.spice_level,
          safe: true,
          eta_minutes: r.best_dish!.eta_minutes,
          rating: r.best_dish!.rating,
          why: `${cap(effectiveMeta.phrase)}; ${SLOT_PHRASE[effectiveSlot]}.`,
          tags: [effectiveMeta.label, SLOT_META[effectiveSlot].label],
          restaurant: {
            id: r.id,
            name: r.name,
            cuisine: r.cuisine,
            rating: r.rating,
            eta_minutes: r.eta_minutes,
            delivery_fee: r.delivery_fee,
            is_open: r.is_open,
          },
        },
      }));
    for (const c of ranked) {
      if (picked.length >= 3) break;
      if (!picked.some((p) => p.item.restaurant.id === c.item.restaurant.id)) picked.push(c);
    }
  }

  const suggestions = picked.map((p) => p.item);
  const descriptor = `${effectiveMeta.label} ${SLOT_META[effectiveSlot].label.toLowerCase()}`;
  const budgetNote = budget !== null ? ` under ${formatRupees(budget)}` : '';
  const headline =
    suggestions.length > 0
      ? `${effectiveMeta.emoji} ${cap(descriptor)} in ${user.city} — ${suggestions.length} safe pick${suggestions.length === 1 ? '' : 's'}${budgetNote}.`
      : `${effectiveMeta.emoji} ${cap(descriptor)} in ${user.city} — no open kitchen matched those filters${budgetNote}.`;

  const tips = [effectiveMeta.advice, `${time.emoji} ${SLOT_META[effectiveSlot].label}: ${SLOT_META[effectiveSlot].tagline}`];
  if (hint && hint !== actualWeather.condition) {
    tips.push(
      `Using your "${hint === 'rain' ? 'rainy' : hint}" weather note (local feed says ${actualWeather.label.toLowerCase()}).`,
    );
  }
  if (budget !== null) tips.push(`Keeping each pick under ${formatRupees(budget)}.`);

  return {
    generated_at: now.toISOString(),
    city: user.city,
    time,
    meal: {
      slot: effectiveSlot,
      label: SLOT_META[effectiveSlot].label,
      emoji: SLOT_META[effectiveSlot].emoji,
      tagline: SLOT_META[effectiveSlot].tagline,
      overridden: effectiveSlot !== time.slot,
    },
    weather: {
      ...actualWeather,
      effective_condition: effectiveCondition,
      effective_label: effectiveMeta.label,
      effective_emoji: effectiveMeta.emoji,
      overridden: Boolean(hint && hint !== actualWeather.condition),
      effective_advice: effectiveMeta.advice,
    },
    headline,
    tips,
    safe_note: safeNoteFor(user, suggestions.length),
    suggestions,
  };
}
