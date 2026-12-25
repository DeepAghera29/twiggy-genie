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

export interface ChatOption {
  label: string;
  value: string;
  tone?: 'primary' | 'secondary';
  icon?: 'check' | 'x' | 'plus' | 'arrow';
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  tools?: ToolTrace[];
  options?: ChatOption[];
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

// ---------------------------------------------------------------- bonus types

export type MealSlot = 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'late_night';
export type WeatherHint = 'rain' | 'hot' | 'cold' | 'clear' | 'cloudy';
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
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    rating: number;
    eta_minutes: number;
    delivery_fee: number;
    is_open: boolean;
  };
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
  weather: {
    condition: WeatherCondition;
    label: string;
    emoji: string;
    temp_c: number;
    description: string;
    source: 'live' | 'simulated';
    city: string;
    fetched_at: string;
    advice: string;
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

export type GroupStatus = 'OPEN' | 'ORDERED' | 'CANCELLED';

export interface GroupViewer {
  member_id: string;
  name: string;
  diet: string;
  allergens: string[];
  is_host: boolean;
}

export interface GroupMember {
  id: string;
  name: string;
  diet: string;
  allergens: string[];
  is_host: boolean;
  joined_at: string;
  item_count: number;
  subtotal: number;
}

export interface GroupItem {
  id: string;
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  member_id: string;
  member_name: string;
  added_at: string;
}

export interface GroupView {
  id: string;
  code: string;
  status: GroupStatus;
  restaurant: {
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
  };
  host_name: string;
  share_path: string;
  created_at: string;
  updated_at: string;
  members: GroupMember[];
  items: GroupItem[];
  summary: {
    item_count: number;
    line_count: number;
    subtotal: number;
    delivery_fee: number;
    taxes: number;
    total: number;
    eta_minutes: number | null;
    per_member: Array<{ member_id: string; name: string; item_count: number; subtotal: number }>;
  };
  order: { id: string; status: string; eta_minutes: number; total: number; placed_at: string } | null;
  is_open_for_items: boolean;
}

export interface GroupState {
  group: GroupView;
  viewer: GroupViewer | null;
}

export interface GroupMenuResult extends GroupState {
  menu: {
    restaurant: RestaurantResult | null;
    dishes: DishSummary[];
    count: number;
  };
}

export interface GroupPreview {
  confirmation_id: string;
  expires_at: string;
  requires_extra_confirmation: boolean;
  group: GroupView;
  items: GroupItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  warnings: string[];
  message: string;
}
