import { describe, expect, it } from 'vitest';
import { createEvalUser } from '../auth.js';
import { getDish } from '../db.js';
import { validateDish } from './guardrails.js';
import {
  getSuggestions,
  getWeatherSnapshot,
  resetWeatherCache,
  simulatedWeather,
  slotForHour,
  timeSlot,
  weatherFromCode,
  type WeatherSnapshot,
} from './suggest.js';

const noNetwork = { allowNetwork: false } as const;

function weather(condition: WeatherSnapshot['condition'], tempC = 25): WeatherSnapshot {
  return {
    condition,
    label: condition[0].toUpperCase() + condition.slice(1),
    emoji: '🌦️',
    temp_c: tempC,
    description: 'fixture',
    source: 'simulated',
    city: 'Bengaluru',
    fetched_at: new Date().toISOString(),
    advice: 'fixture advice',
  };
}

describe('time-of-day slots use India Standard Time', () => {
  it('maps hours to breakfast, lunch, snack, dinner and late night', () => {
    expect(slotForHour(5)).toBe('breakfast');
    expect(slotForHour(10)).toBe('breakfast');
    expect(slotForHour(11)).toBe('lunch');
    expect(slotForHour(15)).toBe('lunch');
    expect(slotForHour(16)).toBe('snack');
    expect(slotForHour(18)).toBe('snack');
    expect(slotForHour(19)).toBe('dinner');
    expect(slotForHour(22)).toBe('dinner');
    expect(slotForHour(23)).toBe('late_night');
    expect(slotForHour(2)).toBe('late_night');
  });

  it('converts UTC instants to IST wall-clock time', () => {
    // 02:00 UTC = 07:30 IST
    expect(timeSlot(new Date('2026-12-23T02:00:00Z'))).toMatchObject({
      slot: 'breakfast',
      label: 'Breakfast',
      greeting: 'Good morning',
      hour: 7,
      minute: 30,
    });
    // 08:00 UTC = 13:30 IST
    expect(timeSlot(new Date('2026-12-23T08:00:00Z'))).toMatchObject({
      slot: 'lunch',
      greeting: 'Good afternoon',
    });
    // 12:00 UTC = 17:30 IST
    expect(timeSlot(new Date('2026-12-23T12:00:00Z'))).toMatchObject({
      slot: 'snack',
      greeting: 'Good evening',
    });
    // 14:00 UTC = 19:30 IST
    expect(timeSlot(new Date('2026-12-23T14:00:00Z')).slot).toBe('dinner');
    // 20:00 UTC = 01:30 IST next day
    expect(timeSlot(new Date('2026-12-23T20:00:00Z'))).toMatchObject({
      slot: 'late_night',
      is_late_night: true,
      greeting: 'Hello, night owl',
      hour: 1,
    });
  });
});

describe('weather mapping and deterministic fallback', () => {
  it('maps WMO weather codes and hot/cold temperatures', () => {
    expect(weatherFromCode(0, 25)).toBe('clear');
    expect(weatherFromCode(0, 36)).toBe('hot');
    expect(weatherFromCode(0, 10)).toBe('cold');
    expect(weatherFromCode(2, 25)).toBe('cloudy');
    expect(weatherFromCode(2, 37)).toBe('hot');
    expect(weatherFromCode(45, 20)).toBe('fog');
    expect(weatherFromCode(53, 24)).toBe('drizzle');
    expect(weatherFromCode(63, 24)).toBe('rain');
    expect(weatherFromCode(81, 24)).toBe('rain');
    expect(weatherFromCode(73, -2)).toBe('snow');
    expect(weatherFromCode(95, 25)).toBe('thunderstorm');
  });

  it('falls back to a stable seasonal estimate when live weather is unavailable', async () => {
    resetWeatherCache();
    const now = new Date('2026-12-23T08:00:00Z');
    const first = await getWeatherSnapshot('Bengaluru', { now, allowNetwork: false });
    expect(first.source).toBe('simulated');
    expect(first.city).toBe('Bengaluru');
    expect(typeof first.temp_c).toBe('number');
    expect(first.description).toMatch(/live weather feed unavailable/i);

    const second = await getWeatherSnapshot('Bengaluru', { now, allowNetwork: false });
    expect(second).toEqual(first);
    expect(simulatedWeather('bengaluru', now)).toEqual(simulatedWeather('Bengaluru', now));
  });
});

