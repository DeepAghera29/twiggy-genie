import {
  all,
  getDish,
  getRestaurant,
  getUserById,
  one,
  run,
  transaction,
} from '../db.js';
import { AppError } from '../errors.js';
import { DIETS, type Allergen, type Diet, type OrderView, type User } from '../types.js';
import {
  deliveryFee,
  formatRupees,
  groupCode,
  haversineKm,
  newId,
  orderId,
  parseAllergens,
  sha256,
  taxesFor,
  travelMinutes,
} from '../util.js';
import { validateDish } from './guardrails.js';
import { sanitizeDescription } from './sanitize.js';
import { advanceOrder, getMenu, trackOrder, type DishSummary, type RestaurantResult } from './commerce.js';

export type GroupStatus = 'OPEN' | 'ORDERED' | 'CANCELLED';

interface GroupRow {
  id: string;
  code: string;
  host_user_id: string;
  restaurant_id: string;
  status: GroupStatus;
  order_id: string | null;
  created_at: string;
  updated_at: string;
}

interface MemberRow {
  id: string;
  group_id: string;
  user_id: string | null;
  name: string;
  diet: Diet;
  allergens: string;
  is_host: number;
  token: string;
  joined_at: string;
}

interface GroupItemRow {
  id: string;
  group_id: string;
  member_id: string;
  dish_id: string;
  quantity: number;
  added_at: string;
  name: string;
  unit_price: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: number;
  spice_level: number;
  allergens: string;
  prep_minutes: number;
  member_name: string;
}

interface GroupConfirmationRow {
  id: string;
  group_id: string;
  user_id: string;
  items_hash: string;
  subtotal: number;
  total: number;
  requires_extra_confirmation: number;
  created_at: string;
  expires_at: string;
  used: number;
}

export interface GroupMemberView {
  id: string;
  name: string;
  diet: Diet;
  allergens: Allergen[];
  is_host: boolean;
  joined_at: string;
  item_count: number;
  subtotal: number;
}

export interface GroupItemView {
  id: string;
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: Allergen[];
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
  members: GroupMemberView[];
  items: GroupItemView[];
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
  order: {
    id: string;
    status: string;
    eta_minutes: number;
    total: number;
    placed_at: string;
  } | null;
  is_open_for_items: boolean;
}

export interface GroupViewer {
  member_id: string;
  name: string;
  diet: Diet;
  allergens: Allergen[];
  is_host: boolean;
}

export interface GroupActorOptions {
  hostUser?: User | null;
  memberToken?: string | null;
}

export interface GroupActor {
  member: MemberRow;
  isHost: boolean;
}

function memberPublic(member: MemberRow): GroupViewer {
  return {
    member_id: member.id,
    name: member.name,
    diet: member.diet,
    allergens: JSON.parse(member.allergens) as Allergen[],
    is_host: member.is_host === 1,
  };
}

function groupRow(codeOrId: string): GroupRow {
  const key = String(codeOrId ?? '').trim();
  const row = key
    ? one<GroupRow>(
        'SELECT * FROM group_orders WHERE code = ? OR id = ?',
        key.toUpperCase(),
        key,
      )
    : undefined;
  if (!row) throw new AppError('GROUP_NOT_FOUND', `No group order found for code "${key}".`, 404);
  return row;
}

function memberRows(groupId: string): MemberRow[] {
  return all<MemberRow>(
    'SELECT * FROM group_members WHERE group_id = ? ORDER BY is_host DESC, joined_at, name',
    groupId,
  );
}

function itemRows(groupId: string): GroupItemRow[] {
  return all<GroupItemRow>(
    `SELECT gi.id, gi.group_id, gi.member_id, gi.dish_id, gi.quantity, gi.added_at,
            d.name, d.price AS unit_price, d.veg_type, d.jain_friendly, d.spice_level,
            d.allergens, d.prep_minutes, m.name AS member_name
     FROM group_items gi
     JOIN dishes d ON d.id = gi.dish_id
     JOIN group_members m ON m.id = gi.member_id
     WHERE gi.group_id = ?
     ORDER BY m.is_host DESC, m.joined_at, m.name, gi.added_at, d.name`,
    groupId,
  );
}

