import { useEffect, useMemo, useRef, useState } from 'react';
import type { Cart, SearchResult, User } from '../types';
import { apiJson, rupees } from '../lib/api';
import {
  ALLERGEN_LABELS,
  CUISINES,
  DIET_LABELS,
  dishImage,
  restaurantImage,
} from '../lib/visuals';
import FoodScene from './FoodScene';
import MenuModal from './MenuModal';
import Suggestions from './Suggestions';
import {
  IconAlert,
  IconArrowRight,
  IconCheck,
  IconClock,
  IconLeaf,
  IconMapPin,
  IconPlus,
  IconSearch,
  IconShield,
  IconSliders,
  IconSparkles,
  IconStar,
  IconUsers,
  IconUtensils,
  IconX,
} from './icons';
import { VegMark } from './ui';

type SortKey = 'recommended' | 'rating' | 'fast' | 'price';

const SORT_LABELS: Record<SortKey, string> = {
  recommended: 'Recommended',
  rating: 'Top rated',
  fast: 'Fastest delivery',
  price: 'Best price pick',
};

export default function Discover({
  token,
  user,
  cart,
  profileKey,
  onAdd,
  onQty,
  onOpenCart,
  onAskGenie,
  onStartGroup,
}: {
  token: string;
  user: User;
  cart: Cart;
  profileKey: string;
  onAdd: (dishId: string, quantity?: number) => Promise<boolean>;
  onQty: (dishId: string, quantity: number) => Promise<void>;
  onOpenCart: () => void;
  onAskGenie: (prefill?: string) => void;
  onStartGroup: (restaurantId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [fast, setFast] = useState(false);
  const [topRated, setTopRated] = useState(false);
  const [sort, setSort] = useState<SortKey>('recommended');
  const [results, setResults] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const listRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  // Live search: debounce typing so the kitchen list follows along.
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(search.trim()), 320);
    return () => window.clearTimeout(t);
  }, [search]);

  const filtersActive = Boolean(debounced || cuisine || vegOnly || fast || topRated);

  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    if (debounced) p.set('q', debounced);
    if (cuisine) p.set('cuisine', cuisine);
    if (vegOnly) p.set('veg', '1');
    if (fast) p.set('max_eta_minutes', '30');
    if (topRated) p.set('min_rating', '4.5');
    p.set('limit', '24');
    return p.toString();
  }, [debounced, cuisine, vegOnly, fast, topRated]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    apiJson<SearchResult>(`/api/restaurants?${queryString}`, token)
      .then((res) => {
        if (alive) setResults(res);
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'Could not load restaurants.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // profileKey re-runs the search when city, diet or allergens change.
  }, [token, queryString, reloadKey, profileKey]);

  const restaurants = useMemo(() => {
    const list = results?.restaurants ?? [];
    if (sort === 'recommended') return list;
    const copy = [...list];
    if (sort === 'rating') copy.sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes);
    if (sort === 'fast') copy.sort((a, b) => a.eta_minutes - b.eta_minutes || b.rating - a.rating);
    if (sort === 'price')
      copy.sort(
        (a, b) => (a.best_dish?.price ?? Number.MAX_SAFE_INTEGER) - (b.best_dish?.price ?? Number.MAX_SAFE_INTEGER),
      );
    return copy;
  }, [results, sort]);

  const clearFilters = () => {
    setSearch('');
    setDebounced('');
    setCuisine('');
    setVegOnly(false);
    setFast(false);
    setTopRated(false);
  };

  const scrollToList = () => {
    window.setTimeout(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };

  const pickCuisine = (name: string) => {
    setCuisine((cur) => (cur === name ? '' : name));
    scrollToList();
  };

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

  const diet = DIET_LABELS[user.diet] ?? { label: user.diet, hint: '' };
  const safeLine = [
    diet.label,
    user.allergens.length
      ? `no ${user.allergens.map((a) => (ALLERGEN_LABELS[a]?.label ?? a).toLowerCase()).join(', ')}`
      : 'no allergen filters',
    `budget ${rupees(user.budget)}`,
  ];

  return (
    <div className="discover">
      {/* ---------------- Hero ---------------- */}
      <section className="d-hero">
        <div className="d-hero-bg" aria-hidden="true">
          <span className="blob b1" />
          <span className="blob b2" />
          <span className="blob b3" />
          <span className="grain" />
        </div>
        <div className="d-hero-copy">
          <span className="eyebrow">
            <IconMapPin size={14} /> Delivering to {user.address_label || user.city}
            <i className="dot-sep" /> {user.city}
          </span>
          <h1>
            Great food, <span className="grad-text">zero guesswork.</span>
          </h1>
          <p className="lede">
            Browse {user.city}&apos;s best kitchens, or let Genie plan it from a single sentence. Every dish
            is checked against your diet and allergies <em>before</em> you can add it.
          </p>

          <form
            className="hero-search"
            onSubmit={(e) => {
              e.preventDefault();
              setDebounced(search.trim());
              scrollToList();
            }}
            role="search"
          >
            <IconSearch size={20} />
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dosa, biryani, paneer, momos…"
              aria-label="Search dishes and restaurants"
            />
            {search && (
              <button
                type="button"
                className="hero-search-clear"
                onClick={() => {
                  setSearch('');
                  setDebounced('');
                  searchRef.current?.focus();
                }}
                aria-label="Clear search"
              >
                <IconX size={15} />
              </button>
            )}
            <button type="submit" className="btn btn-primary hero-search-btn">
              Find food
            </button>
          </form>

          <div className="hero-quick">
            <button
              type="button"
              className={`filter-chip glass ${vegOnly ? 'on' : ''}`}
              aria-pressed={vegOnly}
              onClick={() => setVegOnly((v) => !v)}
            >
              <IconLeaf size={14} /> Pure veg
            </button>
            <button
              type="button"
              className={`filter-chip glass ${fast ? 'on' : ''}`}
              aria-pressed={fast}
              onClick={() => setFast((v) => !v)}
            >
              <IconClock size={14} /> Under 30 min
            </button>
            <button
              type="button"
              className={`filter-chip glass ${topRated ? 'on' : ''}`}
              aria-pressed={topRated}
              onClick={() => setTopRated((v) => !v)}
            >
              <IconStar size={13} /> Rated 4.5+
            </button>
          </div>

          <div className="hero-stats">
            <div>
              <strong>120+</strong>
              <span>curated kitchens</span>
            </div>
            <div>
              <strong>3,000+</strong>
              <span>dishes with allergen tags</span>
            </div>
            <div>
              <strong>6</strong>
              <span>cities & growing</span>
            </div>
            <div>
              <strong>0</strong>
              <span>allergen slips in evals</span>
            </div>
          </div>
        </div>

        <div className="d-hero-art">
          <FoodScene variant="discover" />
        </div>
      </section>

      {/* ---------------- Time of day + weather suggestions (bonus) ---------------- */}
      <Suggestions
        token={token}
        user={user}
        profileKey={profileKey}
        onOpenMenu={(restaurantId) => setMenuId(restaurantId)}
        onAskGenie={onAskGenie}
        onAdd={onAdd}
      />

      {/* ---------------- Cuisine explorer ---------------- */}
      <section className="cuisine-strip" aria-label="Explore by cuisine">
        <div className="section-head">
          <div>
            <span className="kicker">What are you craving?</span>
            <h2>Pick a mood, we&apos;ll find the kitchen</h2>
          </div>
          {cuisine && (
            <button type="button" className="link-btn" onClick={() => setCuisine('')}>
              Show all cuisines <IconX size={13} />
            </button>
          )}
        </div>
        <div className="cuisine-row">
          {CUISINES.map((c, i) => {
            const active = cuisine === c.name;
            return (
              <button
                key={c.name}
                type="button"
                className={`cuisine-tile ${active ? 'active' : ''}`}
                style={{ animationDelay: `${i * 55}ms`, ['--tile-grad' as string]: c.gradient }}
                aria-pressed={active}
                onClick={() => pickCuisine(c.name)}
              >
                <img src={c.image} alt="" loading="lazy" />
                <span className="cuisine-shade" aria-hidden="true" />
                <span className="cuisine-text">
                  <strong>{c.name}</strong>
                  <small>{c.tagline}</small>
                </span>
                <span className="cuisine-go" aria-hidden="true">
                  <IconArrowRight size={14} />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ---------------- Genie banner ---------------- */}
      <section className="genie-banner">
        <div className="genie-banner-glow" aria-hidden="true" />
        <div className="genie-banner-copy">
          <span className="eyebrow light">
            <IconSparkles size={14} /> Meet Genie · your AI food concierge
          </span>
          <h2>
            Can&apos;t decide? <span>Just say what you&apos;re craving.</span>
          </h2>
          <p>
            “Something spicy under ₹300, no peanuts, in 30 minutes.” Genie searches, filters, previews your
            cart and only places the order when you say yes.
          </p>
          <div className="genie-banner-actions">
            <button type="button" className="btn btn-light" onClick={() => onAskGenie()}>
              <IconSparkles size={16} /> Ask Genie <IconArrowRight size={16} />
            </button>
            <button
              type="button"
              className="btn btn-glass"
              onClick={() => onAskGenie('Something spicy under ₹300 that arrives in 30 minutes')}
            >
              Try: “Something spicy under ₹300”
            </button>
          </div>
        </div>
        <div className="genie-banner-art" aria-hidden="true">
          <span className="gb-bubble gb-1">“Make it two”</span>
          <span className="gb-bubble gb-2">“No peanuts, please”</span>
          <span className="gb-bubble gb-3">“Jain lunch, gluten free”</span>
          <span className="gb-plate gb-plate-1">
            <img src="/img/biryani-2.jpg" alt="" />
          </span>
          <span className="gb-plate gb-plate-2">
            <img src="/img/paneer-2.jpg" alt="" />
          </span>
          <span className="gb-plate gb-plate-3">
            <img src="/img/dessert-3.jpg" alt="" />
          </span>
          <span className="gb-orb" aria-hidden="true">
            <IconSparkles size={27} />
          </span>
        </div>
      </section>

      {/* ---------------- Restaurant list ---------------- */}
      <section className="rest-section" ref={listRef} id="restaurants">
        <div className="rest-head">
          <div>
            <span className="kicker">
              <IconShield size={13} /> Guardrails active
            </span>
            <h2>
              {cuisine ? `${cuisine} kitchens` : 'Kitchens near you'} in {user.city}
              {results && !loading && <span className="count-pill">{results.count}</span>}
            </h2>
            <div className="safe-line">
              {safeLine.map((s) => (
                <span key={s} className="safe-chip">
                  {s}
                </span>
              ))}
              {filtersActive && (
                <button type="button" className="link-btn" onClick={clearFilters}>
                  Clear filters <IconX size={12} />
                </button>
              )}
            </div>
          </div>
          <label className="sort-select">
            <IconSliders size={15} />
            <span>Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort restaurants">
              {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                <option key={k} value={k}>
                  {SORT_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {error && (
          <div className="inline-error">
            <span className="inline-error-msg">
              <IconAlert size={15} /> {error}
            </span>
            <button type="button" className="btn btn-ghost-dark btn-sm" onClick={() => setReloadKey((k) => k + 1)}>
              Try again
            </button>
          </div>
        )}

        {!error && loading && (
          <div className="rest-grid" aria-busy="true">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="rest-card skeleton-card">
                <div className="skeleton sk-media" />
                <div className="sk-body">
                  <div className="skeleton sk-line w60" />
                  <div className="skeleton sk-line w40" />
                  <div className="skeleton sk-line w90" />
                  <div className="skeleton sk-pill" />
                </div>
              </div>
            ))}
          </div>
        )}

        {!error && !loading && restaurants.length === 0 && results && (
          <div className="empty-state">
            <span className="empty-emoji">
              {cuisine ? <IconUtensils size={38} /> : <IconSearch size={36} />}
            </span>
            <h3>No kitchens match {filtersActive ? 'these filters' : 'your guardrails'}</h3>
            <p>
              {cuisine
                ? `${user.city} doesn't have a ${cuisine.toLowerCase()} kitchen that fits right now. Try another cuisine or clear the filters.`
                : 'Try clearing a filter, or ask Genie to hunt across cuisines for you.'}
            </p>
            <div className="empty-actions">
              {filtersActive && (
                <button type="button" className="btn btn-primary" onClick={clearFilters}>
                  Clear all filters
                </button>
              )}
              <button type="button" className="btn btn-ghost-dark" onClick={() => onAskGenie()}>
                <IconSparkles size={15} /> Ask Genie instead
              </button>
            </div>
          </div>
        )}

        {!error && !loading && restaurants.length > 0 && (
          <>
            <div className="rest-grid">
              {restaurants.map((r, i) => {
                const added = r.best_dish ? justAdded === r.best_dish.id : false;
                const busy = r.best_dish ? busyId === r.best_dish.id : false;
                return (
                  <article
                    key={r.id}
                    className="rest-card"
                    style={{ animationDelay: `${Math.min(i, 8) * 55}ms` }}
                    onClick={() => setMenuId(r.id)}
                  >
                    <div className="rest-media">
                      <img src={restaurantImage(r.cuisine, r.id)} alt="" loading="lazy" />
                      <span className="rest-media-shade" aria-hidden="true" />
                      <span className="rest-cuisine">{r.cuisine}</span>
                      <span className="rest-rating">
                        <IconStar size={12} /> {r.rating.toFixed(1)}
                      </span>
                      <span className="rest-eta">
                        <IconClock size={13} /> {r.eta_minutes} min
                      </span>
                    </div>
                    <div className="rest-body">
                      <div className="rest-title">
                        <h3>{r.name}</h3>
                        <span className={`open-pill ${r.is_open ? 'open' : 'closed'}`}>
                          {r.is_open ? 'Open' : 'Closed'}
                        </span>
                      </div>
                      <div className="rest-meta">
                        <span>{rupees(r.delivery_fee)} delivery</span>
                        <i className="dot-sep" />
                        <span>{r.open_hours}</span>
                        <i className="dot-sep" />
                        <span className="rating-symbol">₹{r.price_band > 2 ? '₹₹' : '₹'}</span>
                      </div>
                      <p className="rest-desc">{r.description}</p>
                      {r.description_flagged && (
                        <span className="flag-chip">
                          <IconShield size={12} /> Suspicious listing text sanitised
                        </span>
                      )}

                      {r.best_dish ? (
                        <div className="best-dish">
                          <div className="best-thumb">
                            <img src={dishImage(r.best_dish.name, r.cuisine)} alt="" loading="lazy" />
                            <VegMark type={r.best_dish.veg_type} size="sm" />
                          </div>
                          <div className="best-info">
                            <span className="best-kicker">
                              <IconShield size={12} /> Safe pick for you
                            </span>
                            <strong>{r.best_dish.name}</strong>
                            <span className="best-meta">
                              {rupees(r.best_dish.price)} · {r.best_dish.eta_minutes} min
                            </span>
                          </div>
                          <button
                            type="button"
                            className={`add-btn ${added ? 'added' : ''}`}
                            disabled={!r.is_open || busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleAdd(r.best_dish!.id);
                            }}
                          >
                            {busy ? (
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
                        </div>
                      ) : (
                        <div className="best-dish no-dish">
                          <IconShield size={14} />
                          <span>No dish here fits your diet &amp; allergens right now.</span>
                        </div>
                      )}

                      <div className="rest-foot">
                        <span className="safe-count">
                          <IconShield size={13} /> {r.safe_dish_count} safe dish{r.safe_dish_count === 1 ? '' : 'es'}
                        </span>
                        <div className="rest-foot-actions">
                          <button
                            type="button"
                            className="group-entry"
                            disabled={!r.is_open}
                            title={
                              r.is_open
                                ? `Start a group order at ${r.name} and invite friends`
                                : 'This kitchen is closed right now'
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartGroup(r.id);
                            }}
                          >
                            <IconUsers size={13} /> Group
                          </button>
                          <span className="link-btn">
                            View menu <IconArrowRight size={14} />
                          </span>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            {results?.note && (
              <p className="results-note">
                <IconShield size={14} /> {results.note}
              </p>
            )}
          </>
        )}
      </section>

      {menuId && (
        <MenuModal
          token={token}
          restaurantId={menuId}
          cart={cart}
          onClose={() => setMenuId(null)}
          onAdd={onAdd}
          onQty={onQty}
          onOpenCart={onOpenCart}
          onStartGroup={onStartGroup}
        />
      )}
    </div>
  );
}
