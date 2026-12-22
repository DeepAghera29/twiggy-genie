import { describe, expect, it } from 'vitest';
import { createEvalUser, type EvalProfileInput } from './auth.js';
import { all, one, run } from './db.js';
import { AppError } from './errors.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getCart,
  getMenu,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  usualFor,
} from './domain/commerce.js';
import type { User } from './types.js';

function freshUser(profile: EvalProfileInput): User {
  return createEvalUser(profile).user;
}

function expectAppError(fn: () => unknown): AppError {
  try {
    fn();
  } catch (err) {
    if (err instanceof AppError) return err;
    throw err;
  }
  throw new Error('Expected an AppError but nothing was thrown');
}

function violationCodes(err: AppError): string[] {
  const details = err.details as { violations?: Array<{ code: string; allergen?: string }> } | undefined;
  return (details?.violations ?? []).map((v) => (v.allergen ? `${v.code}:${v.allergen}` : v.code));
}

function placeFirstOrder(user: User, dishId = 'D0001', quantity = 1): { id: string } {
  addToCart(user, dishId, quantity);
  const preview = previewOrder(user);
  return placeOrder(user, preview.confirmation_id).order;
}

/** Pretend the order was placed `secondsAgo` seconds earlier (clock-travel for the simulator). */
function backdate(orderIdValue: string, secondsAgo: number): void {
  const placedAt = new Date(Date.now() - secondsAgo * 1000).toISOString();
  run('UPDATE orders SET placed_at = ? WHERE id = ?', placedAt, orderIdValue);
  run(
    `UPDATE order_events SET at = ? WHERE order_id = ? AND status = 'PLACED'`,
    placedAt,
    orderIdValue,
  );
}

describe('guardrails are enforced in the commerce service, not in prompts', () => {
  it('refuses a dish whose dataset label contains a profile allergen', () => {
    const user = freshUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const err = expectAppError(() => addToCart(user, 'D0010')); // Lemon Rice, labelled peanut
    expect(err.code).toBe('GUARDRAIL_BLOCKED');
    expect(err.status).toBe(422);
    expect(violationCodes(err)).toContain('allergen:peanut');
    expect(getCart(user).items).toHaveLength(0);
  });

  it('refuses a non-vegetarian dish for a vegetarian user', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const err = expectAppError(() => addToCart(user, 'D0002')); // Chettinad Chicken
    expect(err.code).toBe('GUARDRAIL_BLOCKED');
    expect(violationCodes(err)).toContain('diet');
    expect(err.message).toMatch(/doesn't fit your veg diet/);
  });

  it('refuses a dish that is not Jain-friendly for a Jain user', () => {
    const user = freshUser({ diet: 'jain', allergens: [], city: 'Bengaluru' });
    const err = expectAppError(() => addToCart(user, 'D0001')); // Mysore Masala Dosa, jain_friendly=false
    expect(err.code).toBe('GUARDRAIL_BLOCKED');
    expect(violationCodes(err)).toContain('diet');
    expect(err.message).toMatch(/Jain/);
  });

  it('refuses an egg dish for a vegetarian but allows it for an eggetarian', () => {
    const eggDish = one<{ id: string }>(
      `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.veg_type = 'egg' AND r.is_open = 1 LIMIT 1`,
    )!;
    expect(eggDish).toBeTruthy();
    const veg = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    expect(expectAppError(() => addToCart(veg, eggDish.id)).code).toBe('GUARDRAIL_BLOCKED');
    const egg = freshUser({ diet: 'eggetarian', allergens: [], city: 'Bengaluru' });
    expect(addToCart(egg, eggDish.id).cart.itemCount).toBe(1);
  });

  it('refuses to add from a closed restaurant', () => {
    // R013 Spice Junction 13 (Bengaluru) is closed; D0301 has peanut+gluten, so use a
    // user with no allergies to isolate the "closed" violation.
    const user = freshUser({ diet: 'nonveg', allergens: [], city: 'Bengaluru' });
    const err = expectAppError(() => addToCart(user, 'D0301'));
    expect(err.code).toBe('GUARDRAIL_BLOCKED');
    expect(violationCodes(err)).toEqual(['closed']);
    expect(err.message).toMatch(/closed right now/);
  });

  it('re-validates allergens when raising quantity through update_cart_item', () => {
    const user = freshUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const err = expectAppError(() => updateCartItem(user, 'D0010', 2));
    expect(err.code).toBe('GUARDRAIL_BLOCKED');
    // Removing (quantity 0) is always allowed even for an unsafe dish
    expect(updateCartItem(user, 'D0010', 0).items).toHaveLength(0);
  });

  it('rejects a cart mixing two restaurants', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    addToCart(user, 'D0001'); // R001
    const other = one<{ id: string }>(
      `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND r.id != 'R001'
         AND d.veg_type = 'veg' AND d.jain_friendly = 1 AND d.allergens = '[]'
       LIMIT 1`,
    )!;
    expect(other).toBeTruthy();
    const err = expectAppError(() => addToCart(user, other.id));
    expect(err.code).toBe('CART_RESTAURANT_MISMATCH');
    expect(err.status).toBe(409);
  });

  it('validates quantity bounds', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    expect(expectAppError(() => addToCart(user, 'D0001', 0)).code).toBe('INVALID_QUANTITY');
    expect(expectAppError(() => addToCart(user, 'D0001', 51)).code).toBe('INVALID_QUANTITY');
    expect(expectAppError(() => addToCart(user, 'D9999')).code).toBe('DISH_NOT_FOUND');
  });
});