function totalsFor(
  group: GroupRow,
  host: User,
  rows: GroupItemRow[],
): {
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number | null;
} {
  const restaurant = getRestaurant(group.restaurant_id);
  const subtotal = rows.reduce((sum, r) => sum + r.unit_price * r.quantity, 0);
  const fee = restaurant ? deliveryFee(restaurant.priceBand) : 0;
  const taxes = taxesFor(subtotal);
  let eta: number | null = null;
  if (restaurant && rows.length > 0) {
    const km = haversineKm(host.lat, host.lng, restaurant.lat, restaurant.lng);
    eta = Math.max(...rows.map((r) => r.prep_minutes)) + travelMinutes(km);
  }
  return {
    subtotal,
    delivery_fee: fee,
    taxes,
    total: subtotal + fee + taxes,
    eta_minutes: eta,
  };
}

function itemsHash(group: GroupRow, rows: GroupItemRow[], subtotal: number): string {
  return sha256(
    JSON.stringify({
      g: group.id,
      r: group.restaurant_id,
      i: rows
        .map((r) => [r.member_id, r.dish_id, r.quantity] as const)
        .sort((a, b) => `${a[0]}:${a[1]}`.localeCompare(`${b[0]}:${b[1]}`)),
      s: subtotal,
    }),
  );
}

function buildGroupView(group: GroupRow): GroupView {
  const host = getUserById(group.host_user_id);
  if (!host) throw new AppError('GROUP_NOT_FOUND', 'The group host no longer exists.', 404);
  const restaurant = getRestaurant(group.restaurant_id);
  if (!restaurant) throw new AppError('RESTAURANT_NOT_FOUND', 'The group restaurant no longer exists.', 404);
  const rows = itemRows(group.id);
  const members = memberRows(group.id);
  const totals = totalsFor(group, host, rows);
  const sanitized = sanitizeDescription(restaurant.description);
  const km = haversineKm(host.lat, host.lng, restaurant.lat, restaurant.lng);

  const items: GroupItemView[] = rows.map((r) => ({
    id: r.id,
    dish_id: r.dish_id,
    name: r.name,
    quantity: r.quantity,
    unit_price: r.unit_price,
    line_total: r.unit_price * r.quantity,
    veg_type: r.veg_type,
    jain_friendly: r.jain_friendly === 1,
    spice_level: r.spice_level,
    allergens: JSON.parse(r.allergens) as Allergen[],
    member_id: r.member_id,
    member_name: r.member_name,
    added_at: r.added_at,
  }));

  const perMember = members.map((m) => {
    const mine = items.filter((i) => i.member_id === m.id);
    return {
      member_id: m.id,
      name: m.name,
      item_count: mine.reduce((n, i) => n + i.quantity, 0),
      subtotal: mine.reduce((n, i) => n + i.line_total, 0),
    };
  });

  const memberViews: GroupMemberView[] = members.map((m) => {
    const summary = perMember.find((p) => p.member_id === m.id)!;
    return {
      id: m.id,
      name: m.name,
      diet: m.diet,
      allergens: JSON.parse(m.allergens) as Allergen[],
      is_host: m.is_host === 1,
      joined_at: m.joined_at,
      item_count: summary.item_count,
      subtotal: summary.subtotal,
    };
  });

  let order: GroupView['order'] = null;
  if (group.order_id) {
    advanceOrder(group.order_id);
    const o = one<{
      id: string;
      status: string;
      eta_minutes: number;
      total: number;
      placed_at: string;
    }>('SELECT id, status, eta_minutes, total, placed_at FROM orders WHERE id = ?', group.order_id);
    if (o) {
      order = {
        id: o.id,
        status: o.status,
        eta_minutes: o.eta_minutes,
        total: o.total,
        placed_at: o.placed_at,
      };
    }
  }

  return {
    id: group.id,
    code: group.code,
    status: group.status,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      is_open: restaurant.isOpen,
      open_hours: restaurant.openHours,
      price_band: restaurant.priceBand,
      eta_minutes: travelMinutes(km),
      delivery_fee: deliveryFee(restaurant.priceBand),
      description: sanitized.text,
      description_flagged: sanitized.flagged,
    },
    host_name: host.name,
    share_path: `/?group=${group.code}`,
    created_at: group.created_at,
    updated_at: group.updated_at,
    members: memberViews,
    items,
    summary: {
      item_count: items.reduce((n, i) => n + i.quantity, 0),
      line_count: items.length,
      subtotal: totals.subtotal,
      delivery_fee: totals.delivery_fee,
      taxes: totals.taxes,
      total: totals.total,
      eta_minutes: totals.eta_minutes,
      per_member: perMember,
    },
    order,
    is_open_for_items: group.status === 'OPEN' && restaurant.isOpen,
  };
}

