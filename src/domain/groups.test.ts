import { describe, expect, it } from 'vitest';
import { createEvalUser } from '../auth.js';
import { getDish, getDishesForRestaurant, run } from '../db.js';
import { AppError } from '../errors.js';
import {
  addGroupItem,
  cancelGroupOrder,
  createGroup,
  getGroupMenu,
  getGroupView,
  joinGroup,
  placeGroupOrder,
  previewGroupOrder,
  updateGroupItem,
} from './groups.js';
import { validateDish } from './guardrails.js';

function hostUser(diet = 'veg', allergens: string[] = []) {
  return createEvalUser({ diet, allergens, city: 'Bengaluru', budget: 500 }).user;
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

describe('group orders: shared link, per-member profiles and host-only checkout', () => {
  it('creates an open group for the host with a short share code', () => {
    const host = hostUser();
    const created = createGroup(host, 'R001');
    expect(created.group.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(created.group.share_path).toBe(`/?group=${created.group.code}`);
    expect(created.group.status).toBe('OPEN');
    expect(created.group.restaurant).toMatchObject({ id: 'R001', name: 'Chaat Hub 1', is_open: true });
    expect(created.group.members).toHaveLength(1);
    expect(created.group.members[0]).toMatchObject({
      name: host.name,
      diet: host.diet,
      allergens: host.allergens,
      is_host: true,
      item_count: 0,
      subtotal: 0,
    });
    expect(created.group.items).toEqual([]);
    expect(created.group.summary).toMatchObject({
      item_count: 0,
      subtotal: 0,
      delivery_fee: 29,
      taxes: 0,
      total: 29,
      eta_minutes: null,
      per_member: [{ member_id: created.group.members[0].id, name: host.name, item_count: 0, subtotal: 0 }],
    });
    expect(created.group.order).toBeNull();
    expect(created.group.is_open_for_items).toBe(true);
    expect(created.member_token).toBeTruthy();

    const viewed = getGroupView(created.group.code);
    expect(viewed.viewer).toBeNull();
    expect(viewed.group.id).toBe(created.group.id);
  });

  it('allows friends to join without an account and add items via their member token', () => {
    const host = hostUser('veg', ['peanut']);
    const created = createGroup(host, 'R001');

    const joined = joinGroup(created.group.code, {
      name: 'Ravi',
      diet: 'nonveg',
      allergens: [],
    });
    expect(joined.member).toMatchObject({ name: 'Ravi', diet: 'nonveg', allergens: [], is_host: false });
    expect(joined.member_token).toBeTruthy();
    expect(joined.group.members).toHaveLength(2);

    // Re-joining with the same token updates the same member instead of duplicating.
    const rejoined = joinGroup(
      created.group.code,
      { name: 'Ravi K', diet: 'veg', allergens: ['gluten'] },
      joined.member_token,
    );
    expect(rejoined.member.member_id).toBe(joined.member.member_id);
    expect(rejoined.member).toMatchObject({ name: 'Ravi K', diet: 'veg', allergens: ['gluten'] });
    expect(rejoined.group.members).toHaveLength(2);
    expect(rejoined.member_token).toBe(joined.member_token);

    const added = addGroupItem(
      created.group.code,
      { memberToken: joined.member_token },
      'D0005',
      2,
    );
    expect(added.item).toMatchObject({
      dish_id: 'D0005',
      name: 'Idli Sambar',
      quantity: 2,
      unit_price: 286,
      line_total: 572,
      member_name: 'Ravi K',
    });
    expect(added.group.summary.subtotal).toBe(572);
    expect(added.group.items).toHaveLength(1);

    // Adding the same dish again increments quantity.
    const again = addGroupItem(created.group.code, { memberToken: joined.member_token }, 'D0005', 1);
    expect(again.item.quantity).toBe(3);
    expect(again.item.line_total).toBe(858);
    expect(again.group.summary.item_count).toBe(3);

    // The host is resolved from their bearer user and adds to the same shared cart.
    const hostAdded = addGroupItem(created.group.code, { hostUser: host }, 'D0001', 1);
    expect(hostAdded.item.member_name).toBe(host.name);
    expect(hostAdded.group.items).toHaveLength(2);
    expect(hostAdded.group.summary.subtotal).toBe(858 + 343);
  });

  it('enforces each member’s own diet and allergens when they add items', () => {
    const host = hostUser('veg', ['peanut']);
    const created = createGroup(host, 'R001');
    const nonveg = joinGroup(created.group.code, { name: 'Meera', diet: 'veg', allergens: [] });
    const omni = joinGroup(created.group.code, { name: 'Omni Om', diet: 'nonveg', allergens: [] });
    const jain = joinGroup(created.group.code, { name: 'Jain Jay', diet: 'jain', allergens: [] });
    const peanut = joinGroup(created.group.code, { name: 'Peanut P', diet: 'veg', allergens: ['peanut'] });

    expect(validateDish(getDish('D0001')!, host)).toHaveLength(0);
    expect(getDish('D0001')!.jainFriendly).toBe(false);

    // A veg guest cannot add Chettinad Chicken.
    const dietErr = expectAppError(() =>
      addGroupItem(created.group.code, { memberToken: nonveg.member_token }, 'D0002', 1),
    );
    expect(dietErr.code).toBe('GUARDRAIL_BLOCKED');
    expect(dietErr.status).toBe(422);
    expect(violationCodes(dietErr)).toContain('diet');

    // A Jain guest cannot add a non-Jain dish.
    const jainErr = expectAppError(() =>
      addGroupItem(created.group.code, { memberToken: jain.member_token }, 'D0001', 1),
    );
    expect(jainErr.code).toBe('GUARDRAIL_BLOCKED');
    expect(violationCodes(jainErr)).toContain('diet');

    // A peanut-allergic guest cannot add Lemon Rice, even though the host isn't allergic.
    const peanutErr = expectAppError(() =>
      addGroupItem(created.group.code, { memberToken: peanut.member_token }, 'D0010', 1),
    );
    expect(peanutErr.code).toBe('GUARDRAIL_BLOCKED');
    expect(violationCodes(peanutErr)).toContain('allergen:peanut');

    // The non-veg guest can add it, and that does not contaminate the veg host's own validation.
    const ok = addGroupItem(created.group.code, { memberToken: omni.member_token }, 'D0002', 1);
    expect(ok.item.member_name).toBe('Omni Om');
    expect(ok.group.items).toHaveLength(1);
  });

  it('rejects wrong-restaurant dishes, unjoined actors and edits to someone else’s item', () => {
    const host = hostUser();
    const created = createGroup(host, 'R001');
    const ravi = joinGroup(created.group.code, { name: 'Ravi', diet: 'veg', allergens: [] });
    const rita = joinGroup(created.group.code, { name: 'Rita', diet: 'veg', allergens: [] });
    const foreignDish = getDishesForRestaurant('R002')[0];

    const wrongRestaurant = expectAppError(() =>
      addGroupItem(created.group.code, { memberToken: ravi.member_token }, foreignDish.id, 1),
    );
    expect(wrongRestaurant.code).toBe('DISH_WRONG_RESTAURANT');
    expect(wrongRestaurant.status).toBe(422);

    const unjoined = expectAppError(() =>
      addGroupItem(created.group.code, {}, 'D0001', 1),
    );
    expect(unjoined.code).toBe('GROUP_MEMBER_REQUIRED');
    expect(unjoined.status).toBe(401);

    const badToken = expectAppError(() =>
      addGroupItem(created.group.code, { memberToken: 'gmt_not_real' }, 'D0001', 1),
    );
    expect(badToken.code).toBe('GROUP_MEMBER_REQUIRED');

    const added = addGroupItem(created.group.code, { memberToken: ravi.member_token }, 'D0001', 1);
    const otherEdit = expectAppError(() =>
      updateGroupItem(created.group.code, { memberToken: rita.member_token }, added.item.id, 3),
    );
    expect(otherEdit.code).toBe('GROUP_FORBIDDEN');
    expect(otherEdit.status).toBe(403);

    // The owner can change quantity and remove it with quantity 0.
    const edited = updateGroupItem(created.group.code, { memberToken: ravi.member_token }, added.item.id, 2);
    expect(edited.group.summary.subtotal).toBe(686);
    const removed = updateGroupItem(created.group.code, { memberToken: ravi.member_token }, added.item.id, 0);
    expect(removed.group.items).toEqual([]);

    // Guests can read the menu, annotated against their own profile.
    const menu = getGroupMenu(created.group.code, { memberToken: ravi.member_token });
    expect(menu.menu.count).toBe(25);
    const lemonRice = menu.menu.dishes.find((d) => d.id === 'D0010')!;
    expect(lemonRice.allergens).toContain('peanut');
    expect(lemonRice.safe).toBe(true); // Ravi has no peanut allergy
    const peanutGuest = joinGroup(created.group.code, {
      name: 'Peanut P',
      diet: 'veg',
      allergens: ['peanut'],
    });
    const peanutMenu = getGroupMenu(created.group.code, { memberToken: peanutGuest.member_token });
    expect(peanutMenu.menu.dishes.find((d) => d.id === 'D0010')!.safe).toBe(false);
  });

  it('only the host can preview, place and cancel the combined group order', () => {
    const host = hostUser();
    const otherUser = hostUser('veg', []);
    const created = createGroup(host, 'R001');
    const guest = joinGroup(created.group.code, { name: 'Ravi', diet: 'veg', allergens: [] });
    addGroupItem(created.group.code, { memberToken: guest.member_token }, 'D0005', 1);

    expect(expectAppError(() => previewGroupOrder(null, created.group.code)).code).toBe('UNAUTHORIZED');
    expect(expectAppError(() => previewGroupOrder(otherUser, created.group.code)).code).toBe('GROUP_HOST_ONLY');
    expect(expectAppError(() => cancelGroupOrder(otherUser, created.group.code)).code).toBe('GROUP_HOST_ONLY');
    expect(
      expectAppError(() => placeGroupOrder(otherUser, created.group.code, 'cfm_whatever')).code,
    ).toBe('GROUP_HOST_ONLY');

    const preview = previewGroupOrder(host, created.group.code);
    expect(preview.confirmation_id).toMatch(/^cfm_/);
    expect(preview.requires_extra_confirmation).toBe(false);
    expect(preview.subtotal).toBe(286);
    expect(preview.total).toBe(preview.subtotal + preview.delivery_fee + preview.taxes);
    expect(preview.eta_minutes).toBeGreaterThan(0);
    expect(preview.group.status).toBe('OPEN');

    const placed = placeGroupOrder(host, created.group.code, preview.confirmation_id, false);
    expect(placed.order).toMatchObject({
      status: 'PLACED',
      restaurant: { id: 'R001', name: 'Chaat Hub 1' },
      subtotal: 286,
    });
    expect(placed.order.items).toHaveLength(1);
    expect(placed.order.items[0]).toMatchObject({ dishId: 'D0005', quantity: 1, name: 'Idli Sambar' });
    expect(placed.group.status).toBe('ORDERED');
    expect(placed.group.order?.id).toBe(placed.order.id);
    expect(placed.group.is_open_for_items).toBe(false);

    // Already ordered: no second order, no new members and no more guest items.
    expect(
      expectAppError(() => placeGroupOrder(host, created.group.code, preview.confirmation_id)).code,
    ).toBe('GROUP_ALREADY_ORDERED');
    expect(expectAppError(() => previewGroupOrder(host, created.group.code)).code).toBe('GROUP_ALREADY_ORDERED');
    expect(
      expectAppError(() => joinGroup(created.group.code, { name: 'Latecomer' })).code,
    ).toBe('GROUP_CLOSED');
    expect(
      expectAppError(() =>
        addGroupItem(created.group.code, { memberToken: guest.member_token }, 'D0005', 1),
      ).code,
    ).toBe('GROUP_CLOSED');
  });

  it('invalidates a preview when group items change and consumes confirmation ids once', () => {
    const host = hostUser();
    const created = createGroup(host, 'R001');
    const guest = joinGroup(created.group.code, { name: 'Ravi', diet: 'veg', allergens: [] });
    addGroupItem(created.group.code, { memberToken: guest.member_token }, 'D0001', 1);

    const stale = previewGroupOrder(host, created.group.code);
    addGroupItem(created.group.code, { memberToken: guest.member_token }, 'D0005', 1);
    const changed = expectAppError(() =>
      placeGroupOrder(host, created.group.code, stale.confirmation_id, false),
    );
    expect(changed.code).toBe('ITEMS_CHANGED');
    expect(changed.status).toBe(409);

    // A bucket of confirmations: one placed id cannot be reused; a guest cannot use host's id.
    const fresh = previewGroupOrder(host, created.group.code);
    const placed = placeGroupOrder(host, created.group.code, fresh.confirmation_id, false);
    expect(placed.order.status).toBe('PLACED');

    const second = createGroup(host, 'R001');
    addGroupItem(second.group.code, { hostUser: host }, 'D0001', 1);
    const p2 = previewGroupOrder(host, second.group.code);
    expect(
      expectAppError(() => placeGroupOrder(host, second.group.code, 'cfm_not_real')).code,
    ).toBe('INVALID_CONFIRMATION');
    // A confirmation id from another group is not valid here.
    expect(
      expectAppError(() => placeGroupOrder(host, second.group.code, fresh.confirmation_id)).code,
    ).toBe('INVALID_CONFIRMATION');
    placeGroupOrder(host, second.group.code, p2.confirmation_id, false);
  });

  it('requires an explicit second confirmation above ₹2,000', () => {
    const host = hostUser('veg', []);
    const created = createGroup(host, 'R001');
    addGroupItem(created.group.code, { hostUser: host }, 'D0001', 6); // 6 × ₹343 = ₹2,058

    const preview = previewGroupOrder(host, created.group.code);
    expect(preview.subtotal).toBe(2058);
    expect(preview.requires_extra_confirmation).toBe(true);
    expect(preview.warnings.join(' ')).toMatch(/₹2,000/);

    const blocked = expectAppError(() =>
      placeGroupOrder(host, created.group.code, preview.confirmation_id, false),
    );
    expect(blocked.code).toBe('EXTRA_CONFIRMATION_REQUIRED');
    expect(blocked.status).toBe(422);

    const placed = placeGroupOrder(host, created.group.code, preview.confirmation_id, true);
    expect(placed.order.status).toBe('PLACED');
    expect(placed.order.subtotal).toBe(2058);
    expect(placed.group.status).toBe('ORDERED');
  });

  it('refuses closed restaurants and cancelled groups', () => {
    const host = hostUser();
    expect(expectAppError(() => createGroup(host, 'R013')).code).toBe('RESTAURANT_CLOSED');

    expect(expectAppError(() => createGroup(host, 'R999')).code).toBe('RESTAURANT_NOT_FOUND');

    const created = createGroup(host, 'R001');
    const guest = joinGroup(created.group.code, { name: 'Ravi', diet: 'veg', allergens: [] });
    addGroupItem(created.group.code, { memberToken: guest.member_token }, 'D0001', 1);

    // Close the restaurant after the group was created: adding/previewing is blocked.
    run('UPDATE restaurants SET is_open = 0 WHERE id = ?', 'R001');
    try {
      expect(
        expectAppError(() =>
          addGroupItem(created.group.code, { memberToken: guest.member_token }, 'D0005', 1),
        ).code,
      ).toBe('RESTAURANT_CLOSED');
      expect(expectAppError(() => previewGroupOrder(host, created.group.code)).code).toBe(
        'RESTAURANT_CLOSED',
      );
    } finally {
      run('UPDATE restaurants SET is_open = 1 WHERE id = ?', 'R001');
    }

    const cancelled = cancelGroupOrder(host, created.group.code);
    expect(cancelled.group.status).toBe('CANCELLED');
    expect(cancelled.group.is_open_for_items).toBe(false);
    expect(expectAppError(() => previewGroupOrder(host, created.group.code)).code).toBe('GROUP_CLOSED');
    expect(expectAppError(() => joinGroup(created.group.code, { name: 'Late' })).code).toBe('GROUP_CLOSED');
    expect(
      expectAppError(() => cancelGroupOrder(host, created.group.code)).code,
    ).toBe('GROUP_CLOSED');
  });

  it('returns GROUP_NOT_FOUND for unknown codes', () => {
    const err = expectAppError(() => getGroupView('NOPE12'));
    expect(err.code).toBe('GROUP_NOT_FOUND');
    expect(err.status).toBe(404);
  });
});
