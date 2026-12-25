import type { Allergen, Diet } from '../types.js';
import { normalizeText, singularize } from '../util.js';

export interface SwapRequest {
  from: string;
  to: string | null;
}

export type MealSlotArg = 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'late_night';
export type WeatherHintArg = 'rain' | 'hot' | 'cold' | 'clear' | 'cloudy';

export interface ParsedRequest {
  raw: string;
  normalized: string;
  yes: boolean;
  no: boolean;
  quantity: number | null;
  quantityTarget: number | null;
  diet: Diet | null;
  allergens: Allergen[];
  budget: number | null;
  spiceMin: number | null;
  spiceMax: number | null;
  maxEta: number | null;
  cuisine: string | null;
  dishQuery: string | null;
  category: 'dessert' | null;
  restaurantQuery: string | null;
  wantsRecommendation: boolean;
  ambiguous: boolean;
  swap: SwapRequest | null;
  clear: boolean;
  usual: boolean;
  track: boolean;
  cancel: boolean;
  greet: boolean;
  light: boolean;
  menu: boolean;
  cartList: boolean;
  checkout: boolean;
  suggestions: boolean;
  suggestionSlot: MealSlotArg | null;
  weatherHint: WeatherHintArg | null;
  group: boolean;
  groupRestaurantId: string | null;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function wordOrDigit(token: string | undefined): number | null {
  if (!token) return null;
  if (/^\d+$/.test(token)) return Number(token);
  return WORD_NUMBERS[token] ?? null;
}

const CUISINE_WORDS: Array<[RegExp, string]> = [
  [/\bchinese\b/, 'Chinese'],
  [/\bsouth indian\b/, 'South Indian'],
  [/\bnorth indian\b/, 'North Indian'],
  [/\bstreet food\b/, 'Street Food'],
  [/\bhealthy\b/, 'Healthy'],
  [/\bseafood\b/, 'Seafood'],
  [/\bbiryani\b/, 'Biryani'],
];

function detectAllergens(text: string): Allergen[] {
  const found = new Set<Allergen>();
  const add = (a: Allergen) => found.add(a);

  if (/\ballergic to\b/.test(text)) {
    const match = /allergic to ([a-z ]+)/.exec(text);
    const phrase = match?.[1] ?? '';
    if (/peanut|groundnut/.test(phrase)) add('peanut');
    // `(?<!pea)nut` so "peanuts" does not also register as a tree nut allergy.
    if (/tree\s?nut|(?<!pea)nuts?\b/.test(phrase)) add('tree_nut');
    if (/dairy|milk/.test(phrase)) add('dairy');
    if (/gluten|wheat/.test(phrase)) add('gluten');
    if (/soy|soya/.test(phrase)) add('soy');
    if (/shellfish|prawn|shrimp|crab/.test(phrase)) add('shellfish');
    if (/\begg/.test(phrase)) add('egg');
  }

  if (/\b(no|without|cant have|can't have|avoid)\s+(peanuts?|groundnuts?)\b/.test(text) || /\bpeanut[- ]free\b/.test(text) || /\bpeanut allergy\b/.test(text)) add('peanut');
  if (/\b(no|without|avoid)\s+(tree\s?nuts?|nuts)\b/.test(text) || /\b(nut|tree nut)[- ]free\b/.test(text) || /\b(tree nut|nut) allergy\b/.test(text)) add('tree_nut');
  if (/\b(no|without|avoid)\s+(dairy|milk)\b/.test(text) || /\bdairy[- ]free\b/.test(text) || /\b(dairy|milk) allergy\b/.test(text)) add('dairy');
  if (/\b(no|without|avoid)\s+gluten\b/.test(text) || /\bgluten[- ]free\b/.test(text) || /\b(gluten|celiac|coeliac)\b/.test(text)) add('gluten');
  if (/\b(no|without|avoid)\s+(soy|soya)\b/.test(text) || /\b(soy|soya)[- ]free\b/.test(text) || /\b(soy|soya) allergy\b/.test(text)) add('soy');
  if (/\b(no|without|avoid)\s+(shellfish|prawns?|shrimp|crab)\b/.test(text) || /\bshellfish[- ]free\b/.test(text) || /\bshellfish allergy\b/.test(text)) add('shellfish');
  if (/\b(no|without|avoid)\s+eggs?\b/.test(text) || /\begg[- ]free\b/.test(text) || /\begg allergy\b/.test(text)) add('egg');

  return [...found];
}

function detectDiet(text: string): Diet | null {
  if (/\bjain\b/.test(text)) return 'jain';
  if (/\beggetarian\b|\beggitarian\b/.test(text)) return 'eggetarian';
  if (/\bnon[- ]?veg(etarian)?\b/.test(text)) return 'nonveg';
  if (/\b(vegetarian|pure veg|veg only|veg|no meat|meatless)\b/.test(text)) return 'veg';
  return null;
}

const DISH_BASE_NAMES_CACHE = new Map<string, Array<{ base: string; q: string }>>();

function dishEntries(dishNames: string[]) {
  const key = dishNames.join('|');
  let cached = DISH_BASE_NAMES_CACHE.get(key);
  if (!cached) {
    cached = dishNames.map((base) => ({ base, q: singularize(normalizeText(base)) }));
    DISH_BASE_NAMES_CACHE.set(key, cached);
  }
  return cached;
}

const STOPWORDS = new Set(['the', 'and', 'with', 'for', 'of', 'a', 'an', 'in', 'on']);

function detectDish(text: string, dishNames: string[]): string | null {
  const entries = dishEntries(dishNames);
  const textTokens = text.split(' ').filter((t) => t.length > 1 && !STOPWORDS.has(t));
  const textSet = new Set(textTokens);

  // 1. Exact base-name substring match (longest first).
  const sorted = [...entries].sort((a, b) => b.q.length - a.q.length);
  for (const e of sorted) {
    if (e.q.length >= 3 && text.includes(e.q)) return e.q;
  }

  // 2. Token overlap: "chicken biryani" should match "Hyderabadi Chicken Biryani".
  let best: { phrase: string; count: number; ratio: number } | null = null;
  for (const e of entries) {
    const baseTokens = e.q.split(' ').filter((t) => t.length > 1 && !STOPWORDS.has(t));
    if (baseTokens.length < 2) continue;
    const present = baseTokens.filter((t) => textSet.has(t));
    const ratio = present.length / baseTokens.length;
    if (present.length >= 2 && ratio >= 0.6) {
      const phrase = textTokens.filter((t) => present.includes(t)).join(' ');
      if (!best || present.length > best.count || (present.length === best.count && ratio > best.ratio)) {
        best = { phrase, count: present.length, ratio };
      }
    }
  }
  if (best) return best.phrase;

  if (/\bdessert\b/.test(text)) return null;
  if (/\bbiryani\b/.test(text)) return 'biryani';
  return null;
}

export function parseRequest(raw: string, dishNames: string[] = []): ParsedRequest {
  const normalized = singularize(normalizeText(raw));
  const text = normalized;
  const short = text.length <= 30;

  const yes = short && /^(yes|yeah|yep|yup|ok|okay|sure|confirm|confirmed|place (the |it )?order|go ahead|do it|haan|han|ha|karo|theek hai|thik hai)\b/.test(text);
  const no = short && /^(no|nope|nah|nahi|na|cancel|stop|dont|do not|not now)\b/.test(text);

  // "make it two" / "make it 3"
  let quantityTarget: number | null = null;
  const makeIt = /\bmake (?:it|that|them)\s+(two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\b/.exec(text);
  if (makeIt) quantityTarget = wordOrDigit(makeIt[1]);

  // ETA phrases are parsed before money so "under 30 minutes" is not read as a budget.
  let maxEta: number | null = null;
  const etaMatch = /(?:arrives?\s+in|in|within|under|less than|by)\s+(\d{1,3})\s*(?:min|mins|minute|minutes)\b/.exec(text) ??
    /\b(\d{1,3})\s*(?:min|mins|minute|minutes)\b/.exec(text);
  if (etaMatch) maxEta = Number(etaMatch[1]);

  let budget: number | null = null;
  const moneyMatch = /(?:under|below|less than|upto|up to|max(?:imum)?|budget(?: of| is)?|within)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(k)?(?!\s*(?:min|minute|minutes|km))/.exec(text) ??
    /₹\s*(\d+(?:\.\d+)?)\s*(k)?/.exec(text) ??
    /\b(\d+)\s*(?:rupees|rs)\b/.exec(text);
  if (moneyMatch) {
    const value = Number(moneyMatch[1]) * (moneyMatch[2] === 'k' ? 1000 : 1);
    if (value >= 30) budget = Math.round(value);
  }

  let spiceMin: number | null = null;
  let spiceMax: number | null = null;
  if (/\b(less spicy|mild|not spicy|no spice|low spice|mildly spicy)\b/.test(text)) spiceMax = 2;
  else if (/\b(extra spicy|very spicy|fiery)\b/.test(text)) spiceMin = 4;
  else if (/\b(spicy|hot|teekha|tikha|chatpata)\b/.test(text)) spiceMin = 3;

  const light = /\blight\b/.test(text);
  if (light && spiceMax === null && spiceMin === null) spiceMax = 2;

  const allergens = detectAllergens(text);
  const diet = detectDiet(text);

  // Quantity from "for two" or a leading count.
  let quantity: number | null = null;
  const forMatch = /\bfor\s+(two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\b/.exec(text);
  if (forMatch) quantity = wordOrDigit(forMatch[1]);
  if (quantity === null) {
    let cleaned = text
      .replace(/(?:under|below|less than|upto|up to|max(?:imum)?|budget(?: of| is)?|within)\s*(?:₹|rs\.?|inr)?\s*\d+(?:\.\d+)?\s*(?:k)?(?!\s*(?:min|minute|minutes|km))/g, ' ')
      .replace(/₹\s*\d+(?:\.\d+)?\s*(?:k)?/g, ' ')
      .replace(/\b\d+\s*(?:min|mins|minute|minutes)\b/g, ' ')
      .replace(/\b(?:rs|inr)\.?\s*\d+\b/g, ' ')
      .replace(/\b\d+\s*(?:rupees|rs)\b/g, ' ');
    const qtyMatch = /(?:^|\s)(\d{1,2})\s*(?:x\s+)?(?=[a-z])/.exec(cleaned);
    if (qtyMatch) {
      const n = Number(qtyMatch[1]);
      if (n >= 1 && n <= 50) quantity = n;
    }
  }
  if (quantity === null && quantityTarget === null) quantity = 1;

  // Cuisine / category.
  let cuisine: string | null = null;
  let category: 'dessert' | null = null;
  if (/\b(dessert|sweet|mithai)\b/.test(text)) {
    category = 'dessert';
    cuisine = 'Desserts';
  } else {
    for (const [re, name] of CUISINE_WORDS) {
      if (re.test(text)) {
        cuisine = name;
        break;
      }
    }
  }

  // Swap / replace.
  let swap: SwapRequest | null = null;
  const swapMatch = /\b(?:swap|replace|switch|change)\s+(?:the\s+)?(.+?)\s+(?:for|with|to)\s+(.+)$/.exec(text);
  if (swapMatch) {
    swap = { from: swapMatch[1].trim(), to: swapMatch[2].trim() };
  }

  let dishQuery = detectDish(text, dishNames);
  if (swap) {
    // The replacement dish, if named explicitly, is the one after "for/with/to".
    const replacement = detectDish(swap.to ?? '', dishNames);
    dishQuery = replacement;
    if (swap.to && /^(something|anything|other|another)/.test(swap.to)) swap.to = null;
  }
  if (category === 'dessert') dishQuery = null;
  // "paneer biryani" is a dish, not a request for the Biryani cuisine category.
  if (dishQuery && cuisine === 'Biryani') cuisine = null;

  // Restaurant query: "order from X, ..." / "from X".
  let restaurantQuery: string | null = null;
  const fromMatch = /\bfrom\s+([a-z0-9 ]{2,50}?)(?:,|\.|\s+whatever\b|\s+and\b|$)/.exec(normalized);
  if (fromMatch) {
    const candidate = fromMatch[1].trim();
    const genericFrom =
      /^(home|office|work|here|there|my)\b/.test(candidate) ||
      /^(?:the\s+)?(?:menu|list|cart|items?|dishes?|food)\b/.test(candidate);
    if (candidate && !genericFrom) restaurantQuery = candidate;
  }

  const wantsRecommendation = /\b(recommend|recommendation|whatever|chef'?s choice|surprise|anything|something)\b/.test(text);
  const clear = /\b(clear|empty|reset)\s+(the\s+)?cart\b|\bremove everything\b|\bstart over\b/.test(text);
  const usual = /\b(my\s+)?usual\b|\bsame as last time\b|\blast order again\b/.test(text);
  const track = /\b(track|where is my order|order status|status of my order|where'?s my order)\b/.test(text);
  const cancel = /\bcancel\s+(my\s+|the\s+)?order\b/.test(text);
  const greet = /^(hi|hello|hey|namaste|hola|good (morning|afternoon|evening))\b/.test(text) && text.length <= 24;

  // Read-only browsing intents: showing the menu / a list of items or the cart
  // must never add anything to the cart or create a checkout preview.
  const menu =
    /\bmenus?\b/.test(text) ||
    /\b(?:food|dish|item)s? list\b/.test(text) ||
    /\blist of (?:items?|dish(?:es)?|foods?|options?|menu)\b/.test(text) ||
    /\b(?:show|see|view|open|display|list|browse|read|check)\b[^.]*\b(?:dish(?:es)?|foods?)\b/.test(text) ||
    /\b(?:show|see|view|list|display)\b[^.]*\bitems?\b/.test(text) ||
    /\bwhat(?:s| is| are)? (?:on the menu|available|do you (?:have|serve|offer)|can i (?:order|get))\b/.test(text) ||
    /\bwhat (?:dish(?:es)?|items?|foods?) (?:do you have|are available|can i (?:order|get)|are there)\b/.test(text);

  const checkout =
    /\b(?:checkout|check out|preview (?:my |the |current )?(?:order|cart|basket)|review (?:my |the |current )?(?:order|cart|basket)|place (?:my |the )?order|proceed to (?:checkout|order|payment)|(?:confirm|finalize) (?:my |the )?order)\b/.test(
      text,
    );
  const cartMutating =
    /\b(?:add|put|remove|delete|clear|empty|reset|place|order|swap|replace|change|update|make|increase|decrease|apply|drop|checkout|preview|review)\b/.test(
      text,
    );
  const cartList =
    /\bcart\b/.test(text) &&
    !cartMutating &&
    !checkout &&
    (/\b(?:show|see|view|list|display|open|check|read|whats|what is|items?|contents?|summary|my|current|saved|full)\b/.test(text) ||
      /^(?:the )?cart$/.test(text));

  // Group ordering via a shared link: "start a group order at R001 / from Biryani Palace".
  const group =
    /\b(group order|group cart|group link|shared link|shared cart|order together|split (?:the )?(?:bill|order)|order with friends)\b/.test(
      text,
    ) || (/\bfriends\b/.test(text) && /\border\b/.test(text));
  const groupRestaurantId = /\b(R\d{3})\b/i.exec(raw)?.[1]?.toUpperCase() ?? null;

  // Time-of-day + weather suggestions.
  let suggestionSlot: MealSlotArg | null = null;
  if (/\b(breakfast|morning)\b/.test(text)) suggestionSlot = 'breakfast';
  else if (/\blunch\b/.test(text)) suggestionSlot = 'lunch';
  else if (/\b(late[- ]night|midnight)\b/.test(text)) suggestionSlot = 'late_night';
  else if (/\b(snack|evening)\b/.test(text)) suggestionSlot = 'snack';
  else if (/\bdinner\b/.test(text)) suggestionSlot = 'dinner';

  let weatherHint: WeatherHintArg | null = null;
  if (/\b(rain|raining|rainy|drizzle|drizzling|monsoon|storm|stormy|barish|baarish)\b/.test(text)) {
    weatherHint = 'rain';
  } else if (/\b(hot outside|hot weather|scorching|heatwave|heat wave|humid|garmi)\b/.test(text)) {
    weatherHint = 'hot';
  } else if (/\b(cold outside|cold weather|chilly|freezing|sardi)\b/.test(text)) {
    weatherHint = 'cold';
  } else if (/\b(cloudy|overcast)\b/.test(text)) {
    weatherHint = 'cloudy';
  } else if (/\b(clear sky|sunny|pleasant)\b/.test(text)) {
    weatherHint = 'clear';
  }

  const suggestionCue =
    /\b(what should i (eat|order|have)|what to eat|what'?s good|whats good|suggest (?:me )?(?:something|what|a meal|some)?|suggestions?|meal ideas?|food ideas?|ideas for|weather|what'?s the weather|hungry|time of day|meal time)\b/.test(
      text,
    );
  const hasSpecificFood =
    dishQuery !== null ||
    cuisine !== null ||
    category !== null ||
    restaurantQuery !== null ||
    allergens.length > 0 ||
    diet !== null;
  const suggestions =
    !group &&
    !yes &&
    !no &&
    !clear &&
    !usual &&
    !track &&
    !cancel &&
    !menu &&
    !cartList &&
    !checkout &&
    quantityTarget === null &&
    (suggestionCue || suggestionSlot !== null || weatherHint !== null) &&
    !hasSpecificFood && 
    dishQuery === null &&
    !/\bswap|replace|switch\b/.test(text);

  const hasAnyConstraint =
    dishQuery !== null ||
    cuisine !== null ||
    category !== null ||
    restaurantQuery !== null ||
    budget !== null ||
    maxEta !== null ||
    spiceMin !== null ||
    spiceMax !== null ||
    allergens.length > 0 ||
    diet !== null ||
    group;

  const ambiguous =
    !clear &&
    !usual &&
    !track &&
    !cancel &&
    !group &&
    !suggestions &&
    !swap &&
    !yes &&
    !no &&
    !greet &&
    !menu &&
    !cartList &&
    !checkout &&
    ((wantsRecommendation && !hasAnyConstraint) ||
      /^(something|anything|whatever|surprise me)( nice| good| tasty| yummy)?$/.test(text));

  return {
    raw,
    normalized,
    yes,
    no,
    quantity,
    quantityTarget,
    diet,
    allergens,
    budget,
    spiceMin,
    spiceMax,
    maxEta,
    cuisine,
    dishQuery,
    category,
    restaurantQuery,
    wantsRecommendation,
    ambiguous,
    swap,
    clear,
    usual,
    track,
    cancel,
    greet,
    light,
    menu,
    cartList,
    checkout,
    suggestions,
    suggestionSlot,
    weatherHint,
    group,
    groupRestaurantId,
  };
}