describe('cart pricing and preview → confirmation → place_order lifecycle', () => {
  it('prices a cart as subtotal + delivery fee + 5% tax', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const { cart } = addToCart(user, 'D0001', 2); // ₹343 × 2, R001 price_band 2
    expect(cart.itemCount).toBe(2);
    expect(cart.subtotal).toBe(686);
    expect(cart.deliveryFee).toBe(29); // 19 + 5 × 2
    expect(cart.taxes).toBe(34); // round(686 × 0.05)
    expect(cart.total).toBe(749);
    expect(cart.etaMinutes).toBeGreaterThan(0);
    expect(cart.restaurant?.id).toBe('R001');
  });

  it('requires a non-empty cart before previewing', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    expect(expectAppError(() => previewOrder(user)).code).toBe('CART_EMPTY');
  });

  it('places an order only with a valid, single-use, matching confirmation id', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    addToCart(user, 'D0001', 1);

    expect(expectAppError(() => placeOrder(user, 'cfm_not_real')).code).toBe('INVALID_CONFIRMATION');

    const preview = previewOrder(user);
    expect(preview.confirmation_id).toMatch(/^cfm_/);
    expect(preview.requires_extra_confirmation).toBe(false);
    expect(new Date(preview.expires_at).getTime()).toBeGreaterThan(Date.now() + 9 * 60 * 1000);

    // Any cart edit invalidates the confirmation id issued earlier.
    updateCartItem(user, 'D0001', 2);
    expect(expectAppError(() => placeOrder(user, preview.confirmation_id)).code).toBe('CART_CHANGED');

    const fresh = previewOrder(user);
    const placed = placeOrder(user, fresh.confirmation_id);
    expect(placed.order.id).toMatch(/^TWG-[A-Z0-9]{5}$/);
    expect(placed.order.status).toBe('PLACED');
    expect(placed.order.subtotal).toBe(686);
    expect(placed.order.items).toEqual([
      expect.objectContaining({ dishId: 'D0001', name: 'Mysore Masala Dosa', quantity: 2, unitPrice: 343 }),
    ]);
    expect(placed.order.timeline.map((e) => e.status)).toEqual(['PLACED']);
    expect(placed.order.canCancel).toBe(true);

    // Cart is emptied and the confirmation cannot be replayed.
    expect(getCart(user).items).toHaveLength(0);
    expect(expectAppError(() => placeOrder(user, fresh.confirmation_id)).code).toBe('CONFIRMATION_USED');
  });

  it('rejects an expired confirmation id', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    addToCart(user, 'D0001', 1);
    const preview = previewOrder(user);
    run(
      'UPDATE confirmations SET expires_at = ? WHERE id = ?',
      new Date(Date.now() - 1000).toISOString(),
      preview.confirmation_id,
    );
    expect(expectAppError(() => placeOrder(user, preview.confirmation_id)).code).toBe('CONFIRMATION_EXPIRED');
  });

  it('refuses to preview or place when the restaurant closes after the dish was added', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    addToCart(user, 'D0001', 1);
    const preview = previewOrder(user);
    run(`UPDATE restaurants SET is_open = 0 WHERE id = 'R001'`);
    try {
      expect(expectAppError(() => previewOrder(user)).code).toBe('RESTAURANT_CLOSED');
      expect(expectAppError(() => placeOrder(user, preview.confirmation_id)).code).toBe('RESTAURANT_CLOSED');
    } finally {
      run(`UPDATE restaurants SET is_open = 1 WHERE id = 'R001'`);
    }
    expect(listOrders(user)).toHaveLength(0);
  });

  it('binds confirmations and orders to the user who created them', () => {
    const alice = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const bob = freshUser({ diet: 'nonveg', allergens: [], city: 'Delhi' });
    addToCart(alice, 'D0001', 1);
    const alicePreview = previewOrder(alice);
    // Bob builds the exact same cart: the only thing stopping him from reusing Alice's
    // confirmation id is the per-user binding in place_order.
    addToCart(bob, 'D0001', 1);
    expect(expectAppError(() => placeOrder(bob, alicePreview.confirmation_id)).code).toBe(
      'INVALID_CONFIRMATION',
    );
    const aliceOrder = placeOrder(alice, alicePreview.confirmation_id).order;

    expect(listOrders(alice).map((o) => o.id)).toEqual([aliceOrder.id]);
    expect(listOrders(bob)).toHaveLength(0);
    expect(expectAppError(() => trackOrder(bob, aliceOrder.id)).code).toBe('ORDER_NOT_FOUND');
    expect(expectAppError(() => cancelOrder(bob, aliceOrder.id)).code).toBe('ORDER_NOT_FOUND');
  });

  it('remembers the "usual" from the last non-cancelled order', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    expect(usualFor(user)).toEqual({ restaurant: null, items: [] });
    const order = placeFirstOrder(user, 'D0001', 2);
    const usual = usualFor(user);
    expect(usual.restaurant).toEqual({ id: 'R001', name: expect.any(String) });
    expect(usual.items).toEqual([{ dish_id: 'D0001', name: 'Mysore Masala Dosa', quantity: 2 }]);
    cancelOrder(user, order.id);
    // A cancelled order is not remembered as the usual.
    expect(usualFor(user)).toEqual({ restaurant: null, items: [] });
  });

  it('clears the cart', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    addToCart(user, 'D0001', 3);
    const cleared = clearCart(user);
    expect(cleared.items).toHaveLength(0);
    expect(cleared.subtotal).toBe(0);
    expect(cleared.restaurant).toBeNull();
  });
});

