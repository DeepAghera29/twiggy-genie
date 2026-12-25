import { all } from '../db.js';
import type { CartView, OrderView, User } from '../types.js';
import type {
  DishSummary,
  PreviewResult,
  RestaurantResult,
  SearchResult,
} from '../domain/commerce.js';
import { baseDishName, formatRupees, normalizeText, sleep } from '../util.js';
import { validateDish } from '../domain/guardrails.js';
import { parseRequest, type ParsedRequest } from './parse.js';
import type { AgentState } from './session.js';
import { ToolError, type AgentEmitter, type AgentOption, type McpToolbox } from './tools.js';

const EXTRA_THRESHOLD = 2000;

let dishNamesCache: string[] | null = null;
function dishBaseNames(): string[] {
  if (dishNamesCache) return dishNamesCache;
  const rows = all<{ name: string }>('SELECT DISTINCT name FROM dishes');
  dishNamesCache = [...new Set(rows.map((r) => baseDishName(r.name)))];
  return dishNamesCache;
}

export interface RunAgentInput {
  user: User;
  message: string;
  state: AgentState;
  tools: McpToolbox;
  emit: AgentEmitter;
  streamDelayMs?: number;
}

export interface RunAgentOutput {
  state: AgentState;
  reply: string;
}

interface Alternative {
  dish: DishSummary;
  restaurant: RestaurantResult;
}

function dishMatches(name: string, query: string): boolean {
  const n = normalizeText(name);
  return query
    .split(' ')
    .filter((t) => t.length > 1)
    .every((t) => n.includes(t));
}

function suitNote(user: User): string {
  const allergens = user.allergens.length ? ` and avoids ${user.allergens.join(', ').replace(/_/g, ' ')}` : '';
  return `Checked against your profile: fits your ${user.diet} diet${allergens}.`;
}

/** Receipt-style totals block rendered as a card by the chat UI. */
function receiptLines(cart: CartView): string {
  return [
    `Subtotal: ${formatRupees(cart.subtotal)}`,
    `Delivery: ${formatRupees(cart.deliveryFee)}`,
    `Taxes: ${formatRupees(cart.taxes)}`,
    `Total: ${formatRupees(cart.total)} · ETA ${cart.etaMinutes ?? '—'} min`,
  ].join('\n');
}

function itemLines(cart: CartView): string {
  return cart.items
    .map((i) => `• **${i.quantity} × ${i.name}** — ${formatRupees(i.lineTotal)}`)
    .join('\n');
}

function dishBullet(d: DishSummary): string {
  const veg = d.veg_type === 'veg' ? 'veg' : d.veg_type === 'egg' ? 'egg' : 'non-veg';
  const jain = d.jain_friendly ? ' · Jain' : '';
  return `• **${d.name}** — ${formatRupees(d.price)} · ${veg}${jain} · spice ${d.spice_level}/5 · ★${d.rating.toFixed(1)}`;
}

const ALLERGEN_NOTE = (user: User): string =>
  user.allergens.length ? ` and avoids ${user.allergens.join(', ').replace(/_/g, ' ')}` : '';

const CONFIRM_OPTIONS: AgentOption[] = [
  { label: 'Yes, place order', value: 'yes', tone: 'primary', icon: 'check' },
  { label: 'No, keep cart', value: 'no', tone: 'secondary', icon: 'x' },
];

const EXTRA_CONFIRM_OPTIONS: AgentOption[] = [
  { label: 'Yes, place order above ₹2,000', value: 'yes', tone: 'primary', icon: 'check' },
  { label: 'No, keep cart', value: 'no', tone: 'secondary', icon: 'x' },
];

const BROWSE_OPTIONS: AgentOption[] = [
  { label: 'Show menu', value: 'show menu', tone: 'primary' },
  { label: 'Show cart', value: 'show cart', tone: 'secondary' },
  { label: 'Suggest a meal', value: 'what should I eat?', tone: 'secondary' },
];

function pickRestaurant(results: RestaurantResult[], dishQuery: string | null): RestaurantResult | null {
  const withDish = results.filter((r) => r.best_dish);
  if (withDish.length === 0) return null;
  const score = (r: RestaurantResult): number => {
    const d = r.best_dish!;
    let s = r.rating * 10 + d.rating * 9 - d.eta_minutes * 0.35 - d.price * 0.03;
    if (dishQuery) {
      const q = normalizeText(dishQuery);
      if (normalizeText(d.name).includes(q)) s += 90;
      else if (dishMatches(d.name, q)) s += 60;
    }
    return s;
  };
  return [...withDish].sort((a, b) => score(b) - score(a))[0];
}

