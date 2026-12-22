export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export const ALLERGENS = [
  'gluten',
  'tree_nut',
  'peanut',
  'soy',
  'dairy',
  'egg',
  'shellfish',
] as const;

export type Allergen = (typeof ALLERGENS)[number];

export const DIETS: Diet[] = ['veg', 'jain', 'eggetarian', 'nonveg'];

export interface CityInfo {
  name: string;
  lat: number;
  lng: number;
  addressLine: string;
}

/** City delivery hubs used for distance / ETA and as the default address. */
export const CITIES: Record<string, CityInfo> = {
  Bengaluru: { name: 'Bengaluru', lat: 12.968, lng: 77.5871, addressLine: '12 MG Road, Bengaluru' },
  Mumbai: { name: 'Mumbai', lat: 19.059, lng: 72.8782, addressLine: '44 Marine Drive, Mumbai' },
  Delhi: { name: 'Delhi', lat: 28.6225, lng: 77.2146, addressLine: '9 Connaught Place, Delhi' },
  Hyderabad: { name: 'Hyderabad', lat: 17.3892, lng: 78.4804, addressLine: '7 Banjara Hills, Hyderabad' },
  Pune: { name: 'Pune', lat: 18.5116, lng: 73.8745, addressLine: '21 FC Road, Pune' },
  Chennai: { name: 'Chennai', lat: 13.0689, lng: 80.2747, addressLine: '5 Anna Salai, Chennai' },
};

export interface User {
  id: string;
  email: string;
  name: string;
  city: string;
  diet: Diet;
  allergens: Allergen[];
  budget: number;
  addressLabel: string;
  addressLine: string;
  lat: number;
  lng: number;
  createdAt: string;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

export interface Dish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: Allergen[];
  price: number;
  prepMinutes: number;
  rating: number;
}

export interface CartItemView {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: Allergen[];
  prepMinutes: number;
}

export interface CartView {
  cartId: string | null;
  restaurant: { id: string; name: string; city: string; cuisine: string } | null;
  items: CartItemView[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  etaMinutes: number | null;
  budget: number;
  warnings: string[];
}

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface OrderView {
  id: string;
  status: OrderStatus;
  restaurant: { id: string; name: string; city: string } | null;
  items: Array<CartItemView & { dishId: string }>;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  etaMinutes: number;
  address: string;
  placedAt: string;
  updatedAt: string;
  canCancel: boolean;
  timeline: Array<{ status: OrderStatus; at: string; note: string | null }>;
}

export interface Violation {
  code: 'allergen' | 'diet' | 'closed' | 'budget' | 'limit';
  message: string;
  allergen?: Allergen;
}

export interface ToolCallTrace {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  summary: string;
  durationMs: number;
}
