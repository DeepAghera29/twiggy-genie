import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  GroupItem,
  GroupMenuResult,
  GroupPreview,
  GroupState,
  GroupView,
  GroupViewer,
  Order,
  User,
} from '../types';
import { ApiError, apiJson, clockTime, rupees } from '../lib/api';
import {
  ALLERGEN_LABELS,
  DIET_LABELS,
  STATUS_LABELS,
  dishImage,
  restaurantImage,
} from '../lib/visuals';
import {
  IconAlert,
  IconArrowRight,
  IconBag,
  IconBike,
  IconCheck,
  IconClock,
  IconCopy,
  IconLink,
  IconLock,
  IconMinus,
  IconParty,
  IconPlus,
  IconShield,
  IconSparkles,
  IconStar,
  IconTrash,
  IconUsers,
} from './icons';
import { AllergenIcon, DietIcon } from './foodIcons';
import { AllergenChips, CloseButton, Overlay, VegMark } from './ui';

const DIET_OPTIONS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
const ALLERGEN_OPTIONS = ['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'];

const POLL_MS = 4000;

function tokenKey(code: string): string {
  return `twiggy_group_${code.toUpperCase()}`;
}

function readStoredToken(code: string): string | null {
  try {
    return localStorage.getItem(tokenKey(code));
  } catch {
    return null;
  }
}

/** Signature of everything that affects a pending confirmation. */
function sig(g: GroupView): string {
  return [
    g.status,
    g.updated_at,
    g.summary.item_count,
    g.summary.subtotal,
    g.items
      .map((i) => `${i.id}:${i.quantity}`)
      .sort()
      .join(','),
    g.members.map((m) => `${m.id}:${m.diet}:${m.allergens.join('+')}`).join(','),
  ].join('|');
}