export function resolveGroupActor(group: GroupRow, opts: GroupActorOptions): GroupActor | null {
  if (opts.hostUser && opts.hostUser.id === group.host_user_id) {
    const hostMember = one<MemberRow>(
      'SELECT * FROM group_members WHERE group_id = ? AND is_host = 1',
      group.id,
    );
    if (hostMember) return { member: hostMember, isHost: true };
  }
  const token = opts.memberToken?.trim();
  if (token) {
    const member = one<MemberRow>(
      'SELECT * FROM group_members WHERE group_id = ? AND token = ?',
      group.id,
      token,
    );
    if (member) return { member, isHost: member.is_host === 1 };
  }
  return null;
}

function requireHost(group: GroupRow, hostUser: User | null | undefined): User {
  if (!hostUser) {
    throw new AppError('UNAUTHORIZED', 'Sign in as the group host to do that.', 401);
  }
  if (hostUser.id !== group.host_user_id) {
    throw new AppError(
      'GROUP_HOST_ONLY',
      'Only the host who started this group order can preview, place or cancel it.',
      403,
    );
  }
  return hostUser;
}

// ---------------------------------------------------------------------------- create / view

export function createGroup(
  host: User,
  restaurantId: string,
): { group: GroupView; member_token: string } {
  const restaurant = getRestaurant(restaurantId);
  if (!restaurant) {
    throw new AppError('RESTAURANT_NOT_FOUND', `No restaurant with id ${restaurantId}.`, 404);
  }
  if (!restaurant.isOpen) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${restaurant.name} is closed right now and cannot take group orders (hours: ${restaurant.openHours}).`,
      409,
    );
  }

  const id = newId('grp');
  const memberId = newId('gmb');
  const memberToken = newId('gmt');
  const now = new Date().toISOString();
  let code = groupCode();
  for (let i = 0; i < 12; i++) {
    const taken = one<{ id: string }>('SELECT id FROM group_orders WHERE code = ?', code);
    if (!taken) break;
    code = groupCode();
  }

  transaction(() => {
    run(
      `INSERT INTO group_orders (id,code,host_user_id,restaurant_id,status,order_id,created_at,updated_at)
       VALUES (?,?,?,?,'OPEN',NULL,?,?)`,
      id,
      code,
      host.id,
      restaurant.id,
      now,
      now,
    );
    run(
      `INSERT INTO group_members (id,group_id,user_id,name,diet,allergens,is_host,token,joined_at)
       VALUES (?,?,?,?,?,?,1,?,?)`,
      memberId,
      id,
      host.id,
      host.name,
      host.diet,
      JSON.stringify(host.allergens),
      memberToken,
      now,
    );
  });

  return { group: buildGroupView(groupRow(id)), member_token: memberToken };
}

export function getGroupView(
  code: string,
  opts: GroupActorOptions = {},
): { group: GroupView; viewer: GroupViewer | null } {
  const row = groupRow(code);
  const actor = resolveGroupActor(row, opts);
  return { group: buildGroupView(row), viewer: actor ? memberPublic(actor.member) : null };
}

export function getGroupMenu(
  code: string,
  opts: GroupActorOptions = {},
): {
  group: GroupView;
  viewer: GroupViewer | null;
  menu: { restaurant: RestaurantResult | null; dishes: DishSummary[]; count: number };
} {
  const row = groupRow(code);
  const host = getUserById(row.host_user_id);
  if (!host) throw new AppError('GROUP_NOT_FOUND', 'The group host no longer exists.', 404);
  const actor = resolveGroupActor(row, opts);
  const profile: User = actor
    ? {
        ...host,
        diet: actor.member.diet,
        allergens: JSON.parse(actor.member.allergens) as Allergen[],
      }
    : { ...host, diet: 'nonveg', allergens: [] };
  const menu = getMenu(profile, row.restaurant_id);
  return {
    group: buildGroupView(row),
    viewer: actor ? memberPublic(actor.member) : null,
    menu,
  };
}

// ---------------------------------------------------------------------------- join

export function joinGroup(
  code: string,
  input: { name: string; diet?: string; allergens?: string[] },
  memberToken?: string | null,
): { member: GroupViewer; member_token: string; group: GroupView } {
  const row = groupRow(code);
  if (row.status !== 'OPEN') {
    throw new AppError('GROUP_CLOSED', 'This group order is closed and no longer accepting members.', 409);
  }
  const name = String(input.name ?? '').trim().slice(0, 40);
  if (name.length < 1) {
    throw new AppError('INVALID_NAME', 'Tell us your name so friends know whose items are whose.', 400);
  }
  const diet = (DIETS as string[]).includes(input.diet ?? '')
    ? (input.diet as Diet)
    : 'nonveg';
  const allergens = parseAllergens(input.allergens ?? []);

  // Re-joining with the same browser token updates that member instead of duplicating them.
  if (memberToken) {
    const existing = one<MemberRow>(
      'SELECT * FROM group_members WHERE group_id = ? AND token = ?',
      row.id,
      memberToken,
    );
    if (existing) {
      run(
        'UPDATE group_members SET name = ?, diet = ?, allergens = ? WHERE id = ?',
        name,
        diet,
        JSON.stringify(allergens),
        existing.id,
      );
      const fresh = one<MemberRow>('SELECT * FROM group_members WHERE id = ?', existing.id)!;
      run('UPDATE group_orders SET updated_at = ? WHERE id = ?', new Date().toISOString(), row.id);
      return {
        member: memberPublic(fresh),
        member_token: fresh.token,
        group: buildGroupView(groupRow(row.id)),
      };
    }
  }

  const count = all<{ id: string }>('SELECT id FROM group_members WHERE group_id = ?', row.id).length;
  if (count >= 12) {
    throw new AppError('GROUP_FULL', 'This group already has 12 people — start a new group order.', 422);
  }

  const id = newId('gmb');
  const token = newId('gmt');
  const now = new Date().toISOString();
  transaction(() => {
    run(
      `INSERT INTO group_members (id,group_id,user_id,name,diet,allergens,is_host,token,joined_at)
       VALUES (?,?,?,?,?,?,0,?,?)`,
      id,
      row.id,
      null,
      name,
      diet,
      JSON.stringify(allergens),
      token,
      now,
    );
    run('UPDATE group_orders SET updated_at = ? WHERE id = ?', now, row.id);
  });
  return {
    member: memberPublic(one<MemberRow>('SELECT * FROM group_members WHERE id = ?', id)!),
    member_token: token,
    group: buildGroupView(groupRow(row.id)),
  };
}

// ---------------------------------------------------------------------------- items

function memberRestrictions(member: MemberRow): Pick<User, 'diet' | 'allergens'> {
  return { diet: member.diet, allergens: JSON.parse(member.allergens) as Allergen[] };
}

export function addGroupItem(
  code: string,
  opts: GroupActorOptions,
  dishId: string,
  quantity = 1,
): { item: GroupItemView; group: GroupView } {
  const row = groupRow(code);
  if (row.status !== 'OPEN') {
    throw new AppError('GROUP_CLOSED', 'This group order is no longer accepting items.', 409);
  }
  const actor = resolveGroupActor(row, opts);
  if (!actor) {
    throw new AppError('GROUP_MEMBER_REQUIRED', 'Join the group with your name before adding items.', 401);
  }
  const dish = getDish(dishId);
  if (!dish) throw new AppError('DISH_NOT_FOUND', `No dish with id ${dishId}.`, 404);
  const restaurant = getRestaurant(row.restaurant_id);
  if (!restaurant) throw new AppError('RESTAURANT_NOT_FOUND', 'Group restaurant missing.', 404);
  if (!restaurant.isOpen) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${restaurant.name} is closed right now and cannot take orders (hours: ${restaurant.openHours}).`,
      409,
    );
  }
  if (dish.restaurantId !== row.restaurant_id) {
    const from = getRestaurant(dish.restaurantId)?.name ?? 'another restaurant';
    throw new AppError(
      'DISH_WRONG_RESTAURANT',
      `"${dish.name}" is from ${from}; this group is ordering from ${restaurant.name}.`,
      422,
    );
  }

  const violations = validateDish(dish, memberRestrictions(actor.member));
  if (violations.length > 0) {
    throw new AppError(
      'GUARDRAIL_BLOCKED',
      `Cannot add "${dish.name}" for ${actor.member.name}: ${violations.map((v) => v.message).join(' ')}`,
      422,
      { violations, member: actor.member.name },
    );
  }

  const qty = Math.round(quantity);
  if (!Number.isFinite(qty) || qty < 1) {
    throw new AppError('INVALID_QUANTITY', 'Quantity must be a positive integer.', 422);
  }
  const existing = one<{ id: string; quantity: number }>(
    'SELECT id, quantity FROM group_items WHERE group_id = ? AND member_id = ? AND dish_id = ?',
    row.id,
    actor.member.id,
    dish.id,
  );
  const newQty = (existing?.quantity ?? 0) + qty;
  if (newQty > 50) {
    throw new AppError('INVALID_QUANTITY', 'Maximum quantity per dish is 50.', 422);
  }

  const now = new Date().toISOString();
  let itemId = existing?.id ?? '';
  transaction(() => {
    if (existing) {
      run('UPDATE group_items SET quantity = ? WHERE id = ?', newQty, existing.id);
    } else {
      itemId = newId('git');
      run(
        'INSERT INTO group_items (id,group_id,member_id,dish_id,quantity,added_at) VALUES (?,?,?,?,?,?)',
        itemId,
        row.id,
        actor.member.id,
        dish.id,
        qty,
        now,
      );
    }
    run('UPDATE group_orders SET updated_at = ? WHERE id = ?', now, row.id);
  });

  const view = buildGroupView(groupRow(row.id));
  return { item: view.items.find((i) => i.id === itemId)!, group: view };
}

