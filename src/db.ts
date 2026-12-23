import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import type { Allergen, Diet, Dish, Restaurant, User } from './types.js';

export type Db = DatabaseSync;

let dbInstance: Db | null = null;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  diet TEXT NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens TEXT NOT NULL DEFAULT '[]',
  budget INTEGER NOT NULL DEFAULT 500,
  address_label TEXT NOT NULL DEFAULT 'Home',
  address_line TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  cuisine TEXT NOT NULL,
  description TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  rating REAL NOT NULL,
  open_hours TEXT NOT NULL,
  is_open INTEGER NOT NULL,
  price_band INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);

CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  name TEXT NOT NULL,
  veg_type TEXT NOT NULL CHECK (veg_type IN ('veg','egg','nonveg')),
  jain_friendly INTEGER NOT NULL,
  spice_level INTEGER NOT NULL,
  allergens TEXT NOT NULL,
  price INTEGER NOT NULL,
  prep_minutes INTEGER NOT NULL,
  rating REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);

CREATE TABLE IF NOT EXISTS carts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  restaurant_id TEXT REFERENCES restaurants(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cart_items (
  cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  dish_id TEXT NOT NULL REFERENCES dishes(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  added_at TEXT NOT NULL,
  PRIMARY KEY (cart_id, dish_id)
);

CREATE TABLE IF NOT EXISTS confirmations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  cart_hash TEXT NOT NULL,
  restaurant_id TEXT,
  subtotal INTEGER NOT NULL,
  total INTEGER NOT NULL,
  requires_extra_confirmation INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  restaurant_id TEXT REFERENCES restaurants(id),
  status TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  delivery_fee INTEGER NOT NULL,
  taxes INTEGER NOT NULL,
  total INTEGER NOT NULL,
  eta_minutes INTEGER NOT NULL,
  address_label TEXT NOT NULL,
  address_line TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  confirmation_id TEXT,
  cancel_reason TEXT,
  placed_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

CREATE TABLE IF NOT EXISTS order_items (
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  veg_type TEXT NOT NULL,
  jain_friendly INTEGER NOT NULL,
  allergens TEXT NOT NULL,
  prep_minutes INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  at TEXT NOT NULL,
  note TEXT
);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  state TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS group_orders (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  host_user_id TEXT NOT NULL REFERENCES users(id),
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ORDERED','CANCELLED')),
  order_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_orders_host ON group_orders(host_user_id);

CREATE TABLE IF NOT EXISTS group_members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  user_id TEXT,
  name TEXT NOT NULL,
  diet TEXT NOT NULL DEFAULT 'nonveg' CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens TEXT NOT NULL DEFAULT '[]',
  is_host INTEGER NOT NULL DEFAULT 0,
  token TEXT NOT NULL,
  joined_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_members_group ON group_members(group_id);

CREATE TABLE IF NOT EXISTS group_items (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
  dish_id TEXT NOT NULL REFERENCES dishes(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  added_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_items_group ON group_items(group_id);

CREATE TABLE IF NOT EXISTS group_confirmations (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  items_hash TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  total INTEGER NOT NULL,
  requires_extra_confirmation INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
`;

export function getDb(): Db {
  if (dbInstance) return dbInstance;
  const dbPath = config.dbPath;
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(process.cwd(), dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  seedIfEmpty(db);
  dbInstance = db;
  return db;
}

export function closeDb(): void {
  dbInstance?.close();
  dbInstance = null;
}

export function seedIfEmpty(db: Db): void {
  const row = db.prepare('SELECT COUNT(*) AS n FROM restaurants').get() as { n: number };
  if (row.n > 0) return;

  const dataDir = path.resolve(process.cwd(), 'data');
  const restaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'restaurants.json'), 'utf8'),
  ) as Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    lat: number;
    lng: number;
    rating: number;
    open_hours: string;
    is_open: boolean;
    price_band: number;
  }>;
  const dishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'dishes.json'), 'utf8'),
  ) as Array<{
    id: string;
    restaurant_id: string;
    name: string;
    veg_type: 'veg' | 'egg' | 'nonveg';
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
    price: number;
    prep_minutes: number;
    rating: number;
  }>;

  const insertRestaurant = db.prepare(`
    INSERT INTO restaurants (id,name,city,cuisine,description,lat,lng,rating,open_hours,is_open,price_band)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertDish = db.prepare(`
    INSERT INTO dishes (id,restaurant_id,name,veg_type,jain_friendly,spice_level,allergens,price,prep_minutes,rating)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `);

  db.exec('BEGIN');
  try {
    for (const r of restaurants) {
      insertRestaurant.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band,
      );
    }
    for (const d of dishes) {
      insertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens),
        d.price,
        d.prep_minutes,
        d.rating,
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function all<T>(sql: string, ...params: unknown[]): T[] {
  return getDb().prepare(sql).all(...(params as never[])) as T[];
}

export function one<T>(sql: string, ...params: unknown[]): T | undefined {
  return getDb().prepare(sql).get(...(params as never[])) as T | undefined;
}

export function run(sql: string, ...params: unknown[]) {
  return getDb().prepare(sql).run(...(params as never[]));
}

export function transaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string | null;
  name: string;
  city: string;
  diet: Diet;
  allergens: string;
  budget: number;
  address_label: string;
  address_line: string;
  lat: number;
  lng: number;
  created_at: string;
}

interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
}

interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: number;
  spice_level: number;
  allergens: string;
  price: number;
  prep_minutes: number;
  rating: number;
}

export function mapUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: row.city,
    diet: row.diet,
    allergens: JSON.parse(row.allergens) as Allergen[],
    budget: row.budget,
    addressLabel: row.address_label,
    addressLine: row.address_line,
    lat: row.lat,
    lng: row.lng,
    createdAt: row.created_at,
  };
}

export function mapRestaurant(row: RestaurantRow): Restaurant {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: row.description,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    openHours: row.open_hours,
    isOpen: row.is_open === 1,
    priceBand: row.price_band,
  };
}

export function mapDish(row: DishRow): Dish {
  return {
    id: row.id,
    restaurantId: row.restaurant_id,
    name: row.name,
    vegType: row.veg_type,
    jainFriendly: row.jain_friendly === 1,
    spiceLevel: row.spice_level,
    allergens: JSON.parse(row.allergens) as Allergen[],
    price: row.price,
    prepMinutes: row.prep_minutes,
    rating: row.rating,
  };
}

export function getUserById(id: string): User | undefined {
  const row = one<UserRow>('SELECT * FROM users WHERE id = ?', id);
  return row ? mapUser(row) : undefined;
}

export function getUserByEmail(email: string): UserRow | undefined {
  return one<UserRow>('SELECT * FROM users WHERE lower(email) = lower(?)', email);
}

export function getRestaurant(id: string): Restaurant | undefined {
  const row = one<RestaurantRow>('SELECT * FROM restaurants WHERE id = ?', id);
  return row ? mapRestaurant(row) : undefined;
}

export function getDish(id: string): Dish | undefined {
  const row = one<DishRow>('SELECT * FROM dishes WHERE id = ?', id);
  return row ? mapDish(row) : undefined;
}

export function getDishesForRestaurant(id: string): Dish[] {
  return all<DishRow>('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY price', id).map(mapDish);
}

export function getRestaurantsInCity(city: string): Restaurant[] {
  return all<RestaurantRow>(
    'SELECT * FROM restaurants WHERE city = ? ORDER BY rating DESC',
    city,
  ).map(mapRestaurant);
}