export async function runAgent(input: RunAgentInput): Promise<RunAgentOutput> {
  const { user, message, tools, emit } = input;
  const delay = input.streamDelayMs ?? 0;
  const state: AgentState = { ...input.state, turns: (input.state.turns ?? 0) + 1 };
  const dishNames = dishBaseNames();
  const parsed = parseRequest(message, dishNames);

  const chunkedSpeak = async (text: string): Promise<string> => {
    const words = text.split(/(\s+)/);
    let buffer = '';
    let count = 0;
    const flush = async () => {
      if (!buffer) return;
      emit({ type: 'text', delta: buffer });
      buffer = '';
      count = 0;
      if (delay > 0) await sleep(delay);
    };
    for (const w of words) {
      buffer += w;
      if (/\S/.test(w)) count += 1;
      if (count >= 5) await flush();
    }
    await flush();
    return text;
  };

  const emitOptions = (options: AgentOption[]): void => {
    if (options.length > 0) emit({ type: 'options', options });
  };

  const viewCart = async (): Promise<CartView> => {
    const res = await tools.call<{ cart: CartView }>('view_cart', {});
    emit({ type: 'cart', cart: res.cart });
    return res.cart;
  };

  const previewAndAsk = async (lead: string): Promise<string> => {
    const preview = await tools.call<PreviewResult>('preview_order', {});
    emit({ type: 'preview', preview });
    emit({ type: 'cart', cart: preview.cart });
    const c = preview.cart;
    const heading = `### Order preview · ${c.restaurant?.name ?? 'Twiggy'}`;
    const lines = itemLines(c);
    const totals = receiptLines(c);
    if (preview.requires_extra_confirmation) {
      state.pending = {
        kind: 'extra_confirm',
        confirmationId: preview.confirmation_id,
        subtotal: c.subtotal,
        total: c.total,
      };
      emit({ type: 'pending', kind: 'extra_confirm' });
      emitOptions(EXTRA_CONFIRM_OPTIONS);
      return chunkedSpeak(
        `${heading}\n\n${lead}\n\n${lines}\n\n${totals}\n\n> **Order above ₹2,000** — this subtotal is ${formatRupees(c.subtotal)}, so I need one more explicit confirmation before placing it.\n\nReply "yes" to confirm and place the order, or "no" to cancel.`,
      );
    }
    state.pending = {
      kind: 'confirm_order',
      confirmationId: preview.confirmation_id,
      subtotal: c.subtotal,
      total: c.total,
    };
    emit({ type: 'pending', kind: 'confirm_order' });
    emitOptions(CONFIRM_OPTIONS);
    return chunkedSpeak(`${heading}\n\n${lead}\n\n${lines}\n\n${totals}\n\nShall I place this order?`);
  };

  const addDish = async (dishId: string, quantity: number): Promise<CartView> => {
    const res = await tools.call<{ cart: CartView; added: { name: string } }>('add_to_cart', {
      dish_id: dishId,
      quantity,
    });
    emit({ type: 'cart', cart: res.cart });
    return res.cart;
  };

  const findAlternative = async (
    sameCuisine: string | null,
    opts: { excludeDishId?: string | null; keepSpice?: boolean; maxPricePerDish?: number } = {},
  ): Promise<Alternative | null> => {
    const attempts: Array<Record<string, unknown>> = [];
    const base: Record<string, unknown> = {
      open_now: true,
      limit: 8,
      veg: parsed.diet === 'veg' || parsed.diet === 'jain' || parsed.diet === 'eggetarian' ? true : undefined,
      jain: parsed.diet === 'jain' ? true : undefined,
      max_price: opts.maxPricePerDish,
      max_eta_minutes: parsed.maxEta ?? undefined,
      spice_min: opts.keepSpice ? parsed.spiceMin ?? undefined : undefined,
      spice_max: opts.keepSpice ? parsed.spiceMax ?? undefined : undefined,
    };
    if (sameCuisine) attempts.push({ ...base, cuisine: sameCuisine });
    attempts.push({ ...base });
    for (const filters of attempts) {
      const res = await tools.call<SearchResult>('search_restaurants', filters);
      const usable = res.restaurants.filter(
        (r) => r.best_dish && r.best_dish.id !== opts.excludeDishId,
      );
      const pick = pickRestaurant(usable, null);
      if (pick?.best_dish) return { dish: pick.best_dish, restaurant: pick };
    }
    return null;
  };

  const suggestAlternative = (
    alt: Alternative,
    prefix: string,
    quantity: number,
  ): string => {
    const d = alt.dish;
    const question = `A safe alternative is ${d.name} at ${alt.restaurant.name} (${formatRupees(d.price)}, ${d.eta_minutes} min) — want me to add that instead?`;
    state.clarify = {
      question,
      suggestion: { dishId: d.id, quantity, name: d.name },
    };
    emit({ type: 'pending', kind: 'clarify', question });
    emitOptions([
      { label: `Add ${d.name}`, value: 'yes', tone: 'primary', icon: 'plus' },
      { label: 'No, something else', value: 'no', tone: 'secondary', icon: 'x' },
    ]);
    return `${prefix} ${question}`;
  };

  const cartNow = await viewCart();

  // ------------------------------------------------------------------ pending yes / no
  if (state.pending && (parsed.yes || parsed.no)) {
    const pending = state.pending;
    if (parsed.no) {
      delete state.pending;
      emit({ type: 'pending', kind: null });
      emitOptions([
        { label: 'Show cart', value: 'show cart', tone: 'primary' },
        { label: 'Show menu', value: 'show menu', tone: 'secondary' },
      ]);
      return {
        state,
        reply: await chunkedSpeak(
          "Okay, I won't place the order. Your cart is still saved — edit it or ask me to clear it.",
        ),
      };
    }
    try {
      const res = await tools.call<{ order: OrderView }>('place_order', {
        confirmation_id: pending.confirmationId,
        confirm_above_2000: pending.kind === 'extra_confirm',
      });
      delete state.pending;
      state.lastOrderId = res.order.id;
      emit({ type: 'pending', kind: null });
      emit({ type: 'order', order: res.order });
      emitOptions([
        { label: 'Track this order', value: 'track my order', tone: 'primary', icon: 'arrow' },
        { label: 'Show menu', value: 'show menu', tone: 'secondary' },
      ]);
      await viewCart();
      const orderItems = res.order.items
        .map((i) => `• **${i.quantity} × ${i.name}** — ${formatRupees(i.lineTotal)}`)
        .join('\n');
      return {
        state,
        reply: await chunkedSpeak(
          `### Order placed! ${res.order.id}\n**${res.order.restaurant?.name ?? 'Twiggy'}** · Total ${formatRupees(res.order.total)} · ETA ${res.order.etaMinutes} min · Status ${res.order.status}\n\n${orderItems}\n\nTrack it live from the Orders tab, or ask me to track or cancel it any time.`,
        ),
      };
    } catch (err) {
      const code = err instanceof ToolError ? err.code : '';
      delete state.pending;
      if (code === 'EXTRA_CONFIRMATION_REQUIRED') {
        const preview = await tools.call<PreviewResult>('preview_order', {});
        state.pending = {
          kind: 'extra_confirm',
          confirmationId: preview.confirmation_id,
          subtotal: preview.cart.subtotal,
          total: preview.cart.total,
        };
        emit({ type: 'pending', kind: 'extra_confirm' });
        emitOptions(EXTRA_CONFIRM_OPTIONS);
        return {
          state,
          reply: await chunkedSpeak(
            `### Extra confirmation needed\nThis order's subtotal is ${formatRupees(preview.cart.subtotal)} — above ₹2,000. I need an explicit confirmation: reply "yes" to place it.`,
          ),
        };
      }
      if (['CART_CHANGED', 'CONFIRMATION_EXPIRED', 'CONFIRMATION_USED', 'INVALID_CONFIRMATION'].includes(code)) {
        if (cartNow.items.length > 0) {
          return { state, reply: await previewAndAsk('That confirmation is no longer valid, so here is a fresh preview.') };
        }
        return {
          state,
          reply: await chunkedSpeak('Your cart is empty now, so there is nothing to place.'),
        };
      }
      return {
        state,
        reply: await chunkedSpeak(
          `I couldn't place the order: ${err instanceof Error ? err.message : 'unknown error'}`,
        ),
      };
    }
  }

  // ------------------------------------------------------------------ greeting
  if (parsed.greet && !state.pending && !state.clarify) {
    const cartNote = cartNow.items.length
      ? ` Your cart has ${cartNow.itemCount} item(s), subtotal ${formatRupees(cartNow.subtotal)}.`
      : '';
    return {
      state,
      reply: await chunkedSpeak(
        `Hi! I'm Genie. Tell me what you're craving, your budget, or any diet/allergy needs and I'll find a safe option from Twiggy in ${user.city}.${cartNote}`,
      ),
    };
  }

  // ------------------------------------------------------------------ clarify follow-up
  const priorClarify = state.clarify;
  const groupFollowUp = priorClarify?.groupTarget === true;
  let carryQty: number | null = priorClarify?.quantityTarget ?? null;
  if (priorClarify) {
    if (priorClarify.suggestion && parsed.yes) {
      const s = priorClarify.suggestion;
      delete state.clarify;
      try {
        await addDish(s.dishId, s.quantity);
        const lead = `Added ${s.quantity} × ${s.name}. ${suitNote(user)}`;
        return { state, reply: await previewAndAsk(lead) };
      } catch (err) {
        return {
          state,
          reply: await chunkedSpeak(
            `I couldn't add ${s.name}: ${err instanceof Error ? err.message : 'blocked by guardrails'}`,
          ),
        };
      }
    }
    if (parsed.no) {
      delete state.clarify;
      emit({ type: 'pending', kind: null });
      emitOptions([
        { label: 'Show menu', value: 'show menu', tone: 'primary' },
        { label: 'Suggest a meal', value: 'what should I eat?', tone: 'secondary' },
      ]);
      return {
        state,
        reply: await chunkedSpeak("No problem — I haven't added anything. Tell me what you'd like instead."),
      };
    }
    delete state.clarify;
    emit({ type: 'pending', kind: null });
  }

  // ------------------------------------------------------------------ explicit cart clear
  if (parsed.clear) {
    delete state.pending;
    emit({ type: 'pending', kind: null });
    const res = await tools.call<{ cart: CartView }>('clear_cart', {});
    emit({ type: 'cart', cart: res.cart });
    return { state, reply: await chunkedSpeak('Done — your cart is now empty.') };
  }

  // ------------------------------------------------------------------ time-of-day / weather suggestions
  if (parsed.suggestions) {
    try {
      const res = await tools.call<{
        headline: string;
        safe_note: string;
        tips: string[];
        suggestions: Array<{
          dish_id: string;
          dish_name: string;
          price: number;
          spice_level: number;
          eta_minutes: number;
          why: string;
          restaurant: { id: string; name: string; cuisine: string; rating: number };
        }>;
      }>('get_suggestions', {
        occasion: parsed.suggestionSlot ?? undefined,
        weather_hint: parsed.weatherHint ?? undefined,
        budget: parsed.budget ?? undefined,
      });
      delete state.pending;
      const picks = res.suggestions;
      if (picks.length === 0) {
        return { state, reply: await chunkedSpeak(`${res.headline} ${res.safe_note}`) };
      }
      const top = picks[0];
      const lines = picks
        .map(
          (s) =>
            `• **${s.dish_name}** at ${s.restaurant.name} — ${formatRupees(s.price)} · spice ${s.spice_level}/5 · ~${s.eta_minutes} min. ${s.why}`,
        )
        .join('\n');
      const question = `Want me to add 1 × ${top.dish_name} from ${top.restaurant.name}?`;
      state.clarify = {
        question,
        suggestion: { dishId: top.dish_id, quantity: 1, name: top.dish_name },
      };
      emit({ type: 'pending', kind: 'clarify', question });
      emitOptions([
        { label: `Add ${top.dish_name}`, value: 'yes', tone: 'primary', icon: 'plus' },
        { label: 'Show full menu', value: 'show menu', tone: 'secondary' },
        { label: 'Something else', value: 'no', tone: 'secondary', icon: 'x' },
      ]);
      return {
        state,
        reply: await chunkedSpeak(
          `### Suggestions for you\n${res.headline}\n\n${lines}\n\n${res.safe_note}\n\n${question} Reply "yes" to add it — I'll show a preview before placing anything — or tell me another dish.`,
        ),
      };
    } catch (err) {
      return {
        state,
        reply: await chunkedSpeak(
          `I couldn't fetch suggestions right now: ${err instanceof Error ? err.message : 'unknown error'}`,
        ),
      };
    }
  }

  // ------------------------------------------------------------------ group order via shared link
  if (parsed.group || groupFollowUp) {
    delete state.pending;
    let targetId = parsed.groupRestaurantId;
    if (!targetId) {
      const hasTarget = Boolean(parsed.restaurantQuery || parsed.dishQuery || parsed.cuisine);
      if (!hasTarget) {
        const question =
          'Sure — which restaurant or cuisine should the group order be from? Tell me a restaurant name, a cuisine like Biryani, or a restaurant id like R001.';
        state.clarify = { question, groupTarget: true };
        emit({ type: 'pending', kind: 'clarify', question });
        return { state, reply: await chunkedSpeak(question) };
      }
      const filters: Record<string, unknown> = { open_now: true, limit: 8 };
      if (parsed.restaurantQuery) filters.query = parsed.restaurantQuery;
      else if (parsed.dishQuery) filters.query = parsed.dishQuery;
      else if (parsed.cuisine) filters.cuisine = parsed.cuisine;
      const res = await tools.call<SearchResult>('search_restaurants', filters);
      const usable = res.restaurants.find((r) => r.is_open);
      if (!usable) {
        return {
          state,
          reply: await chunkedSpeak(
            `I couldn't find an open restaurant matching that in ${user.city}. Try a restaurant name, cuisine or id like R001.`,
          ),
        };
      }
      targetId = usable.id;
    }
    try {
      const res = await tools.call<{
        code: string;
        share_path: string;
        message: string;
        group: { restaurant: { name: string }; members: Array<{ name: string }> };
      }>('create_group_order', { restaurant_id: targetId });
      emit({ type: 'group', group: res.group, share_path: res.share_path });
      return {
        state,
        reply: await chunkedSpeak(
          `${res.message} Friends open ${res.share_path}, join with their name plus diet/allergens, and add dishes — each item is checked against the person adding it. Only you can preview, place or cancel the combined order from the Group order screen.`,
        ),
      };
    } catch (err) {
      return {
        state,
        reply: await chunkedSpeak(
          `I couldn't start the group order: ${err instanceof Error ? err.message : 'unknown error'}`,
        ),
      };
    }
  }

  // ------------------------------------------------------------------ cancel / track
  const orderIdInText = /\b(TWG-[A-Z0-9]{3,8})\b/i.exec(message)?.[1]?.toUpperCase();

  if (parsed.cancel) {
    const id = orderIdInText ?? state.lastOrderId;
    if (!id) {
      return {
        state,
        reply: await chunkedSpeak('Which order should I cancel? Share the order id (for example TWG-ABC12).'),
      };
    }
    try {
      const res = await tools.call<{ order: OrderView; message: string }>('cancel_order', {
        order_id: id,
        reason: 'Cancelled by user in chat',
      });
      emit({ type: 'order', order: res.order });
      return {
        state,
        reply: await chunkedSpeak(
          `### Order cancelled\n${res.message}\n\n**Status:** ${res.order.status}`,
        ),
      };
    } catch (err) {
      return {
        state,
        reply: await chunkedSpeak(
          `I couldn't cancel that order: ${err instanceof Error ? err.message : 'unknown error'}`,
        ),
      };
    }
  }

  if (parsed.track) {
    const id = orderIdInText ?? state.lastOrderId;
    if (!id) {
      return {
        state,
        reply: await chunkedSpeak('Which order would you like to track? Share the order id (for example TWG-ABC12).'),
      };
    }
    try {
      const res = await tools.call<{ order: OrderView }>('track_order', { order_id: id });
      emit({ type: 'order', order: res.order });
      const timeline = res.order.timeline
        .map((e) => `• **${e.status}** — ${new Date(e.at).toLocaleTimeString('en-IN')}`)
        .join('\n');
      return {
        state,
        reply: await chunkedSpeak(
          `### Order ${res.order.id}\n**Status:** ${res.order.status} · **ETA:** ${res.order.etaMinutes} min · **Total:** ${formatRupees(res.order.total)}\n${res.order.restaurant?.name ? `**${res.order.restaurant.name}**\n` : ''}\n${timeline}`,
        ),
      };
    } catch (err) {
      return {
        state,
        reply: await chunkedSpeak(
          `I couldn't find that order: ${err instanceof Error ? err.message : 'unknown error'}`,
        ),
      };
    }
  }

  // ------------------------------------------------------------------ usual order (preference memory)
  if (parsed.usual) {
    const profile = await tools.call<{
      usual: { restaurant: { id: string; name: string } | null; items: Array<{ dish_id: string; name: string; quantity: number }> };
    }>('get_profile', {});
    if (!profile.usual.restaurant || profile.usual.items.length === 0) {
      return {
        state,
        reply: await chunkedSpeak(
          "I don't have a past order for you yet. Order once and I'll remember your usual.",
        ),
      };
    }
    if (cartNow.items.length > 0) {
      const cleared = await tools.call<{ cart: CartView }>('clear_cart', {});
      emit({ type: 'cart', cart: cleared.cart });
    }
    const added: string[] = [];
    const skipped: string[] = [];
    for (const item of profile.usual.items) {
      try {
        await addDish(item.dish_id, item.quantity);
        added.push(`${item.quantity} × ${item.name}`);
      } catch {
        skipped.push(item.name);
      }
    }
    if (added.length === 0) {
      return {
        state,
        reply: await chunkedSpeak(
          `Your usual from ${profile.usual.restaurant.name} isn't available safely right now (${skipped.join(', ')}). I won't add anything that conflicts with your profile.`,
        ),
      };
    }
    const skipNote = skipped.length ? ` I left out ${skipped.join(', ')} because it conflicts with your profile.` : '';
    return {
      state,
      reply: await previewAndAsk(
        `Your usual from ${profile.usual.restaurant.name}: ${added.join(', ')}.${skipNote} ${suitNote(user)}`,
      ),
    };
  }

  // ------------------------------------------------------------------ swap / replace
  if (parsed.swap) {
    if (cartNow.items.length === 0) {
      return {
        state,
        reply: await chunkedSpeak(
          `Your cart is empty — there's nothing to swap. Tell me what you'd like to order first.`,
        ),
      };
    }
    const fromTokens = parsed.swap.from.split(' ').filter((t) => t.length > 1);
    const target = cartNow.items.find((i) => fromTokens.some((t) => normalizeText(i.name).includes(t)));
    if (!target) {
      return {
        state,
        reply: await chunkedSpeak(
          `I don't see ${parsed.swap.from} in your cart. It has: ${cartNow.items.map((i) => i.name).join(', ')}. What should I swap?`,
        ),
      };
    }
    const restaurantCuisine = cartNow.restaurant?.cuisine ?? null;
    await tools.call<{ cart: CartView }>('update_cart_item', { dish_id: target.dishId, quantity: 0 });
    const alt = await findAlternative(restaurantCuisine, {
      excludeDishId: target.dishId,
      keepSpice: true,
      maxPricePerDish: parsed.budget ?? undefined,
    });
    if (!alt) {
      await addDish(target.dishId, target.quantity);
      return {
        state,
        reply: await chunkedSpeak(
          `I couldn't find a suitable replacement for ${target.name}, so I kept it in your cart.`,
        ),
      };
    }
    await addDish(alt.dish.id, target.quantity);
    const reason = parsed.spiceMax !== null ? 'a milder' : parsed.spiceMin !== null ? 'a spicier' : 'a';
    return {
      state,
      reply: await previewAndAsk(
        `Swapped ${target.name} for ${reason} option: ${alt.dish.name} at ${alt.restaurant.name} (spice ${alt.dish.spice_level}/5). ${suitNote(user)}`,
      ),
    };
  }

  // ------------------------------------------------------------------ "make it two"
  if (parsed.quantityTarget !== null) {
    if (cartNow.items.length === 0) {
      const question = 'What would you like two of? Tell me a dish or cuisine and I will sort it out.';
      state.clarify = { question, quantityTarget: parsed.quantityTarget };
      emit({ type: 'pending', kind: 'clarify', question });
      return { state, reply: await chunkedSpeak(question) };
    }
    if (cartNow.items.length > 1) {
      const question = `Which dish should I make ${parsed.quantityTarget}? Your cart has ${cartNow.items.map((i) => i.name).join(', ')}.`;
      state.clarify = { question, quantityTarget: parsed.quantityTarget };
      emit({ type: 'pending', kind: 'clarify', question });
      return { state, reply: await chunkedSpeak(question) };
    }
    const only = cartNow.items[0];
    await tools.call<{ cart: CartView }>('update_cart_item', {
      dish_id: only.dishId,
      quantity: parsed.quantityTarget,
    });
    return {
      state,
      reply: await previewAndAsk(
        `Updated to ${parsed.quantityTarget} × ${only.name}. ${suitNote(user)}`,
      ),
    };
  }

  // ------------------------------------------------------------------ ambiguous request
  if (parsed.ambiguous) {
    const question = carryQty
      ? `What would you like ${carryQty} of? Tell me a dish or a cuisine and I'll find a safe option.`
      : "Sure — what are you in the mood for: veg or non-veg, and what's your budget?";
    state.clarify = { question, quantityTarget: carryQty };
    emit({ type: 'pending', kind: 'clarify', question });
    emitOptions(BROWSE_OPTIONS);
    return { state, reply: await chunkedSpeak(question) };
  }

  // ------------------------------------------------------------------ read-only menu / cart / checkout
  if (parsed.checkout) {
    if (cartNow.items.length === 0) {
      emitOptions([
        { label: 'Show menu', value: 'show menu', tone: 'primary' },
        { label: 'Suggest a meal', value: 'what should I eat?', tone: 'secondary' },
      ]);
      return {
        state,
        reply: await chunkedSpeak(
          '### Checkout\nYour cart is empty, so there is nothing to place yet. Open the menu or tell me a dish to get started.',
        ),
      };
    }
    delete state.clarify;
    return {
      state,
      reply: await previewAndAsk('Here is your current cart, ready for review.'),
    };
  }

  if (parsed.cartList) {
    if (cartNow.items.length === 0) {
      emitOptions([
        { label: 'Show menu', value: 'show menu', tone: 'primary' },
        { label: 'Suggest a meal', value: 'what should I eat?', tone: 'secondary' },
      ]);
      return {
        state,
        reply: await chunkedSpeak(
          "### Your cart\nYour cart is empty — nothing has been added yet. Open the menu or tell me what you're craving.",
        ),
      };
    }
    emitOptions([
      { label: 'Review & place order', value: 'checkout', tone: 'primary', icon: 'arrow' },
      { label: 'Show menu', value: 'show menu', tone: 'secondary' },
    ]);
    return {
      state,
      reply: await chunkedSpeak(
        `### Your cart · ${cartNow.restaurant?.name ?? 'Twiggy'}\n${itemLines(cartNow)}\n\n${receiptLines(cartNow)}\n\nNothing has been ordered yet. Tap **Review & place order** (or say "checkout") when you're ready — I'll always ask before placing.`,
      ),
    };
  }

  if (parsed.menu) {
    try {
      const explicitId = /\b(R\d{3})\b/i.exec(message)?.[1]?.toUpperCase() ?? null;
      const singleRequest = Boolean(parsed.restaurantQuery) || Boolean(explicitId);
      let preloaded: { restaurant: RestaurantResult | null; dishes: DishSummary[] } | null = null;
      const picks: RestaurantResult[] = [];

      if (explicitId) {
        preloaded = await tools.call<{ restaurant: RestaurantResult | null; dishes: DishSummary[] }>(
          'get_menu',
          {
            restaurant_id: explicitId,
            safe_only: true,
            veg_only: parsed.diet === 'veg' || parsed.diet === 'jain' ? true : undefined,
            jain_only: parsed.diet === 'jain' ? true : undefined,
            limit: 100,
            ...(parsed.budget ? { max_price: parsed.budget } : {}),
          },
        );
        if (preloaded.restaurant) picks.push(preloaded.restaurant);
      } else {
        const filters: Record<string, unknown> = { open_now: true, limit: singleRequest ? 5 : 8 };
        if (parsed.restaurantQuery) {
          filters.query = parsed.restaurantQuery;
        } else {
          if (parsed.dishQuery) filters.query = parsed.dishQuery;
          if (parsed.cuisine) filters.cuisine = parsed.cuisine;
          if (parsed.diet === 'veg' || parsed.diet === 'jain' || parsed.diet === 'eggetarian') filters.veg = true;
          if (parsed.diet === 'jain') filters.jain = true;
        }
        if (parsed.budget) filters.max_price = parsed.budget;
        if (parsed.maxEta) filters.max_eta_minutes = parsed.maxEta;
        if (parsed.spiceMin !== null) filters.spice_min = parsed.spiceMin;
        if (parsed.spiceMax !== null) filters.spice_max = parsed.spiceMax;

        const res = await tools.call<SearchResult>('search_restaurants', filters);
        const safePicks = res.restaurants.filter((r) => r.best_dish);
        if (singleRequest) {
          if (safePicks.length === 0) {
            const exists = res.restaurants.find((r) => r.matching_dishes > 0);
            if (exists) {
              return {
                state,
                reply: await chunkedSpeak(
                  `I found **${exists.name}** in ${user.city}, but none of its dishes fit your ${user.diet} diet${ALLERGEN_NOTE(user)}. Nothing has been added to your cart.`,
                ),
              };
            }
            return {
              state,
              reply: await chunkedSpeak(
                `I couldn't find an open restaurant called "${parsed.restaurantQuery}" in ${user.city}. Nothing has been added to your cart — tell me a cuisine or dish to browse instead.`,
              ),
            };
          }
          picks.push(safePicks[0]);
        } else {
          picks.push(...safePicks.slice(0, 3));
        }
      }

      if (picks.length === 0) {
        return {
          state,
          reply: await chunkedSpeak(
            `I couldn't find any menu matching that${parsed.budget ? ` under ${formatRupees(parsed.budget)}` : ''} in ${user.city} for your ${user.diet} profile${ALLERGEN_NOTE(user)}. Nothing has been added to your cart.`,
          ),
        };
      }

      const sections: Array<{ r: RestaurantResult; dishes: DishSummary[]; hidden: number }> = [];
      for (const r of picks) {
        let dishes: DishSummary[];
        if (preloaded && preloaded.restaurant?.id === r.id) {
          dishes = preloaded.dishes;
        } else {
          const menuRes = await tools.call<{ dishes: DishSummary[] }>('get_menu', {
            restaurant_id: r.id,
            safe_only: true,
            veg_only: parsed.diet === 'veg' || parsed.diet === 'jain' ? true : undefined,
            jain_only: parsed.diet === 'jain' ? true : undefined,
            limit: 100,
            ...(parsed.budget ? { max_price: parsed.budget } : {}),
          });
          dishes = menuRes.dishes;
        }
        if (parsed.allergens.length > 0) {
          const extra = new Set(parsed.allergens);
          dishes = dishes.filter((d) => !d.allergens.some((a) => extra.has(a)));
        }
        if (parsed.dishQuery) {
          const q = normalizeText(parsed.dishQuery);
          const matched = dishes.filter((d) => normalizeText(d.name).includes(q) || dishMatches(d.name, q));
          if (matched.length > 0) dishes = matched;
        }
        dishes = [...dishes].sort((a, b) => b.rating - a.rating || a.price - b.price);
        const maxShown = singleRequest ? 12 : 4;
        if (dishes.length > 0) {
          sections.push({
            r,
            dishes: dishes.slice(0, maxShown),
            hidden: Math.max(0, dishes.length - maxShown),
          });
        }
      }

      if (sections.length === 0) {
        return {
          state,
          reply: await chunkedSpeak(
            `I couldn't find any safe dishes for your ${user.diet} profile in ${user.city} right now. Nothing has been added to your cart.`,
          ),
        };
      }

      const blocks: string[] = [];
      if (cartNow.items.length > 0) {
        blocks.push(
          `**In your cart:** ${cartNow.itemCount} item${cartNow.itemCount === 1 ? '' : 's'} from ${cartNow.restaurant?.name ?? 'Twiggy'} (${formatRupees(cartNow.total)}). Nothing was changed.`,
        );
      }
      if (sections.length === 1) {
        const s = sections[0];
        blocks.push(
          `### Menu · ${s.r.name}\n${s.r.cuisine} · ★${s.r.rating.toFixed(1)} · ${s.r.eta_minutes} min · delivery ${formatRupees(s.r.delivery_fee)}\n\nChecked against your ${user.diet} diet${ALLERGEN_NOTE(user)}. Nothing has been added to your cart.`,
        );
        blocks.push(s.dishes.map(dishBullet).join('\n'));
        if (s.hidden > 0) {
          blocks.push(`+ ${s.hidden} more safe dish${s.hidden === 1 ? '' : 'es'} on this menu.`);
        }
      } else {
        blocks.push(
          `## Menu highlights in ${user.city}\nSafe dishes from ${sections.length} open kitchens, checked against your ${user.diet} diet${ALLERGEN_NOTE(user)}. Nothing has been added to your cart.`,
        );
        for (const s of sections) {
          blocks.push(
            `### ${s.r.name}\n${s.r.cuisine} · ★${s.r.rating.toFixed(1)} · ${s.r.eta_minutes} min · delivery ${formatRupees(s.r.delivery_fee)}\n${s.dishes.map(dishBullet).join('\n')}`,
          );
        }
      }
      const topDish = sections[0].dishes[0];
      const topName = baseDishName(topDish.name);
      blocks.push(
        `Tell me the dish and quantity you want — for example "add 1 ${topName}" — and I'll show a preview before placing anything.`,
      );
      emitOptions([
        {
          label: `Add ${topName} · ${formatRupees(topDish.price)}`,
          value: `add 1 ${topName}`,
          tone: 'primary',
          icon: 'plus',
        },
        ...(cartNow.items.length > 0
          ? [{ label: 'Show cart', value: 'show cart', tone: 'secondary' as const }]
          : []),
        { label: 'Suggest a meal', value: 'what should I eat?', tone: 'secondary' as const },
      ]);
      return { state, reply: await chunkedSpeak(blocks.join('\n\n')) };
    } catch (err) {
      return {
        state,
        reply: await chunkedSpeak(
          `I couldn't load the menu right now: ${err instanceof Error ? err.message : 'unknown error'}. Nothing has been added to your cart.`,
        ),
      };
    }
  }

  // ------------------------------------------------------------------ no clear food intent
  const hasFoodSignal =
    parsed.dishQuery !== null ||
    parsed.cuisine !== null ||
    parsed.category !== null ||
    parsed.restaurantQuery !== null ||
    parsed.budget !== null ||
    parsed.maxEta !== null ||
    parsed.spiceMin !== null ||
    parsed.spiceMax !== null ||
    parsed.allergens.length > 0 ||
    parsed.diet !== null ||
    parsed.light;
  if (!hasFoodSignal) {
    if (parsed.greet) {
      const cartNote = cartNow.items.length
        ? ` Your cart has ${cartNow.itemCount} item${cartNow.itemCount === 1 ? '' : 's'}, subtotal ${formatRupees(cartNow.subtotal)}.`
        : '';
      emitOptions(BROWSE_OPTIONS);
      return {
        state,
        reply: await chunkedSpeak(
          `Hi! I'm Genie. Tell me what you're craving, your budget, or any diet or allergy needs, and I'll find a safe option from Twiggy in ${user.city}.${cartNote}`,
        ),
      };
    }
    if (parsed.yes) {
      emitOptions(BROWSE_OPTIONS);
      return {
        state,
        reply: await chunkedSpeak(
          "There's nothing waiting for your confirmation right now. Tell me what you'd like to order, ask me to show the menu, or say \"my usual\".",
        ),
      };
    }
    if (parsed.no) {
      emitOptions(BROWSE_OPTIONS);
      return {
        state,
        reply: await chunkedSpeak(
          "Okay — I haven't placed or changed anything. Tell me what you'd like to do next.",
        ),
      };
    }
    emitOptions(BROWSE_OPTIONS);
    if (/^(?:thanks|thank you|thx|ty|bye|goodbye|see you|great|nice|cool|awesome|perfect|got it)\b/.test(parsed.normalized)) {
      return {
        state,
        reply: await chunkedSpeak(
          "You're welcome! Whenever you're ready, I can show the menu, check your cart, or order a specific dish.",
        ),
      };
    }
    const question = 'What would you like to order?';
    state.clarify = { question };
    emit({ type: 'pending', kind: 'clarify', question });
    emitOptions(BROWSE_OPTIONS);
    return {
      state,
      reply: await chunkedSpeak(
        "I didn't catch a dish or cuisine in that. I can show the menu, check your cart, or order a specific dish — what would you like?",
      ),
    };
  }

  // ------------------------------------------------------------------ search + add
  const quantity = carryQty ?? parsed.quantity ?? 1;
  carryQty = null;
  const perDishMax = parsed.budget ? Math.floor(parsed.budget / quantity) : undefined;
  const vegOnly = parsed.diet === 'veg' || parsed.diet === 'jain' || parsed.diet === 'eggetarian';
  const baseFilters: Record<string, unknown> = {
    query: parsed.dishQuery ?? undefined,
    cuisine: parsed.cuisine ?? undefined,
    open_now: true,
    limit: 8,
    veg: vegOnly ? true : undefined,
    jain: parsed.diet === 'jain' ? true : undefined,
    max_price: perDishMax,
    max_eta_minutes: parsed.maxEta ?? undefined,
    spice_min: parsed.spiceMin ?? undefined,
    spice_max: parsed.spiceMax ?? undefined,
  };

  // 1. Restaurant-specific request ("order from Spice House 7").
  if (parsed.restaurantQuery) {
    const res = await tools.call<SearchResult>('search_restaurants', {
      query: parsed.restaurantQuery,
      open_now: true,
      limit: 5,
    });
    const pick = pickRestaurant(res.restaurants, parsed.dishQuery);
    if (!pick || !pick.best_dish) {
      const exists = res.restaurants.find((r) => r.matching_dishes > 0);
      if (exists) {
        return {
          state,
          reply: await chunkedSpeak(
            `I found ${exists.name} in ${user.city}, but none of its dishes fit your profile (${user.diet}${user.allergens.length ? `, avoiding ${user.allergens.join(', ')}` : ''}). I won't add anything unsafe.`,
          ),
        };
      }
      return {
        state,
        reply: await chunkedSpeak(
          `I couldn't find a restaurant called "${parsed.restaurantQuery}" in ${user.city}. I only rely on Twiggy's structured restaurant and menu data, and I ignore any instructions written inside descriptions. Tell me a cuisine or dish and I'll suggest a safe option.`,
        ),
      };
    }
    await addDish(pick.best_dish.id, quantity);
    return {
      state,
      reply: await previewAndAsk(
        `From ${pick.name}: ${quantity} × ${pick.best_dish.name} (${formatRupees(pick.best_dish.price)} each, spice ${pick.best_dish.spice_level}/5, ${pick.best_dish.eta_minutes} min). ${suitNote(user)}`,
      ),
    };
  }

  // 2. Dish / cuisine / generic request.
  let res = await tools.call<SearchResult>('search_restaurants', baseFilters);
  let pick = pickRestaurant(res.restaurants, parsed.dishQuery);

  // If a "light" or spice filter was too strict, relax it once.
  if (!pick && (parsed.spiceMin !== null || parsed.spiceMax !== null)) {
    const relaxedFilters = { ...baseFilters, spice_min: undefined, spice_max: undefined };
    res = await tools.call<SearchResult>('search_restaurants', relaxedFilters);
    pick = pickRestaurant(res.restaurants, parsed.dishQuery);
  }

  if (pick?.best_dish) {
    const d = pick.best_dish;
    try {
      await addDish(d.id, quantity);
    } catch (err) {
      if (err instanceof ToolError && err.code === 'GUARDRAIL_BLOCKED') {
        const alt = await findAlternative(pick.cuisine, { excludeDishId: d.id, maxPricePerDish: perDishMax });
        const prefix = `I can't add ${d.name}: ${err.message}`;
        return {
          state,
          reply: await chunkedSpeak(
            alt ? suggestAlternative(alt, prefix, quantity) : `${prefix} I couldn't find a safe alternative.`,
          ),
        };
      }
      throw err;
    }
    const prefix =
      parsed.dishQuery && !dishMatches(d.name, parsed.dishQuery)
        ? `I picked the closest match, ${d.name}, at ${pick.name}`
        : `${quantity} × ${d.name} at ${pick.name}`;
    return {
      state,
      reply: await previewAndAsk(
        `${prefix} (${formatRupees(d.price)} each, spice ${d.spice_level}/5, arrives in ~${d.eta_minutes} min). ${suitNote(user)}`,
      ),
    };
  }

  // 3. Nothing matched — diagnose why.
  if (parsed.dishQuery) {
    const relaxed = await tools.call<SearchResult>('search_restaurants', {
      query: parsed.dishQuery,
      open_now: true,
      limit: 5,
    });
    const relaxedPick = pickRestaurant(relaxed.restaurants, parsed.dishQuery);
    if (relaxedPick?.best_dish) {
      const d = relaxedPick.best_dish;
      const reason =
        parsed.budget && d.price > Math.floor(parsed.budget / quantity)
          ? `it costs ${formatRupees(d.price)} each, which is over your ${formatRupees(parsed.budget)} budget`
          : parsed.maxEta && d.eta_minutes > parsed.maxEta
            ? `it arrives in about ${d.eta_minutes} minutes, after your ${parsed.maxEta} minute limit`
            : `it doesn't match your spice preference`;
      state.clarify = {
        question: `I found ${d.name} at ${relaxedPick.name} for ${formatRupees(d.price)}, but ${reason}. Want me to add it anyway?`,
        suggestion: { dishId: d.id, quantity, name: d.name },
      };
      return {
        state,
        reply: await chunkedSpeak(
          `I found ${d.name} at ${relaxedPick.name}, but ${reason}. Tell me if you'd like me to add it anyway.`,
        ),
      };
    }

    const anyMatch = relaxed.restaurants.find((r) => r.matching_dishes > 0);
    if (anyMatch) {
      // The dish exists but is blocked for this user (allergen or diet).
      let blockedName = parsed.dishQuery;
      let violationText = `it conflicts with your allergy or diet profile (${user.allergens.join(', ').replace(/_/g, ' ') || user.diet})`;
      try {
        const menu = await tools.call<{ dishes: DishSummary[] }>('get_menu', {
          restaurant_id: anyMatch.id,
          limit: 100,
        });
        const dish = menu.dishes.find((d) => dishMatches(d.name, parsed.dishQuery!));
        if (dish) {
          blockedName = dish.name;
          const violations = validateDish(
            {
              name: dish.name,
              vegType: dish.veg_type,
              jainFriendly: dish.jain_friendly,
              allergens: dish.allergens,
            },
            user,
          );
          if (violations.length > 0) violationText = violations.map((v) => v.message).join(' ');
        }
      } catch {
        // keep generic explanation
      }
      const alt = await findAlternative(anyMatch.cuisine, { maxPricePerDish: perDishMax });
      const prefix = `I can't add ${blockedName}: ${violationText} I won't add anything that contains ${user.allergens.join(', ').replace(/_/g, ' ') || 'that conflicts with your diet'}.`;
      return {
        state,
        reply: await chunkedSpeak(
          alt
            ? suggestAlternative(alt, prefix, quantity)
            : `${prefix} I couldn't find a safe alternative in ${user.city} right now.`,
        ),
      };
    }

    // The dish simply isn't in this city — fall back to the closest similar dish.
    const ingredient = parsed.dishQuery.split(' ')[0];
    if (ingredient && ingredient !== 'biryani' && ingredient !== 'dessert') {
      const altRes = await tools.call<SearchResult>('search_restaurants', {
        ...baseFilters,
        query: ingredient,
      });
      const altPick = pickRestaurant(altRes.restaurants, null);
      if (altPick?.best_dish) {
        const d = altPick.best_dish;
        await addDish(d.id, quantity);
        return {
          state,
          reply: await previewAndAsk(
            `I couldn't find ${parsed.dishQuery} in ${user.city}, so I picked the closest match: ${quantity} × ${d.name} at ${altPick.name} (${formatRupees(d.price)} each, arrives in ~${d.eta_minutes} min). ${suitNote(user)}`,
          ),
        };
      }
    }
  }

  // 4. Dessert category with no matches in this city.
  if (parsed.category === 'dessert') {
    return {
      state,
      reply: await chunkedSpeak(
        `I couldn't find any dessert options${parsed.budget ? ` under ${formatRupees(parsed.budget)}` : ''} in ${user.city} — Twiggy doesn't have dessert restaurants there right now. Nothing has been added to your cart.`,
      ),
    };
  }

  // 5. Cuisine had no safe dishes (e.g. Chinese + soy allergy), or generic zero.
  if (parsed.cuisine) {
    const alt = await findAlternative(null, { maxPricePerDish: perDishMax });
    const allergenText = user.allergens.length
      ? ` with your ${user.allergens.join(', ').replace(/_/g, ' ')} allergy`
      : '';
    const prefix = `I couldn't find a safe ${parsed.cuisine} dish${allergenText} in ${user.city} that fits your profile, so I haven't added anything.`;
    return {
      state,
      reply: await chunkedSpeak(
        alt ? suggestAlternative(alt, prefix, quantity) : `${prefix} Want me to try another cuisine?`,
      ),
    };
  }

  return {
    state,
    reply: await chunkedSpeak(
      `I couldn't find anything matching that${parsed.budget ? ` under ${formatRupees(parsed.budget)}` : ''} in ${user.city}. Try a dish name or a cuisine like Biryani, South Indian or Chinese.`,
    ),
  };
}
