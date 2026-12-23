import { z } from 'zod';
import { ALLERGENS, DIETS } from '../types.js';

export const allergenSchema = z.enum(ALLERGENS);
export const dietSchema = z.enum(DIETS as [string, ...string[]]);
export const vegTypeSchema = z.enum(['veg', 'egg', 'nonveg']);

export const dishSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number(),
  veg_type: vegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(allergenSchema),
  prep_minutes: z.number(),
  rating: z.number(),
  safe: z.boolean(),
  blocked_reasons: z.array(z.string()),
  eta_minutes: z.number(),
});

export const restaurantResultSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  is_open: z.boolean(),
  open_hours: z.string(),
  price_band: z.number(),
  eta_minutes: z.number(),
  delivery_fee: z.number(),
  description: z.string(),
  description_flagged: z.boolean(),
  matching_dishes: z.number(),
  safe_dish_count: z.number(),
  best_dish: dishSummarySchema.nullable(),
});

export const cartItemSchema = z.object({
  dishId: z.string(),
  name: z.string(),
  quantity: z.number(),
  unitPrice: z.number(),
  lineTotal: z.number(),
  vegType: vegTypeSchema,
  jainFriendly: z.boolean(),
  spiceLevel: z.number(),
  allergens: z.array(allergenSchema),
  prepMinutes: z.number(),
});

export const cartSchema = z.object({
  cartId: z.string().nullable(),
  restaurant: z
    .object({ id: z.string(), name: z.string(), city: z.string(), cuisine: z.string() })
    .nullable(),
  items: z.array(cartItemSchema),
  itemCount: z.number(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  etaMinutes: z.number().nullable(),
  budget: z.number(),
  warnings: z.array(z.string()),
});

export const orderStatusSchema = z.enum([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
]);

export const orderSchema = z.object({
  id: z.string(),
  status: orderStatusSchema,
  restaurant: z.object({ id: z.string(), name: z.string(), city: z.string() }).nullable(),
  items: z.array(cartItemSchema.extend({ dishId: z.string() })),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  etaMinutes: z.number(),
  address: z.string(),
  placedAt: z.string(),
  updatedAt: z.string(),
  canCancel: z.boolean(),
  timeline: z.array(
    z.object({ status: orderStatusSchema, at: z.string(), note: z.string().nullable() }),
  ),
});

export const searchInputSchema = z.object({
  query: z
    .string()
    .optional()
    .describe('Free text matched against restaurant name, cuisine and dish names.'),
  city: z.string().optional().describe('Defaults to the authenticated user city.'),
  cuisine: z.string().optional(),
  veg: z.boolean().optional().describe('Only restaurants with vegetarian dishes.'),
  jain: z.boolean().optional().describe('Only restaurants with Jain-friendly dishes.'),
  max_price: z.number().optional().describe('Maximum dish price in rupees.'),
  min_rating: z.number().optional(),
  max_eta_minutes: z.number().optional(),
  open_now: z.boolean().optional().default(true),
  spice_min: z.number().min(0).max(5).optional(),
  spice_max: z.number().min(0).max(5).optional(),
  exclude_allergens: z.array(allergenSchema).optional(),
  limit: z.number().min(1).max(25).optional().default(10),
});

export const searchOutputSchema = z.object({
  count: z.number(),
  city: z.string(),
  restaurants: z.array(restaurantResultSchema),
  note: z.string(),
});

export const menuInputSchema = z.object({
  restaurant_id: z.string().describe('Restaurant id such as R001.'),
  veg_only: z.boolean().optional(),
  jain_only: z.boolean().optional(),
  safe_only: z.boolean().optional().describe('Only dishes that pass the user diet/allergen guardrails.'),
  max_price: z.number().optional(),
  exclude_allergens: z.array(allergenSchema).optional(),
  limit: z.number().min(1).max(100).optional(),
});

export const menuOutputSchema = z.object({
  restaurant: restaurantResultSchema.nullable(),
  dishes: z.array(dishSummarySchema),
  count: z.number(),
});

export const addToCartInputSchema = z.object({
  dish_id: z.string().describe('Dish id such as D0001.'),
  quantity: z.number().int().min(1).max(50).optional().default(1),
});

export const addToCartOutputSchema = z.object({
  ok: z.literal(true),
  added: cartItemSchema,
  cart: cartSchema,
  message: z.string(),
});

export const viewCartOutputSchema = z.object({ cart: cartSchema });

export const previewOutputSchema = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  requires_extra_confirmation: z.boolean(),
  cart: cartSchema,
  warnings: z.array(z.string()),
  message: z.string(),
});

export const placeOrderInputSchema = z.object({
  confirmation_id: z
    .string()
    .describe('The id returned by preview_order. Required: place_order never works without it.'),
  confirm_above_2000: z
    .boolean()
    .optional()
    .default(false)
    .describe('Must be true only after the user explicitly confirmed a subtotal above ₹2,000.'),
});

export const placeOrderOutputSchema = z.object({
  order: orderSchema,
  message: z.string(),
});

export const trackOrderInputSchema = z.object({
  order_id: z.string().describe('Order id such as TWG-ABC12.'),
});

export const trackOrderOutputSchema = z.object({ order: orderSchema });

export const cancelOrderInputSchema = z.object({
  order_id: z.string(),
  reason: z.string().optional(),
});

export const cancelOrderOutputSchema = z.object({ order: orderSchema, message: z.string() });

export const updateCartItemInputSchema = z.object({
  dish_id: z.string(),
  quantity: z.number().int().min(0).max(50).describe('Set to 0 to remove the dish.'),
});

