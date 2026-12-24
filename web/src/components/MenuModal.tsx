import { useEffect, useMemo, useState } from 'react';
import type { Cart, MenuResult } from '../types';
import { apiJson, rupees } from '../lib/api';
import { dishImage, restaurantImage } from '../lib/visuals';
import {
  IconArrowRight,
  IconBike,
  IconCheck,
  IconClock,
  IconLeaf,
  IconLock,
  IconPlus,
  IconShield,
  IconSliders,
  IconStar,
  IconStore,
  IconUsers,
  IconUtensils,
  IconX,
} from './icons';
import { AllergenChips, CloseButton, Overlay, SpiceMeter, VegMark } from './ui';

export default function MenuModal({
  token,
  restaurantId,
  cart,
  onClose,
  onAdd,
  onQty,
  onOpenCart,
  onStartGroup,
}: {
  token: string;
  restaurantId: string;
  cart: Cart;
  onClose: () => void;
  onAdd: (dishId: string, quantity?: number) => Promise<boolean>;
  onQty: (dishId: string, quantity: number) => Promise<void>;
  onOpenCart: () => void;
  onStartGroup?: (restaurantId: string) => void;
}) {
  const [data, setData] = useState<MenuResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [safeOnly, setSafeOnly] = useState(false);
  const [vegOnly, setVegOnly] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (safeOnly) params.set('safe_only', '1');
    if (vegOnly) params.set('veg_only', '1');
    if (cart.restaurant && cart.restaurant.id === restaurantId) params.set('limit', '100');
    const qs = params.toString();
    apiJson<MenuResult>(`/api/restaurants/${restaurantId}/menu${qs ? `?${qs}` : ''}`, token)
      .then((res) => {
        if (alive) setData(res);
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'Could not load this menu.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token, restaurantId, safeOnly, vegOnly, cart.restaurant]);

  // Safety first, then best rated.
  const dishes = useMemo(() => {
    if (!data) return [];
    return [...data.dishes].sort((a, b) => {
      if (a.safe !== b.safe) return a.safe ? -1 : 1;
      return b.rating - a.rating;
    });
  }, [data]);

  const restaurant = data?.restaurant ?? null;
  const totalDishes = data?.count ?? 0;
  const safeDishes = data?.dishes.filter((d) => d.safe).length ?? 0;
  const cartCountHere = cart.items.reduce((n, i) => n + i.quantity, 0);
  const cartElsewhere = cart.restaurant && cart.restaurant.id !== restaurantId;

  const handleAdd = async (dishId: string) => {
    setBusyId(dishId);
    try {
      const ok = await onAdd(dishId, 1);
      if (ok) {
        setJustAdded(dishId);
        window.setTimeout(() => setJustAdded((cur) => (cur === dishId ? null : cur)), 1600);
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Overlay onClose={onClose} className="overlay-menu" label="Restaurant menu">
      <div className="menu-modal">
        {loading && !data && (
          <div className="menu-loading">
            <div className="skeleton sk-hero" />
            <div className="menu-loading-body">
              <div className="skeleton sk-line w40" />
              <div className="skeleton sk-line w70" />
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="skeleton sk-row" />
              ))}
            </div>
          </div>
        )}

        {error && !data && (
          <div className="menu-error">
            <span className="big-emoji">
              <IconUtensils size={36} />
            </span>
            <h3>We couldn&apos;t open this menu</h3>
            <p>{error}</p>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Back to restaurants
            </button>
          </div>
        )}

        {data && restaurant && (
          <>
            <div className="menu-hero">
              <img src={restaurantImage(restaurant.cuisine, restaurant.id)} alt="" />
              <span className="menu-hero-shade" aria-hidden="true" />
              <div className="menu-hero-top">
                <span className="glass-pill">
                  <IconUtensils size={13} /> {restaurant.cuisine}
                </span>
                <CloseButton onClick={onClose} label="Close menu" />
              </div>
              <div className="menu-hero-info">
                <h2>{restaurant.name}</h2>
                <div className="menu-hero-meta">
                  <span className="glass-pill rating">
                    <IconStar size={12} /> {restaurant.rating.toFixed(1)}
                  </span>
                  <span className="glass-pill">
                    <IconClock size={13} /> {restaurant.eta_minutes} min
                  </span>
                  <span className="glass-pill">
                    <IconBike size={14} /> {rupees(restaurant.delivery_fee)} delivery
                  </span>
                  <span className="glass-pill">
                    <IconClock size={13} /> {restaurant.open_hours}
                  </span>
                  {!restaurant.is_open && <span className="glass-pill danger">Closed right now</span>}
                </div>
              </div>
            </div>

            <div className="menu-desc">
              <p>{restaurant.description}</p>
              {restaurant.description_flagged && (
                <div className="flag-note">
                  <IconShield size={15} />
                  <span>
                    This listing contained suspicious instructions in its description. They were stripped and
                    ignored — Genie only trusts structured menu data.
                  </span>
                </div>
              )}
            </div>

            <div className="menu-toolbar">
              <div className="menu-toolbar-left">
                <span className="menu-count">
                  <strong>{totalDishes}</strong> dishes · <strong>{safeDishes}</strong> safe for you
                </span>
                {cartElsewhere && (
                  <span className="menu-cart-note">
                    Cart has {cart.restaurant?.name} items
                  </span>
                )}
              </div>
              <div className="menu-toggles">
                <button
                  type="button"
                  className={`filter-chip ${safeOnly ? 'on' : ''}`}
                  aria-pressed={safeOnly}
                  onClick={() => setSafeOnly((v) => !v)}
                >
                  <IconShield size={14} /> Safe for me
                </button>
                <button
                  type="button"
                  className={`filter-chip ${vegOnly ? 'on' : ''}`}
                  aria-pressed={vegOnly}
                  onClick={() => setVegOnly((v) => !v)}
                >
                  <IconLeaf size={14} /> Veg only
                </button>
              </div>
            </div>

            <div className="menu-list">
              {loading && (
                <div className="menu-refreshing">
                  <span className="spinner" aria-hidden="true" /> Updating menu…
                </div>
              )}
              {!loading && dishes.length === 0 && (
                <div className="menu-empty">
                  <IconSliders size={22} />
                  <strong>No dishes match these filters</strong>
                  <span>Turn off a filter to see the full menu.</span>
                  <button
                    type="button"
                    className="btn btn-ghost-dark btn-sm"
                    onClick={() => {
                      setSafeOnly(false);
                      setVegOnly(false);
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              )}
              {dishes.map((dish) => {
                const inCart = cart.items.find((i) => i.dishId === dish.id);
                const isBusy = busyId === dish.id;
                const added = justAdded === dish.id;
                return (
                  <article key={dish.id} className={`dish-row ${dish.safe ? '' : 'blocked'}`}>
                    <div className="dish-thumb">
                      <img src={dishImage(dish.name, restaurant.cuisine)} alt="" loading="lazy" />
                      {!dish.safe && (
                        <span className="dish-locked" aria-label="Blocked by your guardrails">
                          <IconLock size={20} />
                        </span>
                      )}
                    </div>
                    <div className="dish-info">
                      <div className="dish-name-row">
                        <VegMark type={dish.veg_type} size="sm" />
                        <h4>{dish.name}</h4>
                        {dish.jain_friendly && <span className="mini-tag green">Jain</span>}
                      </div>
                      <div className="dish-meta">
                        <span className="dish-rating">
                          <IconStar size={11} /> {dish.rating.toFixed(1)}
                        </span>
                        <SpiceMeter level={dish.spice_level} />
                        <span className="dish-prep">
                          <IconClock size={12} /> {dish.eta_minutes} min
                        </span>
                      </div>
                      <div className="dish-tags">
                        <AllergenChips allergens={dish.allergens} />
                        {dish.allergens.length === 0 && dish.safe && (
                          <span className="mini-tag soft">No flagged allergens</span>
                        )}
                      </div>
                      {!dish.safe && dish.blocked_reasons.length > 0 && (
                        <div className="blocked-note">
                          <IconShield size={13} />
                          <span>Blocked for you: {dish.blocked_reasons.join(' ')}</span>
                        </div>
                      )}
                    </div>
                    <div className="dish-action">
                      <span className="dish-price">{rupees(dish.price)}</span>
                      {inCart ? (
                        <div className="qty qty-sm">
                          <button
                            type="button"
                            aria-label={`Remove one ${dish.name}`}
                            onClick={() => void onQty(dish.id, inCart.quantity - 1)}
                          >
                            −
                          </button>
                          <span>{inCart.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Add one more ${dish.name}`}
                            onClick={() => void onQty(dish.id, inCart.quantity + 1)}
                            disabled={inCart.quantity >= 50}
                          >
                            <IconPlus size={13} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={`add-btn ${added ? 'added' : ''}`}
                          disabled={!dish.safe || !restaurant.is_open || isBusy}
                          onClick={() => void handleAdd(dish.id)}
                          title={
                            !dish.safe
                              ? dish.blocked_reasons.join(' ')
                              : !restaurant.is_open
                                ? 'This restaurant is closed right now'
                                : `Add ${dish.name} to cart`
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
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="menu-foot">
              <span className="menu-foot-note">
                {cartCountHere > 0 ? (
                  <>
                    <strong>{cartCountHere}</strong> item{cartCountHere > 1 ? 's' : ''} in your cart
                    {cart.restaurant ? ` · ${cart.restaurant.name}` : ''}
                  </>
                ) : (
                  'Prices in ₹ · taxes and delivery shown in cart'
                )}
              </span>
              <div className="menu-foot-actions">
                {onStartGroup && restaurant.is_open && (
                  <button
                    type="button"
                    className="btn btn-soft btn-sm"
                    onClick={() => {
                      onClose();
                      onStartGroup(restaurantId);
                    }}
                  >
                    <IconUsers size={15} /> Start group order
                  </button>
                )}
                <button type="button" className="btn btn-ghost-dark btn-sm" onClick={onClose}>
                  Keep browsing
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    onClose();
                    onOpenCart();
                  }}
                  disabled={cartCountHere === 0}
                >
                  View cart <IconArrowRight size={15} />
                </button>
              </div>
            </div>
          </>
        )}

        {data && !restaurant && (
          <div className="menu-error">
            <span className="big-emoji">
              <IconStore size={36} />
            </span>
            <h3>Restaurant not found</h3>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Back to restaurants
            </button>
          </div>
        )}

        {!loading && error && data && (
          <button type="button" className="menu-error-close" onClick={onClose} aria-label="Close">
            <IconX size={18} />
          </button>
        )}
      </div>
    </Overlay>
  );
}