export function updateGroupItem(
  code: string,
  opts: GroupActorOptions,
  itemId: string,
  quantity: number,
): { group: GroupView } {
  const row = groupRow(code);
  if (row.status !== 'OPEN') {
    throw new AppError('GROUP_CLOSED', 'This group order is no longer accepting changes.', 409);
  }
  const actor = resolveGroupActor(row, opts);
  if (!actor) {
    throw new AppError('GROUP_MEMBER_REQUIRED', 'Join the group with your name before changing items.', 401);
  }
  const item = one<{ id: string; member_id: string; dish_id: string }>(
    'SELECT id, member_id, dish_id FROM group_items WHERE id = ? AND group_id = ?',
    itemId,
    row.id,
  );
  if (!item) throw new AppError('GROUP_ITEM_NOT_FOUND', `No item ${itemId} in this group order.`, 404);
  if (!actor.isHost && actor.member.id !== item.member_id) {
    throw new AppError('GROUP_FORBIDDEN', 'You can only change items you added yourself.', 403);
  }
  const qty = Math.round(quantity);
  if (!Number.isFinite(qty) || qty < 0 || qty > 50) {
    throw new AppError('INVALID_QUANTITY', 'Quantity must be between 0 and 50.', 422);
  }
  const now = new Date().toISOString();
  if (qty === 0) {
    run('DELETE FROM group_items WHERE id = ?', item.id);
  } else {
    const owner = one<MemberRow>('SELECT * FROM group_members WHERE id = ?', item.member_id)!;
    const dish = getDish(item.dish_id)!;
    const violations = validateDish(dish, memberRestrictions(owner));
    if (violations.length > 0) {
      throw new AppError(
        'GUARDRAIL_BLOCKED',
        `Cannot set quantity for "${dish.name}" for ${owner.name}: ${violations.map((v) => v.message).join(' ')}`,
        422,
        { violations, member: owner.name },
      );
    }
    run('UPDATE group_items SET quantity = ? WHERE id = ?', qty, item.id);
  }
  run('UPDATE group_orders SET updated_at = ? WHERE id = ?', now, row.id);
  return { group: buildGroupView(groupRow(row.id)) };
}