export const updateCartItemOutputSchema = z.object({ cart: cartSchema });

export const clearCartOutputSchema = z.object({ cart: cartSchema });

export const profileOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  diet: z.string(),
  allergens: z.array(z.string()),
  budget: z.number(),
  address: z.string(),
  usual: z.object({
    restaurant: z.object({ id: z.string(), name: z.string() }).nullable(),
    items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number() })),
  }),
});

// ---------------------------------------------------------------- weather / time-of-day suggestions

export const weatherConditionSchema = z.enum([
  'clear',
  'cloudy',
  'rain',
  'drizzle',
  'thunderstorm',
  'fog',
  'snow',
  'hot',
  'cold',
]);

export const suggestionsInputSchema = z.object({
  occasion: z
    .enum(['breakfast', 'lunch', 'snack', 'dinner', 'late_night'])
    .optional()
    .describe('Meal to suggest for. Defaults to the current time of day in India (IST).'),
  weather_hint: z
    .enum(['rain', 'hot', 'cold', 'clear', 'cloudy'])
    .optional()
    .describe('What the weather feels like to the user, e.g. rain or hot. Defaults to live weather for their city.'),
  budget: z
    .number()
    .min(30)
    .max(100000)
    .optional()
    .describe('Optional per-dish budget in rupees; suggestions above it are filtered out.'),
});

export const suggestionRestaurantSchema = z.object({
  id: z.string(),
  name: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  eta_minutes: z.number(),
  delivery_fee: z.number(),
  is_open: z.boolean(),
});

export const suggestionItemSchema = z.object({
  dish_id: z.string(),
  dish_name: z.string(),
  price: z.number(),
  veg_type: vegTypeSchema,
  spice_level: z.number(),
  safe: z.boolean(),
  eta_minutes: z.number(),
  rating: z.number(),
  why: z.string(),
  tags: z.array(z.string()),
  restaurant: suggestionRestaurantSchema,
});

export const suggestionsOutputSchema = z.object({
  generated_at: z.string(),
  city: z.string(),
  time: z.object({
    slot: z.enum(['breakfast', 'lunch', 'snack', 'dinner', 'late_night']),
    label: z.string(),
    greeting: z.string(),
    emoji: z.string(),
    tagline: z.string(),
    hour: z.number(),
    minute: z.number(),
    is_late_night: z.boolean(),
  }),
  weather: z.object({
    condition: weatherConditionSchema,
    label: z.string(),
    emoji: z.string(),
    temp_c: z.number(),
    description: z.string(),
    source: z.enum(['live', 'simulated']),
    city: z.string(),
    fetched_at: z.string(),
    advice: z.string(),
    effective_condition: weatherConditionSchema,
    effective_label: z.string(),
    effective_emoji: z.string(),
    overridden: z.boolean(),
    effective_advice: z.string(),
  }),
  meal: z.object({
    slot: z.enum(['breakfast', 'lunch', 'snack', 'dinner', 'late_night']),
    label: z.string(),
    emoji: z.string(),
    tagline: z.string(),
    overridden: z.boolean(),
  }),
  headline: z.string(),
  tips: z.array(z.string()),
  safe_note: z.string(),
  suggestions: z.array(suggestionItemSchema),
});

// ---------------------------------------------------------------- group orders

export const groupMemberViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  diet: dietSchema,
  allergens: z.array(allergenSchema),
  is_host: z.boolean(),
  joined_at: z.string(),
  item_count: z.number(),
  subtotal: z.number(),
});

export const groupItemViewSchema = z.object({
  id: z.string(),
  dish_id: z.string(),
  name: z.string(),
  quantity: z.number(),
  unit_price: z.number(),
  line_total: z.number(),
  veg_type: vegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(allergenSchema),
  member_id: z.string(),
  member_name: z.string(),
  added_at: z.string(),
});

export const groupViewSchema = z.object({
  id: z.string(),
  code: z.string(),
  status: z.enum(['OPEN', 'ORDERED', 'CANCELLED']),
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    rating: z.number(),
    is_open: z.boolean(),
    open_hours: z.string(),
    price_band: z.number(),
    eta_minutes: z.number(),
    delivery_fee: z.number(),
    description: z.string(),
    description_flagged: z.boolean(),
  }),
  host_name: z.string(),
  share_path: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  members: z.array(groupMemberViewSchema),
  items: z.array(groupItemViewSchema),
  summary: z.object({
    item_count: z.number(),
    line_count: z.number(),
    subtotal: z.number(),
    delivery_fee: z.number(),
    taxes: z.number(),
    total: z.number(),
    eta_minutes: z.number().nullable(),
    per_member: z.array(
      z.object({
        member_id: z.string(),
        name: z.string(),
        item_count: z.number(),
        subtotal: z.number(),
      }),
    ),
  }),
  order: z
    .object({
      id: z.string(),
      status: z.string(),
      eta_minutes: z.number(),
      total: z.number(),
      placed_at: z.string(),
    })
    .nullable(),
  is_open_for_items: z.boolean(),
});

export const createGroupOrderInputSchema = z.object({
  restaurant_id: z
    .string()
    .describe('Restaurant id such as R001. The group order and all friends share this restaurant.'),
});

export const createGroupOrderOutputSchema = z.object({
  code: z.string(),
  share_path: z.string(),
  message: z.string(),
  group: groupViewSchema,
});

export const groupOrderStatusInputSchema = z.object({
  code: z.string().describe('Group order share code, e.g. K7M2QX.'),
});

export const groupOrderStatusOutputSchema = z.object({
  group: groupViewSchema,
  share_path: z.string(),
});
