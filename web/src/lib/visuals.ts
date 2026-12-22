/**
 * Food photography bundled in web/public/img (see img/CREDITS.md).
 * Restaurant cards, cuisine tiles and menu rows pick a deterministic photo
 * from the dish/cuisine they represent, so the UI works completely offline.
 */

export interface CuisineVisual {
  name: string;
  tagline: string;
  image: string;
  gradient: string;
}

export const CUISINES: CuisineVisual[] = [
  { name: 'Biryani', tagline: 'Dum-cooked legends', image: '/img/biryani-1.jpg', gradient: 'linear-gradient(135deg,#ff9a3d,#e8451f)' },
  { name: 'South Indian', tagline: 'Crisp dosas & idlis', image: '/img/south-1.jpg', gradient: 'linear-gradient(135deg,#ffd166,#3aa76d)' },
  { name: 'North Indian', tagline: 'Butter, naan & gravies', image: '/img/north-1.jpg', gradient: 'linear-gradient(135deg,#ff7a45,#b3261e)' },
  { name: 'Street Food', tagline: 'Chatpata on the go', image: '/img/street-1.jpg', gradient: 'linear-gradient(135deg,#ffb347,#d7263d)' },
  { name: 'Chinese', tagline: 'Indo-Chinese heat', image: '/img/chinese-1.jpg', gradient: 'linear-gradient(135deg,#f6c453,#c2410c)' },
  { name: 'Desserts', tagline: 'Mithai for the soul', image: '/img/dessert-1.jpg', gradient: 'linear-gradient(135deg,#ff9fb2,#c2185b)' },
  { name: 'Healthy', tagline: 'Fresh, light bowls', image: '/img/healthy-3.jpg', gradient: 'linear-gradient(135deg,#8fd694,#0e7a4b)' },
  { name: 'Seafood', tagline: 'Coastal catch', image: '/img/seafood-1.jpg', gradient: 'linear-gradient(135deg,#ff8a5b,#0e7490)' },
];

const CUISINE_IMAGES: Record<string, string[]> = {
  Biryani: ['/img/biryani-1.jpg', '/img/biryani-2.jpg', '/img/biryani-3.jpg'],
  'South Indian': ['/img/south-1.jpg', '/img/south-2.jpg', '/img/south-3.jpg'],
  'North Indian': ['/img/north-1.jpg', '/img/north-2.jpg', '/img/north-3.jpg', '/img/paneer-1.jpg'],
  'Street Food': ['/img/street-1.jpg', '/img/street-2.jpg', '/img/street-3.jpg', '/img/street-4.jpg'],
  Chinese: ['/img/chinese-1.jpg', '/img/chinese-2.jpg', '/img/chinese-3.jpg'],
  Desserts: ['/img/dessert-1.jpg', '/img/dessert-2.jpg', '/img/dessert-3.jpg', '/img/dessert-4.jpg'],
  Healthy: ['/img/healthy-1.jpg', '/img/healthy-2.jpg', '/img/healthy-3.jpg'],
  Seafood: ['/img/seafood-1.jpg', '/img/seafood-2.jpg', '/img/seafood-3.jpg'],
};

const FALLBACK_IMAGES = ['/img/hero-thali.jpg', '/img/hero-spread.jpg', '/img/hero-thali-2.jpg', '/img/hero-panipuri.jpg'];

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) >>> 0;
  return h;
}

export function imagesForCuisine(cuisine: string): string[] {
  return CUISINE_IMAGES[cuisine] ?? FALLBACK_IMAGES;
}

export function restaurantImage(cuisine: string, id: string): string {
  const list = imagesForCuisine(cuisine);
  return list[hash(id) % list.length];
}

export function cuisineHeroImage(cuisine: string): string {
  return CUISINES.find((c) => c.name === cuisine)?.image ?? FALLBACK_IMAGES[0];
}