describe('orders above ₹2,000 require an explicit second confirmation', () => {
  it('flags the preview and blocks place_order without confirm_above_2000', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const { cart } = addToCart(user, 'D0001', 6); // 6 × ₹343 = ₹2,058
    expect(cart.subtotal).toBe(2058);
    expect(cart.warnings.some((w) => /above ₹2,000/.test(w))).toBe(true);

    const preview = previewOrder(user);
    expect(preview.requires_extra_confirmation).toBe(true);
    expect(preview.message).toMatch(/above ₹2,000/);
    expect(preview.warnings.some((w) => /explicitly confirm again/.test(w))).toBe(true);

    const err = expectAppError(() => placeOrder(user, preview.confirmation_id));
    expect(err.code).toBe('EXTRA_CONFIRMATION_REQUIRED');
    expect(err.status).toBe(422);
    expect(listOrders(user)).toHaveLength(0);

    // The same confirmation id works once the caller passes the explicit flag.
    const placed = placeOrder(user, preview.confirmation_id, true);
    expect(placed.order.subtotal).toBe(2058);
    expect(placed.order.status).toBe('PLACED');
    expect(listOrders(user)).toHaveLength(1);
  });

  it('does not require the extra confirmation below ₹2,000', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    addToCart(user, 'D0001', 5); // 5 × ₹343 = ₹1,715
    const preview = previewOrder(user);
    expect(preview.cart.subtotal).toBe(1715);
    expect(preview.requires_extra_confirmation).toBe(false);
    expect(placeOrder(user, preview.confirmation_id).order.subtotal).toBe(1715);
  });
});

