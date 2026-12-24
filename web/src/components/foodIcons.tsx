import type { ComponentType } from 'react';
import type { MealSlot, WeatherCondition, WeatherHint } from '../types';
import {
  IconAlert,
  IconBean,
  IconBike,
  IconBroadcast,
  IconCheckCircle,
  IconChef,
  IconCloud,
  IconCompass,
  IconDrizzle,
  IconDrumstick,
  IconEgg,
  IconFlower,
  IconFog,
  IconLeaf,
  IconMilk,
  IconMoon,
  IconNight,
  IconParty,
  IconPeanut,
  IconPackage,
  IconRain,
  IconReceipt,
  IconShrimp,
  IconSnow,
  IconStorm,
  IconSun,
  IconSunrise,
  IconSunset,
  IconThermo,
  IconUtensils,
  IconWheat,
  IconXCircle,
  IconClock,
} from './icons';

type Glyph = ComponentType<{ size?: number }>;

const DIET_ICONS: Record<string, Glyph> = {
  veg: IconLeaf,
  jain: IconFlower,
  eggetarian: IconEgg,
  nonveg: IconDrumstick,
};

const ALLERGEN_ICONS: Record<string, Glyph> = {
  gluten: IconWheat,
  tree_nut: IconPeanut,
  peanut: IconPeanut,
  soy: IconBean,
  dairy: IconMilk,
  egg: IconEgg,
  shellfish: IconShrimp,
};

const STATUS_ICONS: Record<string, Glyph> = {
  PLACED: IconReceipt,
  ACCEPTED: IconCheckCircle,
  PREPARING: IconChef,
  OUT_FOR_DELIVERY: IconBike,
  DELIVERED: IconParty,
  CANCELLED: IconXCircle,
};

const MEAL_ICONS: Record<MealSlot, Glyph> = {
  breakfast: IconSunrise,
  lunch: IconSun,
  snack: IconSunset,
  dinner: IconMoon,
  late_night: IconNight,
};

const WEATHER_ICONS: Record<WeatherCondition, Glyph> = {
  clear: IconSun,
  cloudy: IconCloud,
  rain: IconRain,
  drizzle: IconDrizzle,
  thunderstorm: IconStorm,
  fog: IconFog,
  snow: IconSnow,
  hot: IconThermo,
  cold: IconSnow,
};

const HINT_ICONS: Record<WeatherHint, Glyph> = {
  rain: IconRain,
  hot: IconThermo,
  cold: IconSnow,
  clear: IconSun,
  cloudy: IconCloud,
};

export function DietIcon({ diet, size = 16 }: { diet: string; size?: number }) {
  const Glyph = DIET_ICONS[diet] ?? IconUtensils;
  return <Glyph size={size} />;
}

export function AllergenIcon({ allergen, size = 13 }: { allergen: string; size?: number }) {
  const Glyph = ALLERGEN_ICONS[allergen] ?? IconAlert;
  return <Glyph size={size} />;
}

export function StatusIcon({ status, size = 16 }: { status: string; size?: number }) {
  const Glyph = STATUS_ICONS[status] ?? IconPackage;
  return <Glyph size={size} />;
}

export function MealIcon({ slot, size = 14 }: { slot: MealSlot | ''; size?: number }) {
  const Glyph = slot ? (MEAL_ICONS[slot] ?? IconClock) : IconClock;
  return <Glyph size={size} />;
}

export function WeatherIcon({
  condition,
  size = 18,
}: {
  condition: WeatherCondition;
  size?: number;
}) {
  const Glyph = WEATHER_ICONS[condition] ?? IconCompass;
  return <Glyph size={size} />;
}

export function HintIcon({ hint, size = 14 }: { hint: WeatherHint | ''; size?: number }) {
  const Glyph = hint ? (HINT_ICONS[hint] ?? IconCompass) : IconBroadcast;
  return <Glyph size={size} />;
}