export function dishImage(dishName: string, cuisine: string): string {
  const n = dishName.toLowerCase();
  const pick = (list: string[]) => list[hash(n) % list.length];

  const isDessert = /gulab|jamun|rasmalai|jalebi|kulfi|halwa|kheer|laddu|barfi|peda|custard|brownie|chikki|sweet|dessert|rasgulla|fruit custard|malai|pastry|cake/.test(n);
  if (isDessert) return pick(CUISINE_IMAGES.Desserts);

  const isStreet = /vada pav|dabeli|chaat|pani puri|bhel|misal|pav bhaji|samosa|katchi|dahi puri|sev puri/.test(n);
  if (isStreet) return pick(CUISINE_IMAGES['Street Food']);

  const isSeafood = /prawn|fish|meen|crab|seafood|calamari|lobster|pomfret|malabar/.test(n);
  if (isSeafood) return pick(CUISINE_IMAGES.Seafood);

  const isSouth = /dosa|idli|vada|sambar|upma|uttapam|rasam|pongal|appam|medu|filter coffee/.test(n);
  if (isSouth) return pick(CUISINE_IMAGES['South Indian']);

  const isChinese = /noodle|manchurian|hakka|fried rice|spring roll|schezwan|chowmein|chilli (paneer|chicken|potato)|chilli$/.test(n);
  if (isChinese) return pick(CUISINE_IMAGES.Chinese);

  const isHealthy = /salad|quinoa|bowl|soup|sprout|oats|muesli|smoothie|grilled veg|fruit/.test(n);
  if (isHealthy) return pick(CUISINE_IMAGES.Healthy);

  const isBiryani = /biryani|pulao/.test(n);
  if (isBiryani) return pick(CUISINE_IMAGES.Biryani);

  if (/paneer/.test(n)) return pick(['/img/paneer-1.jpg', '/img/paneer-2.jpg', '/img/paneer-3.jpg', '/img/north-1.jpg']);
  if (/tikka|kebab|seekh|tandoori/.test(n)) return pick(['/img/paneer-1.jpg', '/img/paneer-2.jpg', '/img/paneer-3.jpg']);

  const byCuisine: Record<string, string[]> = {
    ...CUISINE_IMAGES,
  };
  return pick(byCuisine[cuisine] ?? FALLBACK_IMAGES);
}

export const DIET_LABELS: Record<string, { label: string; hint: string; emoji: string }> = {
  veg: { label: 'Vegetarian', hint: 'Pure veg dishes only', emoji: '🥬' },
  jain: { label: 'Jain', hint: 'Veg, no root vegetables', emoji: '🪷' },
  eggetarian: { label: 'Eggetarian', hint: 'Veg + egg dishes', emoji: '🥚' },
  nonveg: { label: 'Non-veg', hint: 'Everything is on the table', emoji: '🍗' },
};

export const ALLERGEN_LABELS: Record<string, { label: string; emoji: string }> = {
  gluten: { label: 'Gluten', emoji: '🌾' },
  tree_nut: { label: 'Tree nut', emoji: '🥜' },
  peanut: { label: 'Peanut', emoji: '🥜' },
  soy: { label: 'Soy', emoji: '🫘' },
  dairy: { label: 'Dairy', emoji: '🥛' },
  egg: { label: 'Egg', emoji: '🥚' },
  shellfish: { label: 'Shellfish', emoji: '🦐' },
};

export function orderImage(restaurantId: string): string {
  const list = ['/img/hero-thali.jpg', '/img/hero-spread.jpg', '/img/hero-thali-2.jpg', '/img/hero-panipuri.jpg'];
  return list[hash(restaurantId) % list.length];
}

export const STATUS_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export const STATUS_LABELS: Record<string, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export const STATUS_EMOJI: Record<string, string> = {
  PLACED: '🧾',
  ACCEPTED: '✅',
  PREPARING: '👨‍🍳',
  OUT_FOR_DELIVERY: '🛵',
  DELIVERED: '🎉',
  CANCELLED: '✖️',
};