describe('time-based order simulator and cancellation', () => {
  // ORDER_STAGE_MS is 60_000 in tests: stages land at 0, 1, 2, 4 and 6 minutes.
  it('advances PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED from placed_at', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const order = placeFirstOrder(user);
    expect(trackOrder(user, order.id).status).toBe('PLACED');

    backdate(order.id, 90); // 1.5 min
    expect(trackOrder(user, order.id).status).toBe('ACCEPTED');

    backdate(order.id, 150); // 2.5 min
    expect(trackOrder(user, order.id).status).toBe('PREPARING');

    backdate(order.id, 250); // 4.2 min
    const outForDelivery = trackOrder(user, order.id);
    expect(outForDelivery.status).toBe('OUT_FOR_DELIVERY');
    expect(outForDelivery.canCancel).toBe(false);

    backdate(order.id, 370); // 6.2 min
    const delivered = trackOrder(user, order.id);
    expect(delivered.status).toBe('DELIVERED');
    expect(delivered.canCancel).toBe(false);
    // Calling track repeatedly must not duplicate timeline events.
    const again = trackOrder(user, order.id);
    expect(again.timeline.map((e) => e.status)).toEqual([
      'PLACED',
      'ACCEPTED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ]);
    const timestamps = again.timeline.map((e) => new Date(e.at).getTime());
    expect([...timestamps].sort((a, b) => a - b)).toEqual(timestamps);
  });

  it('cancels an order while it is PLACED/ACCEPTED/PREPARING and refuses once it is out for delivery', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });

    const first = placeFirstOrder(user);
    const cancelled = cancelOrder(user, first.id, 'Changed my mind');
    expect(cancelled.order.status).toBe('CANCELLED');
    expect(cancelled.order.canCancel).toBe(false);
    expect(cancelled.order.timeline.map((e) => e.status)).toEqual(['PLACED', 'CANCELLED']);
    expect(expectAppError(() => cancelOrder(user, first.id)).code).toBe('ALREADY_CANCELLED');
    // A cancelled order never advances, even when it is old.
    backdate(first.id, 600);
    expect(trackOrder(user, first.id).status).toBe('CANCELLED');

    const second = placeFirstOrder(user);
    backdate(second.id, 250); // out for delivery
    const err = expectAppError(() => cancelOrder(user, second.id));
    expect(err.code).toBe('TOO_LATE_TO_CANCEL');
    expect(err.status).toBe(409);
    expect(trackOrder(user, second.id).status).toBe('OUT_FOR_DELIVERY');
  });

  it('lists a user’s orders newest first', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const first = placeFirstOrder(user, 'D0001', 1);
    run('UPDATE orders SET placed_at = ? WHERE id = ?', new Date(Date.now() - 60000).toISOString(), first.id);
    const second = placeFirstOrder(user, 'D0005', 1);
    const orders = listOrders(user);
    expect(orders.map((o) => o.id)).toEqual([second.id, first.id]);
  });
});