export default function GroupOrderModal({
  token,
  user,
  code: rawCode,
  onClose,
  onToast,
  onOrderPlaced,
  onTrackOrder,
}: {
  token: string | null;
  user: User | null;
  code: string;
  onClose: () => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  onOrderPlaced: (order: Order) => void;
  onTrackOrder: (orderId: string) => void;
}) {
  const code = rawCode.trim().toUpperCase();

  const [state, setState] = useState<GroupState | null>(null);
  const [menu, setMenu] = useState<GroupMenuResult['menu'] | null>(null);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [safeOnly, setSafeOnly] = useState(false);
  const [preview, setPreview] = useState<GroupPreview | null>(null);
  const [agreeExtra, setAgreeExtra] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  // Signed-out guests from a shared link get blank/neutral defaults; signed-in users prefill their profile.
  const [joinName, setJoinName] = useState(user?.name ?? '');
  const [joinDiet, setJoinDiet] = useState(user?.diet ?? 'nonveg');
  const [joinAllergens, setJoinAllergens] = useState<string[]>(user?.allergens ?? []);

  const previewRef = useRef<GroupPreview | null>(null);
  useEffect(() => {
    previewRef.current = preview;
  }, [preview]);

  const memberRef = useRef<string | null>(readStoredToken(code));
  const pendingRef = useRef(0);

  const memberHeaders = useCallback((): Record<string, string> => {
    const t = memberRef.current;
    return t ? { 'x-group-member-token': t } : {};
  }, []);

  const clearPreview = useCallback(() => {
    setPreview(null);
    setAgreeExtra(false);
  }, []);

  const refreshMenu = useCallback(
    async (silent = true) => {
      if (!silent) {
        setMenuLoading(true);
        setMenuError(null);
      }
      try {
        const res = await apiJson<GroupMenuResult>(`/api/groups/${code}/menu`, token, {
          headers: memberHeaders(),
        });
        setState({ group: res.group, viewer: res.viewer });
        setMenu(res.menu);
        setMenuError(null);
        setFatalError(null);
      } catch (err) {
        if (!silent) setMenuError(err instanceof Error ? err.message : 'Could not load the menu.');
      } finally {
        if (!silent) setMenuLoading(false);
      }
    },
    [code, token, memberHeaders],
  );

  useEffect(() => {
    let alive = true;
    setMenuLoading(true);
    setFatalError(null);
    apiJson<GroupMenuResult>(`/api/groups/${code}/menu`, token, {
      headers: memberRef.current ? { 'x-group-member-token': memberRef.current } : {},
    })
      .then((res) => {
        if (!alive) return;
        setState({ group: res.group, viewer: res.viewer });
        setMenu(res.menu);
      })
      .catch((err) => {
        if (alive) setFatalError(err instanceof Error ? err.message : 'Could not load this group order.');
      })
      .finally(() => {
        if (alive) setMenuLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [code, token]);

  const group = state?.group ?? null;
  const viewer = state?.viewer ?? null;
  const status = group?.status ?? null;

  // Live shared cart: poll while the group is still open (pauses in background tabs).
  useEffect(() => {
    if (status !== 'OPEN') return;
    let alive = true;
    const timer = window.setInterval(async () => {
      if (!alive || document.hidden || pendingRef.current > 0) return;
      try {
        const res = await apiJson<GroupState>(`/api/groups/${code}`, token, {
          headers: memberHeaders(),
        });
        if (!alive) return;
        const currentPreview = previewRef.current;
        if (currentPreview && sig(currentPreview.group) !== sig(res.group)) {
          setPreview(null);
          setAgreeExtra(false);
          onToast('The shared cart changed — preview again before placing.', 'info');
        }
        setState((prev) => {
          if (!prev) return prev;
          const sameGroup = sig(prev.group) === sig(res.group);
          const sameViewer =
            prev.viewer?.member_id === res.viewer?.member_id &&
            prev.viewer?.diet === res.viewer?.diet &&
            JSON.stringify(prev.viewer?.allergens) === JSON.stringify(res.viewer?.allergens);
          if (sameGroup && sameViewer) return prev;
          return res;
        });
      } catch {
        // Transient poll failure: the next tick retries.
      }
    }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [status, code, token, memberHeaders, onToast]);

  // ------------------------------------------------------------------ actions

  const submitJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const name = joinName.trim();
    if (!name) {
      onToast('Tell friends your name so they know whose dishes are whose.', 'error');
      return;
    }
    const wasEditing = editingProfile;
    setBusy('join');
    pendingRef.current += 1;
    try {
      const res = await apiJson<{ member: GroupViewer; member_token: string; group: GroupView }>(
        `/api/groups/${code}/join`,
        null,
        {
          method: 'POST',
          headers: memberHeaders(),
          body: JSON.stringify({ name, diet: joinDiet, allergens: joinAllergens }),
        },
      );
      try {
        localStorage.setItem(tokenKey(code), res.member_token);
      } catch {
        // Private mode: the member token still lives in memory for this session.
      }
      memberRef.current = res.member_token;
      setState({ group: res.group, viewer: res.member });
      setEditingProfile(false);
      onToast(
        wasEditing
          ? 'Preferences updated — the menu is re-checked for you.'
          : `You're in, ${res.member.name}! Add your dishes below.`,
        'success',
      );
      // Refresh the menu so dish safety is annotated against the member profile.
      await refreshMenu(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not join this group.', 'error');
    } finally {
      pendingRef.current -= 1;
      setBusy(null);
    }
  };

  const startEdit = () => {
    const v = viewer;
    if (!v || v.is_host) return;
    setJoinName(v.name);
    setJoinDiet(v.diet);
    setJoinAllergens(v.allergens);
    setEditingProfile(true);
  };

  const addItem = async (dishId: string) => {
    if (busy || !viewer) return;
    setBusy(`add:${dishId}`);
    pendingRef.current += 1;
    try {
      const res = await apiJson<{ item: GroupItem; group: GroupView }>(`/api/groups/${code}/items`, token, {
        method: 'POST',
        headers: memberHeaders(),
        body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
      });
      setState((prev) => (prev ? { ...prev, group: res.group } : prev));
      clearPreview();
      setJustAdded(dishId);
      window.setTimeout(() => setJustAdded((cur) => (cur === dishId ? null : cur)), 1400);
      onToast(`${res.item.name} ×${res.item.quantity} in the shared cart for ${res.item.member_name}.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not add that dish.', 'error');
    } finally {
      pendingRef.current -= 1;
      setBusy(null);
    }
  };

  const changeQty = async (item: GroupItem, quantity: number) => {
    if (busy) return;
    setBusy(`qty:${item.id}:${quantity}`);
    pendingRef.current += 1;
    try {
      const res = await apiJson<{ group: GroupView }>(
        `/api/groups/${code}/items/${item.id}`,
        token,
        {
          method: 'PATCH',
          headers: memberHeaders(),
          body: JSON.stringify({ quantity }),
        },
      );
      setState((prev) => (prev ? { ...prev, group: res.group } : prev));
      clearPreview();
      if (quantity === 0) onToast(`${item.name} removed from the shared cart.`, 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update that dish.', 'error');
    } finally {
      pendingRef.current -= 1;
      setBusy(null);
    }
  };

  const previewOrder = async () => {
    if (busy) return;
    setBusy('preview');
    pendingRef.current += 1;
    try {
      const res = await apiJson<GroupPreview>(`/api/groups/${code}/preview`, token, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setPreview(res);
      setAgreeExtra(false);
      setState((prev) => (prev ? { ...prev, group: res.group } : prev));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not preview the group order.', 'error');
    } finally {
      pendingRef.current -= 1;
      setBusy(null);
    }
  };

  const placeOrder = async () => {
    if (busy || !preview) return;
    if (preview.requires_extra_confirmation && !agreeExtra) {
      onToast('Tick the box to confirm a group order above ₹2,000.', 'error');
      return;
    }
    setBusy('place');
    pendingRef.current += 1;
    try {
      const res = await apiJson<{ order: Order; group: GroupView; message: string }>(
        `/api/groups/${code}/place`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            confirmation_id: preview.confirmation_id,
            confirm_above_2000: preview.requires_extra_confirmation && agreeExtra,
          }),
        },
      );
      setPreview(null);
      setAgreeExtra(false);
      setState((prev) => (prev ? { ...prev, group: res.group } : prev));
      onOrderPlaced(res.order);
      onToast(res.message, 'success');
    } catch (err) {
      const errCode = err instanceof ApiError ? err.code : '';
      if (['ITEMS_CHANGED', 'CONFIRMATION_EXPIRED', 'CONFIRMATION_USED', 'INVALID_CONFIRMATION'].includes(errCode)) {
        setPreview(null);
        setAgreeExtra(false);
        if (errCode === 'ITEMS_CHANGED') void refreshMenu(true);
      }
      onToast(err instanceof Error ? err.message : 'Could not place the group order.', 'error');
    } finally {
      pendingRef.current -= 1;
      setBusy(null);
    }
  };

  const cancelGroup = async () => {
    if (busy) return;
    setBusy('cancel');
    pendingRef.current += 1;
    try {
      const res = await apiJson<{ group: GroupView }>(`/api/groups/${code}/cancel`, token, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setState((prev) => (prev ? { ...prev, group: res.group } : prev));
      setPreview(null);
      setAgreeExtra(false);
      setConfirmCancel(false);
      onToast('Group order cancelled.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not cancel the group order.', 'error');
    } finally {
      pendingRef.current -= 1;
      setBusy(null);
    }
  };

  const shareUrl = group ? `${window.location.origin}${group.share_path}` : '';

  const copyShare = async () => {
    if (!shareUrl) return;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1900);
      onToast('Share link copied — send it to your friends!', 'success');
    } else {
      onToast('Could not copy automatically — select and copy the link field.', 'error');
    }
  };

  // ------------------------------------------------------------------ derived

  const isHost = Boolean(viewer?.is_host);
  const openForItems = Boolean(group?.status === 'OPEN' && group.restaurant.is_open);

  const visibleDishes = useMemo(() => {
    if (!menu) return [];
    const list = safeOnly && viewer ? menu.dishes.filter((d) => d.safe) : menu.dishes;
    return [...list].sort((a, b) => Number(b.safe) - Number(a.safe) || b.rating - a.rating);
  }, [menu, safeOnly, viewer]);

  const myQty = (dishId: string): number => {
    if (!group || !viewer) return 0;
    return group.items
      .filter((i) => i.member_id === viewer.member_id && i.dish_id === dishId)
      .reduce((n, i) => n + i.quantity, 0);
  };

  const canEditItem = (item: GroupItem): boolean =>
    Boolean(
      viewer && group?.status === 'OPEN' && (viewer.is_host || item.member_id === viewer.member_id),
    );

  const toggleAllergen = (a: string) => {
    setJoinAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const joinForm = (editing: boolean) => (
    <form className="group-join-form" onSubmit={(e) => void submitJoin(e)}>
      <label className="field">
        <span>Your name</span>
        <input
          value={joinName}
          onChange={(e) => setJoinName(e.target.value)}
          maxLength={40}
          placeholder="e.g. Ravi"
          autoComplete="off"
        />
      </label>
      <div className="field">
        <span>Your diet</span>
        <div className="group-diet-opts" role="group" aria-label="Your diet">
          {DIET_OPTIONS.map((d) => (
            <button
              key={d}
              type="button"
              className={`chip toggle ${joinDiet === d ? 'on' : ''}`}
              aria-pressed={joinDiet === d}
              onClick={() => setJoinDiet(d)}
            >
              <DietIcon diet={d} size={13} /> {DIET_LABELS[d]?.label ?? d}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Allergens to avoid</span>
        <div className="group-diet-opts" role="group" aria-label="Your allergens">
          {ALLERGEN_OPTIONS.map((a) => (
            <button
              key={a}
              type="button"
              className={`chip toggle danger ${joinAllergens.includes(a) ? 'on' : ''}`}
              aria-pressed={joinAllergens.includes(a)}
              onClick={() => toggleAllergen(a)}
            >
              <AllergenIcon allergen={a} size={13} /> {ALLERGEN_LABELS[a]?.label ?? a}
            </button>
          ))}
        </div>
        <small className="field-hint">
          Dishes with these allergens, or that break your diet, stay locked for you — even if friends
          can eat them.
        </small>
      </div>
      <div className="group-join-actions">
        {editing && (
          <button
            type="button"
            className="btn btn-ghost-dark btn-sm"
            onClick={() => setEditingProfile(false)}
            disabled={busy !== null}
          >
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy !== null || !joinName.trim()}>
          {busy === 'join' ? (
            <span className="spinner spinner-light" aria-hidden="true" />
          ) : editing ? (
            <IconCheck size={15} />
          ) : (
            <IconUsers size={15} />
          )}
          {editing ? 'Save my preferences' : 'Join & see the menu'}
        </button>
      </div>
    </form>
  );

  // ------------------------------------------------------------------ render

  return (
    <Overlay onClose={onClose} className="overlay-group" label="Group order">
      <div className="group-modal">
        {!state && menuLoading && (
          <div className="group-loading" aria-busy="true">
            <div className="skeleton sk-hero" />
            <div className="group-loading-body">
              <div className="skeleton sk-line w40" />
              <div className="skeleton sk-line w70" />
              <div className="skeleton sk-line w90" />
              <div className="skeleton sk-row" />
              <div className="skeleton sk-row" />
            </div>
          </div>
        )}

        {!state && !menuLoading && fatalError && (
          <div className="group-fatal">
            <span className="big-emoji">
              <IconLink size={30} />
            </span>
            <h3>We couldn&apos;t open this group order</h3>
            <p>{fatalError}</p>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Back to Twiggy
            </button>
          </div>
        )}

        {state && group && (
          <>
            <div className="group-hero">
              <img src={restaurantImage(group.restaurant.cuisine, group.restaurant.id)} alt="" />
              <span className="group-hero-shade" aria-hidden="true" />
              <div className="group-hero-top">
                <span className="glass-pill">
                  <IconUsers size={13} /> Group order · {group.code}
                </span>
                <CloseButton onClick={onClose} label="Close group order" />
              </div>
              <div className="group-hero-info">
                <h2>{group.restaurant.name}</h2>
                <div className="group-hero-meta">
                  <span className="glass-pill">{group.restaurant.cuisine}</span>
                  <span className="glass-pill rating">
                    <IconStar size={12} /> {group.restaurant.rating.toFixed(1)}
                  </span>
                  <span className="glass-pill">
                    <IconClock size={13} /> {group.restaurant.eta_minutes} min
                  </span>
                  <span className="glass-pill">
                    <IconBike size={14} /> {rupees(group.restaurant.delivery_fee)} delivery
                  </span>
                  <span className={`glass-pill ${group.status === 'OPEN' ? '' : 'danger'}`}>
                    {group.status === 'OPEN'
                      ? 'Open for friends'
                      : group.status === 'ORDERED'
                        ? 'Order placed'
                        : 'Cancelled'}
                  </span>
                </div>
              </div>
            </div>

            <div className="group-body">
              <div className="group-left">
                {isHost && group.status === 'OPEN' && (
                  <section className="group-share">
                    <div className="group-share-head">
                      <span className="group-share-ico" aria-hidden="true">
                        <IconUsers size={19} />
                      </span>
                      <div>
                        <strong>Invite friends to add their dishes</strong>
                        <p>
                          Share this link — they join from their phone in seconds. Each person&apos;s
                          picks are checked against their own diet and allergens.
                        </p>
                      </div>
                    </div>
                    <div className="group-share-row">
                      <input
                        className="group-share-input"
                        readOnly
                        value={shareUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        aria-label="Share link"
                      />
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => void copyShare()}>
                        {copied ? (
                          <>
                            <IconCheck size={14} /> Copied
                          </>
                        ) : (
                          <>
                            <IconCopy size={14} /> Copy link
                          </>
                        )}
                      </button>
                      <a
                        className="btn btn-ghost-dark btn-sm group-wa"
                        href={`https://wa.me/?text=${encodeURIComponent(
                          `Let's order together from ${group.restaurant.name} on Twiggy Genie — add your dishes here: ${shareUrl}`,
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Share on WhatsApp
                      </a>
                    </div>
                    <span className="group-code-line">
                      Join code <strong>{group.code}</strong> · anyone with the link can add dishes
                    </span>
                  </section>
                )}

                {!viewer && group.status === 'OPEN' && (
                  <section className="group-join">
                    <span className="eyebrow">
                      <IconUsers size={14} /> You&apos;re invited
                    </span>
                    <h3>Join {group.host_name}&apos;s group order</h3>
                    <p>
                      Pick your dishes and they&apos;ll appear in the shared cart for everyone. No
                      account needed to join — {group.host_name} places the final order.
                    </p>
                    {joinForm(false)}
                  </section>
                )}

                {!viewer && group.status !== 'OPEN' && (
                  <section className="group-join group-join-closed">
                    <h3>
                      {group.status === 'ORDERED'
                        ? 'This group order was already placed.'
                        : 'This group order was cancelled.'}
                    </h3>
                    <p>Ask {group.host_name} to start a new one if you&apos;d like to order together.</p>
                  </section>
                )}

                {viewer && (
                  <>
                    <div className="group-me">
                      <span className="group-avatar">{viewer.name.slice(0, 1).toUpperCase()}</span>
                      <div className="group-me-copy">
                        <strong>
                          You&apos;re ordering as {viewer.name}
                          {viewer.is_host ? ' · host' : ''}
                        </strong>
                        <div className="group-me-badges">
                          <span className="mini-tag soft">
                            {DIET_LABELS[viewer.diet]?.label ?? viewer.diet}
                          </span>
                          {viewer.allergens.length > 0 ? (
                            viewer.allergens.map((a) => (
                              <span key={a} className="mini-tag red">
                                No {ALLERGEN_LABELS[a]?.label ?? a}
                              </span>
                            ))
                          ) : (
                            <span className="mini-tag soft">No allergen filters</span>
                          )}
                        </div>
                      </div>
                      {!viewer.is_host && group.status === 'OPEN' && !editingProfile && (
                        <button type="button" className="link-btn" onClick={startEdit}>
                          Edit my preferences
                        </button>
                      )}
                    </div>

                    {viewer && editingProfile && (
                      <section className="group-profile-edit">
                        <strong>Edit your preferences in this group</strong>
                        {joinForm(true)}
                      </section>
                    )}

                    <section className="group-menu">
                      <div className="group-menu-head">
                        <div>
                          <h3>Menu at {group.restaurant.name}</h3>
                          <span className="group-menu-sub">
                            {menu
                              ? `${menu.count} dishes · ${menu.dishes.filter((d) => d.safe).length} safe for ${viewer.name}`
                              : 'Loading menu…'}
                          </span>
                        </div>
                        <button
                          type="button"
                          className={`filter-chip ${safeOnly ? 'on' : ''}`}
                          aria-pressed={safeOnly}
                          onClick={() => setSafeOnly((v) => !v)}
                        >
                          <IconShield size={14} /> Safe for me
                        </button>
                      </div>

                      {group.status === 'OPEN' && !group.restaurant.is_open && (
                        <div className="group-notice warn">
                          <IconLock size={15} /> {group.restaurant.name} is closed right now (
                          {group.restaurant.open_hours}). Adding items is paused until it reopens.
                        </div>
                      )}
                      {group.status === 'ORDERED' && (
                        <div className="group-notice ok">
                          <IconCheck size={15} /> Order {group.order?.id} was placed — the menu is
                          read-only now.
                        </div>
                      )}
                      {group.status === 'CANCELLED' && (
                        <div className="group-notice">This group order was cancelled — read-only.</div>
                      )}

                      {menuError && !menu && (
                        <div className="inline-error">
                          <span className="inline-error-msg">
                            <IconAlert size={15} /> {menuError}
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost-dark btn-sm"
                            onClick={() => void refreshMenu(false)}
                          >
                            Try again
                          </button>
                        </div>
                      )}

                      {menuLoading && !menu && (
                        <div className="group-menu-loading">
                          {[0, 1, 2, 3].map((i) => (
                            <div key={i} className="skeleton sk-row" />
                          ))}
                        </div>
                      )}

                      {menu && (
                        <div className={`group-dishes ${menuLoading ? 'is-updating' : ''}`}>
                          {visibleDishes.length === 0 && (
                            <div className="group-menu-empty">
                              <IconLock size={20} />
                              <strong>No dishes match &quot;Safe for me&quot;.</strong>
                              <span>
                                Turn the filter off to see the whole menu — unsafe dishes stay locked.
                              </span>
                            </div>
                          )}
                          {visibleDishes.map((dish) => {
                            const qty = myQty(dish.id);
                            const added = justAdded === dish.id;
                            const isBusy = busy === `add:${dish.id}`;
                            return (
                              <article key={dish.id} className={`gdish ${dish.safe ? '' : 'blocked'}`}>
                                <div className="gdish-thumb">
                                  <img
                                    src={dishImage(dish.name, group.restaurant.cuisine)}
                                    alt=""
                                    loading="lazy"
                                  />
                                  {!dish.safe && (
                                    <span className="dish-locked" aria-label="Blocked for you">
                                      <IconLock size={20} />
                                    </span>
                                  )}
                                </div>
                                <div className="gdish-info">
                                  <div className="dish-name-row">
                                    <VegMark type={dish.veg_type} size="sm" />
                                    <h4>{dish.name}</h4>
                                    {dish.jain_friendly && <span className="mini-tag green">Jain</span>}
                                    {qty > 0 && <span className="mini-tag soft">×{qty} yours</span>}
                                  </div>
                                  <div className="gdish-meta">
                                    <span>
                                      <IconStar size={11} /> {dish.rating.toFixed(1)}
                                    </span>
                                    <span>
                                      <IconClock size={12} /> {dish.eta_minutes} min
                                    </span>
                                    <AllergenChips allergens={dish.allergens} />
                                  </div>
                                  {!dish.safe && dish.blocked_reasons.length > 0 && (
                                    <div className="blocked-note">
                                      <IconShield size={13} />
                                      <span>
                                        Not for {viewer.name}: {dish.blocked_reasons.join(' ')}
                                      </span>
                                    </div>
                                  )}
                                </div>
                                <div className="gdish-action">
                                  <span className="dish-price">{rupees(dish.price)}</span>
                                  {group.status === 'OPEN' ? (
                                    <button
                                      type="button"
                                      className={`add-btn ${added ? 'added' : ''}`}
                                      disabled={!dish.safe || !openForItems || busy !== null}
                                      onClick={() => void addItem(dish.id)}
                                      title={
                                        !dish.safe
                                          ? dish.blocked_reasons.join(' ')
                                          : !group.restaurant.is_open
                                            ? 'This kitchen is closed right now'
                                            : `Add ${dish.name} for ${viewer.name}`
                                      }
                                    >
                                      {isBusy ? (
                                        <span className="spinner spinner-light" aria-hidden="true" />
                                      ) : added ? (
                                        <>
                                          <IconCheck size={14} /> Added
                                        </>
                                      ) : (
                                        <>
                                          <IconPlus size={14} /> Add
                                        </>
                                      )}
                                    </button>
                                  ) : (
                                    <span className="gdish-locked-note">
                                      {group.status === 'ORDERED' ? 'Ordered' : 'Closed'}
                                    </span>
                                  )}
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </>
                )}
              </div>

              <aside className="group-side">
                {group.status === 'ORDERED' && group.order && (
                  <div className="group-placed">
                    <div className="group-placed-head">
                      <span className="group-placed-ico" aria-hidden="true">
                        <IconParty size={26} />
                      </span>
                      <div>
                        <strong>Group order placed!</strong>
                        <p>
                          {group.order.id} · {rupees(group.order.total)} ·{' '}
                          {STATUS_LABELS[group.order.status] ?? group.order.status}
                        </p>
                      </div>
                    </div>
                    <span className="group-placed-eta">
                      <IconClock size={13} /> ETA {group.order.eta_minutes} min · no more changes can
                      be added
                    </span>
                    {isHost ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm btn-block"
                        onClick={() => onTrackOrder(group.order!.id)}
                      >
                        Track live order <IconArrowRight size={14} />
                      </button>
                    ) : (
                      <span className="group-placed-note">
                        {group.host_name} can follow the live delivery in Orders.
                      </span>
                    )}
                  </div>
                )}

                {group.status === 'CANCELLED' && (
                  <div className="group-cancelled">
                    <strong>Group order cancelled</strong>
                    <span>
                      Nothing was placed. Ask {group.host_name} to start a new group order.
                    </span>
                  </div>
                )}

                <section className="group-members">
                  <div className="group-side-head">
                    <h3>
                      <IconUsers size={16} /> Who&apos;s in
                    </h3>
                    <span>
                      {group.members.length}/{12}
                    </span>
                  </div>
                  <ul className="group-member-list">
                    {group.members.map((m) => (
                      <li
                        key={m.id}
                        className={`group-member ${m.id === viewer?.member_id ? 'me' : ''}`}
                      >
                        <span className="group-avatar sm">{m.name.slice(0, 1).toUpperCase()}</span>
                        <div className="group-member-copy">
                          <strong>
                            {m.name}
                            {m.is_host && <span className="mini-tag green">Host</span>}
                            {m.id === viewer?.member_id && <span className="mini-tag soft">You</span>}
                          </strong>
                          <span className="group-member-diet">
                            {DIET_LABELS[m.diet]?.label ?? m.diet}
                            {m.allergens.length > 0
                              ? ` · no ${m.allergens
                                  .map((a) => (ALLERGEN_LABELS[a]?.label ?? a).toLowerCase())
                                  .join(', ')}`
                              : ' · no allergen filters'}
                          </span>
                        </div>
                        <span className="group-member-sub">
                          {m.item_count > 0 ? rupees(m.subtotal) : '—'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="group-items">
                  <div className="group-side-head">
                    <h3>
                      <IconBag size={16} /> Shared dishes
                    </h3>
                    <span>
                      {group.summary.item_count} item{group.summary.item_count === 1 ? '' : 's'}
                    </span>
                  </div>
                  {group.items.length === 0 ? (
                    <div className="group-items-empty">
                      <span aria-hidden="true">
                        <IconBag size={22} />
                      </span>
                      <p>
                        {viewer
                          ? viewer.is_host
                            ? 'Nothing here yet — add your own picks or share the link with friends.'
                            : 'Nothing here yet — add your first dish from the menu.'
                          : 'The shared cart is empty so far.'}
                      </p>
                    </div>
                  ) : (
                    <ul className="group-item-list">
                      {group.items.map((item) => {
                        const editable = canEditItem(item);
                        const rowBusy = busy?.startsWith(`qty:${item.id}:`) ?? false;
                        return (
                          <li key={item.id} className="gitem">
                            <div className="gitem-info">
                              <div className="gitem-name">
                                <VegMark type={item.veg_type} size="sm" />
                                <span>{item.name}</span>
                              </div>
                              <span className="gitem-by">
                                for {item.member_name} · {rupees(item.unit_price)} each
                              </span>
                            </div>
                            <div className="gitem-side">
                              {editable ? (
                                <div className="qty qty-sm" aria-label={`Quantity for ${item.name}`}>
                                  <button
                                    type="button"
                                    aria-label={
                                      item.quantity > 1
                                        ? `Remove one ${item.name}`
                                        : `Remove ${item.name} from the shared cart`
                                    }
                                    disabled={busy !== null}
                                    onClick={() => void changeQty(item, item.quantity - 1)}
                                  >
                                    {item.quantity === 1 ? (
                                      <IconTrash size={12} />
                                    ) : (
                                      <IconMinus size={12} />
                                    )}
                                  </button>
                                  <span>{rowBusy ? '…' : item.quantity}</span>
                                  <button
                                    type="button"
                                    aria-label={`Add one more ${item.name}`}
                                    disabled={busy !== null || item.quantity >= 50}
                                    onClick={() => void changeQty(item, item.quantity + 1)}
                                  >
                                    <IconPlus size={12} />
                                  </button>
                                </div>
                              ) : (
                                <span className="gitem-qty">×{item.quantity}</span>
                              )}
                              <span className="gitem-total">{rupees(item.line_total)}</span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                {group.summary.item_count > 0 && (
                  <section className="group-summary">
                    <div>
                      <span>Subtotal</span>
                      <span>{rupees(group.summary.subtotal)}</span>
                    </div>
                    <div>
                      <span>Delivery fee</span>
                      <span>{rupees(group.summary.delivery_fee)}</span>
                    </div>
                    <div>
                      <span>Taxes (5%)</span>
                      <span>{rupees(group.summary.taxes)}</span>
                    </div>
                    <div className="total">
                      <span>Total</span>
                      <span>{rupees(group.summary.total)}</span>
                    </div>
                    {group.summary.eta_minutes !== null && (
                      <div className="eta">
                        <span>Estimated arrival</span>
                        <span>
                          <IconClock size={12} /> {group.summary.eta_minutes} min
                        </span>
                      </div>
                    )}
                  </section>
                )}

                {isHost && group.status === 'OPEN' && (
                  <section className="group-checkout">
                    {!preview ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary btn-block"
                          disabled={
                            busy !== null ||
                            group.summary.item_count === 0 ||
                            !group.restaurant.is_open
                          }
                          onClick={() => void previewOrder()}
                        >
                          {busy === 'preview' ? (
                            <span className="spinner spinner-light" aria-hidden="true" />
                          ) : (
                            <IconSparkles size={15} />
                          )}
                          Preview &amp; confirm
                        </button>
                        <p className="group-checkout-hint">
                          {group.summary.item_count === 0
                            ? 'Add at least one dish before placing the order.'
                            : !group.restaurant.is_open
                              ? 'This kitchen is closed right now.'
                              : 'Preview is free — nothing is ordered until you confirm. Only you, the host, can place it.'}
                        </p>
                      </>
                    ) : (
                      <div className="group-confirm">
                        <strong className="group-confirm-title">Confirm group order</strong>
                        <p>{preview.message}</p>
                        <div className="group-confirm-totals">
                          <span>Total to pay</span>
                          <strong>{rupees(preview.total)}</strong>
                        </div>
                        <span className="group-confirm-meta">
                          ETA {preview.eta_minutes} min · expires {clockTime(preview.expires_at)}
                        </span>
                        {preview.warnings.length > 0 && (
                          <ul className="group-warnings">
                            {preview.warnings.map((w) => (
                              <li key={w}>
                                <IconAlert size={13} aria-hidden="true" />
                                <span>{w}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {preview.requires_extra_confirmation && (
                          <label className="group-extra-check">
                            <input
                              type="checkbox"
                              checked={agreeExtra}
                              onChange={(e) => setAgreeExtra(e.target.checked)}
                            />
                            <span>
                              I understand this group order is above ₹2,000 and want to place it anyway.
                            </span>
                          </label>
                        )}
                        <div className="group-confirm-actions">
                          <button
                            type="button"
                            className="btn btn-ghost-dark btn-sm"
                            disabled={busy !== null}
                            onClick={() => {
                              setPreview(null);
                              setAgreeExtra(false);
                            }}
                          >
                            Keep editing
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={
                              busy !== null ||
                              (preview.requires_extra_confirmation && !agreeExtra)
                            }
                            onClick={() => void placeOrder()}
                          >
                            {busy === 'place' ? (
                              <span className="spinner spinner-light" aria-hidden="true" />
                            ) : (
                              <IconCheck size={15} />
                            )}
                            Place group order
                          </button>
                        </div>
                      </div>
                    )}

                    {!preview && (
                      <div className="group-cancel-zone">
                        {!confirmCancel ? (
                          <button
                            type="button"
                            className="link-btn danger"
                            onClick={() => setConfirmCancel(true)}
                            disabled={busy !== null}
                          >
                            Cancel this group order
                          </button>
                        ) : (
                          <div className="group-cancel-confirm">
                            <span>Cancel the group? Friends won&apos;t be able to add dishes.</span>
                            <div>
                              <button
                                type="button"
                                className="btn btn-ghost-dark btn-sm"
                                onClick={() => setConfirmCancel(false)}
                                disabled={busy !== null}
                              >
                                Keep it
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => void cancelGroup()}
                                disabled={busy !== null}
                              >
                                {busy === 'cancel' ? 'Cancelling…' : 'Yes, cancel'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                )}

                {!isHost && group.status === 'OPEN' && viewer && (
                  <p className="group-waiting">
                    <IconLock size={13} /> Only {group.host_name} can place the group order. Add
                    your dishes — the shared cart updates live.
                  </p>
                )}
                {!viewer && group.status === 'OPEN' && (
                  <p className="group-waiting">
                    <IconUsers size={13} /> Join above to add dishes to the shared cart.
                  </p>
                )}
              </aside>
            </div>
          </>
        )}
      </div>
    </Overlay>
  );
}
