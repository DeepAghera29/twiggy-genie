export interface User {
  id: string;
  email: string;
  name: string;
  city: string;
  diet: string;
  allergens: string[];
  budget: number;
  address_label: string;
  address_line: string;
  lat: number;
  lng: number;
}

export interface CartItem {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
}

export interface Cart {
  cartId: string | null;
  restaurant: { id: string; name: string; city: string; cuisine: string } | null;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  etaMinutes: number | null;
  budget: number;
  warnings: string[];
}

export interface Preview {
  confirmation_id: string;
  expires_at: string;
  requires_extra_confirmation: boolean;
  cart: Cart;
  warnings: string[];
  message: string;
}

export interface PreviewState extends Preview {
  /** Where the confirmation id came from: the chat planner or the direct checkout drawer. */
  source: 'chat' | 'rest';
}

export interface Order {
  id: string;
  status: string;
  restaurant: { id: string; name: string; city: string } | null;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  etaMinutes: number;
  address: string;
  placedAt: string;
  updatedAt: string;
  canCancel: boolean;
  timeline: Array<{ status: string; at: string; note: string | null }>;
}

export interface ToolTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  ok?: boolean;
  summary?: string;
  duration?: number;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  tools?: ToolTrace[];
  streaming?: boolean;
}

export interface MetaCity {
  name: string;
  address: string;
}

export interface Meta {
  cities: MetaCity[];
  diets: string[];
  allergens: string[];
}

export interface Notice {
  id: number;
  text: string;
  tone?: 'info' | 'success' | 'error';
}

export interface DishSummary {
  id: string;
  name: string;
  price: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  rating: number;
  safe: boolean;
  blocked_reasons: string[];
  eta_minutes: number;
}

export interface RestaurantResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  is_open: boolean;
  open_hours: string;
  price_band: number;
  eta_minutes: number;
  delivery_fee: number;
  description: string;
  description_flagged: boolean;
  matching_dishes: number;
  safe_dish_count: number;
  best_dish: DishSummary | null;
}

export interface SearchResult {
  count: number;
  city: string;
  restaurants: RestaurantResult[];
  note: string;
}

export interface MenuResult {
  restaurant: RestaurantResult;
  dishes: DishSummary[];
  count: number;
}

export interface AddResult {
  ok: boolean;
  code?: string;
  message?: string;
}