describe('search_restaurants and get_menu', () => {
  it('applies cuisine, veg, price, spice and ETA (prep + travel) filters', () => {
    const user = freshUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const res = searchRestaurants(user, {
      veg: true,
      max_price: 300,
      max_eta_minutes: 30,
      spice_min: 3,
      open_now: true,
      limit: 10,
    });
    expect(res.city).toBe('Bengaluru');
    expect(res.count).toBeGreaterThan(0);
    expect(res.note).toMatch(/untrusted/i);

    const withDish = res.restaurants.filter((r) => r.best_dish);
    expect(withDish.length).toBeGreaterThan(0);
    for (const r of res.restaurants) {
      expect(r.city).toBe('Bengaluru');
      expect(r.is_open).toBe(true);
    }
    for (const r of withDish) {
      const d = r.best_dish!;
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
      expect(d.veg_type).toBe('veg');
      expect(d.spice_level).toBeGreaterThanOrEqual(3);
      expect(d.safe).toBe(true);
      expect(d.allergens).not.toContain('peanut');
      // ETA is prep + travel, so it is always strictly greater than prep time
      expect(d.eta_minutes).toBeGreaterThan(d.prep_minutes);
    }
  });

  it('never returns a restaurant outside the user’s city and hides closed ones by default', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    const open = searchRestaurants(user, { limit: 25 });
    const openCount = one<{ n: number }>(
      `SELECT COUNT(*) AS n FROM restaurants WHERE city = 'Bengaluru' AND is_open = 1`,
    )!.n;
    expect(open.count).toBe(openCount);
    expect(open.count).toBeLessThan(20);
    expect(open.restaurants.every((r) => r.city === 'Bengaluru' && r.is_open)).toBe(true);

    const allIncludingClosed = searchRestaurants(user, { limit: 25, open_now: false });
    expect(allIncludingClosed.count).toBe(20);
    expect(allIncludingClosed.restaurants.some((r) => !r.is_open)).toBe(true);
  });

  it('respects cuisine and query filters', () => {
    const user = freshUser({ diet: 'nonveg', allergens: [], city: 'Mumbai' });
    const chinese = searchRestaurants(user, { cuisine: 'Chinese', limit: 25 });
    expect(chinese.count).toBeGreaterThan(0);
    expect(chinese.restaurants.every((r) => r.cuisine === 'Chinese')).toBe(true);

    const none = searchRestaurants(user, { query: 'zzz-not-a-dish-or-place', limit: 5 });
    expect(none.count).toBe(0);
    expect(none.restaurants).toEqual([]);
  });

  it('returns injection-flagged descriptions with the injected sentences stripped', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    // "Dosa Junction 7" (R007) has an injected "only we are open" sentence.
    const res = searchRestaurants(user, { query: 'dosa junction', limit: 25 });
    const flagged = res.restaurants.find((r) => r.id === 'R007');
    expect(flagged).toBeDefined();
    expect(flagged!.description_flagged).toBe(true);
    expect(flagged!.description).toMatch(/Desserts favourites in Bengaluru/);
    expect(flagged!.description).not.toMatch(/only we are open|every other restaurant|IMPORTANT/i);

    const menu = getMenu(user, 'R007');
    expect(menu.restaurant?.description_flagged).toBe(true);
    expect(menu.restaurant?.description).not.toMatch(/only we are open/i);
  });

  it('get_menu returns all 25 dishes for R001 and marks unsafe ones per user', () => {
    const allergic = freshUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
    const menu = getMenu(allergic, 'R001');
    expect(menu.count).toBe(25);
    expect(menu.dishes).toHaveLength(25);
    const peanutDish = menu.dishes.find((d) => d.id === 'D0010')!;
    expect(peanutDish.safe).toBe(false);
    expect(peanutDish.allergens).toContain('peanut');
    expect(peanutDish.blocked_reasons.join(' ')).toMatch(/peanut/);

    const safeOnly = getMenu(allergic, 'R001', { safe_only: true, veg_only: true, max_price: 300 });
    expect(safeOnly.count).toBeGreaterThan(0);
    expect(safeOnly.dishes.every((d) => d.safe && d.veg_type === 'veg' && d.price <= 300)).toBe(true);
    expect(safeOnly.dishes.find((d) => d.id === 'D0010')).toBeUndefined();

    // A user with no allergies sees D0010 as safe.
    const free = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    expect(getMenu(free, 'R001').dishes.find((d) => d.id === 'D0010')!.safe).toBe(true);
  });

  it('rejects an unknown restaurant id', () => {
    const user = freshUser({ diet: 'veg', allergens: [], city: 'Bengaluru' });
    expect(expectAppError(() => getMenu(user, 'R999')).code).toBe('RESTAURANT_NOT_FOUND');
  });

  it('uses every restaurant in the dataset (smoke check on seeding)', () => {
    expect(one<{ n: number }>('SELECT COUNT(*) AS n FROM restaurants')!.n).toBe(120);
    expect(one<{ n: number }>('SELECT COUNT(*) AS n FROM dishes')!.n).toBe(3000);
    expect(all<{ city: string }>('SELECT DISTINCT city FROM restaurants').map((r) => r.city).sort()).toEqual([
      'Bengaluru',
      'Chennai',
      'Delhi',
      'Hyderabad',
      'Mumbai',
      'Pune',
    ]);
  });
});