// ---------------------------------------------------------------------------- preview / place / cancel

export interface GroupPreviewResult {
  confirmation_id: string;
  expires_at: string;
  requires_extra_confirmation: boolean;
  group: GroupView;
  items: GroupItemView[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  warnings: string[];
  message: string;
}

function validateGroupItems(row: GroupRow): GroupItemRow[] {
  const rows = itemRows(row.id);
  if (rows.length === 0) {
    throw new AppError(
      'GROUP_EMPTY',
      'Nobody has added anything yet — share the link and add a dish first.',
      422,
    );
  }
  const members = new Map(memberRows(row.id).map((m) => [m.id, m]));
  for (const r of rows) {
    const dish = getDish(r.dish_id);
    if (!dish) throw new AppError('DISH_NOT_FOUND', `Dish ${r.dish_id} no longer exists.`, 409);
    const member = members.get(r.member_id);
    if (!member) throw new AppError('GROUP_MEMBER_REQUIRED', 'A group member is missing.', 409);
    const violations = validateDish(dish, memberRestrictions(member));
    if (violations.length > 0) {
      throw new AppError(
        'GUARDRAIL_BLOCKED',
        `"${r.name}" for ${member.name} is blocked: ${violations.map((v) => v.message).join(' ')}`,
        422,
        { violations, member: member.name, dish_id: r.dish_id },
      );
    }
  }
  return rows;
}

function assertRestaurantOpen(row: GroupRow): void {
  const restaurant = getRestaurant(row.restaurant_id);
  if (!restaurant?.isOpen) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${restaurant?.name ?? 'This restaurant'} is closed right now and cannot take orders.`,
      409,
    );
  }
}

export function previewGroupOrder(hostUser: User | null | undefined, code: string): GroupPreviewResult {
  const row = groupRow(code);
  const host = requireHost(row, hostUser);
  if (row.status === 'ORDERED') {
    throw new AppError('GROUP_ALREADY_ORDERED', 'This group order has already been placed.', 409);
  }
  if (row.status !== 'OPEN') {
    throw new AppError('GROUP_CLOSED', 'This group order is closed.', 409);
  }
  assertRestaurantOpen(row);
  const rows = validateGroupItems(row);
  const totals = totalsFor(row, host, rows);
  const restaurant = getRestaurant(row.restaurant_id)!;
  const requiresExtra = totals.subtotal > 2000;

  const id = newId('cfm');
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + 10 * 60 * 1000);
  run(
    `INSERT INTO group_confirmations
     (id,group_id,user_id,items_hash,subtotal,total,requires_extra_confirmation,created_at,expires_at,used)
     VALUES (?,?,?,?,?,?,?,?,?,0)`,
    id,
    row.id,
    host.id,
    itemsHash(row, rows, totals.subtotal),
    totals.subtotal,
    totals.total,
    requiresExtra ? 1 : 0,
    createdAt.toISOString(),
    expiresAt.toISOString(),
  );

  const view = buildGroupView(groupRow(row.id));
  const warnings: string[] = [];
  if (requiresExtra) {
    warnings.push(
      `Group subtotal ${formatRupees(totals.subtotal)} is above ₹2,000. Confirm explicitly again before placing.`,
    );
  }
  if (host.budget > 0 && totals.subtotal > host.budget) {
    warnings.push(
      `Group subtotal ${formatRupees(totals.subtotal)} is above your usual budget of ${formatRupees(host.budget)}.`,
    );
  }

  return {
    confirmation_id: id,
    expires_at: expiresAt.toISOString(),
    requires_extra_confirmation: requiresExtra,
    group: view,
    items: view.items,
    subtotal: view.summary.subtotal,
    delivery_fee: view.summary.delivery_fee,
    taxes: view.summary.taxes,
    total: view.summary.total,
    eta_minutes: view.summary.eta_minutes ?? 30,
    warnings,
    message: requiresExtra
      ? `Group order at ${restaurant.name} totals ${formatRupees(view.summary.total)}. Subtotal is above ₹2,000, so an explicit second confirmation is required.`
      : `Group order at ${restaurant.name} totals ${formatRupees(view.summary.total)}. Confirm to place it.`,
  };
}

export function placeGroupOrder(
  hostUser: User | null | undefined,
  code: string,
  confirmationId: string,
  confirmAbove2000 = false,
): { order: OrderView; group: GroupView; message: string } {
  const row = groupRow(code);
  const host = requireHost(row, hostUser);
  if (row.status === 'ORDERED') {
    throw new AppError('GROUP_ALREADY_ORDERED', 'This group order has already been placed.', 409);
  }
  if (row.status !== 'OPEN') {
    throw new AppError('GROUP_CLOSED', 'This group order is closed.', 409);
  }
  const confirmation = one<GroupConfirmationRow>(
    'SELECT * FROM group_confirmations WHERE id = ? AND group_id = ? AND user_id = ?',
    confirmationId,
    row.id,
    host.id,
  );
  if (!confirmation) {
    throw new AppError(
      'INVALID_CONFIRMATION',
      'Invalid confirmation id. Preview the group order first and use the id it returns.',
      422,
    );
  }
  if (confirmation.used) {
    throw new AppError('CONFIRMATION_USED', 'This confirmation id has already been used.', 409);
  }
  if (new Date(confirmation.expires_at).getTime() < Date.now()) {
    throw new AppError('CONFIRMATION_EXPIRED', 'This confirmation id has expired. Preview the group order again.', 409);
  }
  assertRestaurantOpen(row);
  const rows = validateGroupItems(row);
  const totals = totalsFor(row, host, rows);
  const currentHash = itemsHash(row, rows, totals.subtotal);
  if (currentHash !== confirmation.items_hash) {
    throw new AppError(
      'ITEMS_CHANGED',
      'The group cart changed after preview_order. Preview the group order again for a fresh confirmation id.',
      409,
    );
  }
  if (confirmation.requires_extra_confirmation && !confirmAbove2000) {
    throw new AppError(
      'EXTRA_CONFIRMATION_REQUIRED',
      `Group subtotal ${formatRupees(totals.subtotal)} is above ₹2,000. Ask the host explicitly and retry with confirm_above_2000=true.`,
      422,
    );
  }

  const restaurant = getRestaurant(row.restaurant_id)!;
  const id = orderId();
  const now = new Date().toISOString();
  const eta = totals.eta_minutes ?? 30;
  transaction(() => {
    run(
      `INSERT INTO orders
       (id,user_id,restaurant_id,status,subtotal,delivery_fee,taxes,total,eta_minutes,address_label,address_line,lat,lng,confirmation_id,cancel_reason,placed_at,updated_at)
       VALUES (?,?,?,'PLACED',?,?,?,?,?,?,?,?,?,?,NULL,?,?)`,
      id,
      host.id,
      restaurant.id,
      totals.subtotal,
      totals.delivery_fee,
      totals.taxes,
      totals.total,
      eta,
      host.addressLabel,
      host.addressLine,
      host.lat,
      host.lng,
      confirmationId,
      now,
      now,
    );
    for (const r of rows) {
      run(
        `INSERT INTO order_items (order_id,dish_id,name,quantity,unit_price,veg_type,jain_friendly,allergens,prep_minutes)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        id,
        r.dish_id,
        r.name,
        r.quantity,
        r.unit_price,
        r.veg_type,
        r.jain_friendly,
        r.allergens,
        r.prep_minutes,
      );
    }
    run(
      'INSERT INTO order_events (order_id,status,at,note) VALUES (?,?,?,?)',
      id,
      'PLACED',
      now,
      `Group order placed by ${host.name}`,
    );
    run('UPDATE group_confirmations SET used = 1 WHERE id = ?', confirmationId);
    run(
      "UPDATE group_orders SET status = 'ORDERED', order_id = ?, updated_at = ? WHERE id = ?",
      id,
      now,
      row.id,
    );
  });

  const order = trackOrder(host, id);
  const group = buildGroupView(groupRow(row.id));
  return {
    order,
    group,
    message: `Group order ${id} placed at ${restaurant.name} for ${formatRupees(totals.total)}. ETA ${eta} minutes.`,
  };
}

export function cancelGroupOrder(
  hostUser: User | null | undefined,
  code: string,
): { group: GroupView } {
  const row = groupRow(code);
  requireHost(row, hostUser);
  if (row.status !== 'OPEN') {
    throw new AppError('GROUP_CLOSED', 'Only an open group order can be cancelled.', 409);
  }
  run("UPDATE group_orders SET status = 'CANCELLED', updated_at = ? WHERE id = ?", new Date().toISOString(), row.id);
  return { group: buildGroupView(groupRow(row.id)) };
}