describe('getSuggestions honours time, weather and the user profile', () => {
  it('returns up to three safe, open, distinct-restaurant picks for dinner in the rain', async () => {
    const user = createEvalUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' }).user;
    const res = await getSuggestions(user, {
      now: new Date('2026-12-23T14:30:00Z'), // 20:00 IST = dinner
      weather: weather('rain'),
    });

    expect(res.city).toBe('Bengaluru');
    expect(res.time.slot).toBe('dinner');
    expect(res.weather.condition).toBe('rain');
    expect(res.weather.source).toBe('simulated');
    expect(res.suggestions.length).toBeGreaterThan(0);
    expect(res.suggestions.length).toBeLessThanOrEqual(3);
    expect(new Set(res.suggestions.map((s) => s.restaurant.id)).size).toBe(res.suggestions.length);
    expect(res.headline).toMatch(/rainy/i);
    for (const s of res.suggestions) {
      expect(s.safe).toBe(true);
      expect(s.restaurant.is_open).toBe(true);
      expect(s.dish_name).not.toMatch(/\(Regular\)|\(Special\)|\(Combo\)|\(Large\)/);
      expect(s.why).toMatch(/rainy day/i);
      expect(s.why).toMatch(/dinner/i);
      const dish = getDish(s.dish_id)!;
      expect(dish.restaurantId).toBe(s.restaurant.id);
      expect(validateDish(dish, user)).toEqual([]);
      expect(s.price).toBe(dish.price);
    }
    expect(res.safe_note).toMatch(/veg diet/i);
    expect(res.safe_note).toMatch(/peanut/i);
    expect(res.tips.join(' ')).toMatch(/dinner/i);
  });

  it('changes the picks and rationale when the meal slot or weather differs', async () => {
    const user = createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru' }).user;
    const breakfast = await getSuggestions(user, {
      now: new Date('2026-12-23T02:00:00Z'), // 07:30 IST
      occasion: 'breakfast',
      weather_hint: 'cold',
    });
    expect(breakfast.time.slot).toBe('breakfast');
    expect(breakfast.weather.overridden).toBe(true);
    expect(breakfast.weather.effective_condition).toBe('cold');
    expect(breakfast.weather.effective_advice).toMatch(/chilly out/i);
    expect(breakfast.weather.effective_label).toBe('Chilly');
    expect(breakfast.headline).toMatch(/chilly/i);
    expect(breakfast.suggestions.length).toBeGreaterThan(0);
    expect(breakfast.suggestions.every((s) => /breakfast/i.test(s.why))).toBe(true);
    expect(breakfast.suggestions.some((s) => /breakfast|dosa|idli|upma|paratha|vada|custard/i.test(s.dish_name))).toBe(true);

    const hot = await getSuggestions(user, {
      now: new Date('2026-12-23T08:00:00Z'),
      occasion: 'lunch',
      weather_hint: 'hot',
    });
    expect(hot.headline).toMatch(/hot/i);
    expect(hot.suggestions.every((s) => /hot day/i.test(s.why) || /hot/i.test(s.tags.join(' ')))).toBe(true);
    expect(hot.suggestions.map((s) => s.dish_id).join(',')).not.toBe(breakfast.suggestions.map((s) => s.dish_id).join(','));
  });

  it('enforces Jain / allergen profiles in suggestions, not just search', async () => {
    const user = createEvalUser({ diet: 'jain', allergens: ['gluten'], city: 'Delhi' }).user;
    const res = await getSuggestions(user, {
      now: new Date('2026-12-23T08:00:00Z'),
      occasion: 'lunch',
      weather: weather('cold', 12),
    });
    expect(res.suggestions.length).toBeGreaterThan(0);
    for (const s of res.suggestions) {
      const dish = getDish(s.dish_id)!;
      expect(validateDish(dish, user)).toEqual([]);
      expect(dish.vegType).toBe('veg');
      expect(dish.jainFriendly).toBe(true);
      expect(s.why).toMatch(/chilly/i);
    }
  });

  it('filters by per-dish budget and reports when nothing fits', async () => {
    const user = createEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru' }).user;
    const tight = await getSuggestions(user, {
      now: new Date('2026-12-23T08:00:00Z'),
      occasion: 'dinner',
      weather: weather('clear'),
      budget: 120,
    });
    for (const s of tight.suggestions) expect(s.price).toBeLessThanOrEqual(120);
    if (tight.suggestions.length > 0) expect(tight.headline).toMatch(/under ₹120/);

    const impossible = await getSuggestions(user, {
      now: new Date('2026-12-23T08:00:00Z'),
      occasion: 'dinner',
      weather: weather('clear'),
      budget: 30,
    });
    expect(impossible.suggestions).toEqual([]);
    expect(impossible.headline).toMatch(/no open kitchen/i);
    expect(impossible.safe_note).toMatch(/Nothing matched/i);
  });

  it('does not leak wrapped dish suffixes in suggestion names', async () => {
    const user = createEvalUser({ diet: 'nonveg', allergens: [], city: 'Mumbai' }).user;
    const res = await getSuggestions(user, {
      now: new Date('2026-12-23T19:00:00Z'),
      occasion: 'late_night',
      weather_hint: 'rain',
    });
    expect(res.suggestions.length).toBeGreaterThan(0);
    for (const s of res.suggestions) {
      expect(s.dish_name).not.toMatch(/\((Regular|Special|Combo|Large)\)/);
      expect(s.safe).toBe(true);
    }
  });
});
