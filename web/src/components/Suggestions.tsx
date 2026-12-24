import { useEffect, useState } from 'react';
import type { MealSlot, SuggestionsResult, User, WeatherCondition, WeatherHint } from '../types';
import { apiJson, rupees } from '../lib/api';
import { dishImage } from '../lib/visuals';
import {
  HintIcon,
  MealIcon,
  WeatherIcon,
} from './foodIcons';
import {
  IconAlert,
  IconArrowRight,
  IconBroadcast,
  IconBulb,
  IconCheck,
  IconClock,
  IconPlus,
  IconRefresh,
  IconShield,
  IconSparkles,
  IconStar,
  IconUtensils,
} from './icons';
import { VegMark } from './ui';

const MEAL_OPTIONS: Array<{ value: MealSlot | ''; label: string }> = [
  { value: '', label: 'Now' },
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'snack', label: 'Snacks' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'late_night', label: 'Late night' },
];

const HINT_OPTIONS: Array<{ value: WeatherHint | ''; label: string }> = [
  { value: '', label: 'Live weather' },
  { value: 'rain', label: 'Rainy' },
  { value: 'hot', label: 'Hot' },
  { value: 'cold', label: 'Chilly' },
  { value: 'clear', label: 'Clear' },
  { value: 'cloudy', label: 'Cloudy' },
];

const EFFECTIVE_META: Record<WeatherCondition, { label: string }> = {
  clear: { label: 'Clear skies' },
  cloudy: { label: 'Cloudy' },
  rain: { label: 'Rainy' },
  drizzle: { label: 'Drizzly' },
  thunderstorm: { label: 'Stormy' },
  fog: { label: 'Foggy' },
  snow: { label: 'Snowy' },
  hot: { label: 'Hot' },
  cold: { label: 'Chilly' },
};

export default function Suggestions({
  token,
  user,
  profileKey,
  onOpenMenu,
  onAskGenie,
  onAdd,
}: {
  token: string;
  user: User;
  profileKey: string;
  onOpenMenu: (restaurantId: string) => void;
  onAskGenie: (prefill?: string) => void;
  onAdd: (dishId: string, quantity?: number) => Promise<boolean>;
}) {
  const [occasion, setOccasion] = useState<MealSlot | ''>('');
  const [hint, setHint] = useState<WeatherHint | ''>('');
  const [data, setData] = useState<SuggestionsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (occasion) params.set('occasion', occasion);
    if (hint) params.set('weather_hint', hint);
    const qs = params.toString();
    apiJson<SuggestionsResult>(`/api/suggestions${qs ? `?${qs}` : ''}`, token)
      .then((res) => {
        if (alive) setData(res);
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'Could not load suggestions.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token, occasion, hint, profileKey, reloadKey]);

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

  const effective = data ? EFFECTIVE_META[data.weather.effective_condition] : null;
  const filtered = Boolean(occasion || hint);

  return (
    <section className="suggest" aria-label="Time of day and weather suggestions">
      <div className="suggest-head">
        <div>
          <span className="kicker">
            <IconSparkles size={13} /> Right now in {user.city}
          </span>
          <h2>
            {data ? (
              <>
                {data.time.greeting}, {user.name.split(' ')[0]} — {data.meal.label.toLowerCase()}?
              </>
            ) : (
              'What sounds good right now?'
            )}
          </h2>
        </div>
        <button
          type="button"
          className="icon-round subtle suggest-refresh"
          onClick={() => setReloadKey((k) => k + 1)}
          aria-label="Refresh suggestions"
          title="Refresh suggestions"
          disabled={loading}
        >
          <IconRefresh size={17} />
        </button>
      </div>

      <div className="suggest-panel">
        <div className="suggest-atmos" aria-live="polite">
          <div className="atmos-orb" aria-hidden="true">
            <span className="atmos-blob b1" />
            <span className="atmos-blob b2" />
            <span className="atmos-weather">
              {data ? (
                <WeatherIcon condition={data.weather.effective_condition} size={46} />
              ) : (
                <IconBroadcast size={40} />
              )}
            </span>
          </div>
          <div className="atmos-copy">
            {data ? (
              <>
                <div className="atmos-top">
                  <span className="atmos-weather-label">
                    {effective?.label} · {Math.round(data.weather.temp_c)}°C
                  </span>
                  <span className={`atmos-source ${data.weather.source}`}>
                    {data.weather.source === 'live' ? 'Live feed' : 'Seasonal estimate'}
                  </span>
                </div>
                <div className="atmos-slot">
                  <MealIcon slot={data.meal.slot} size={19} /> {data.meal.label}
                  <small>
                    {String(data.time.hour).padStart(2, '0')}:{String(data.time.minute).padStart(2, '0')} IST
                    {data.meal.overridden ? ' · previewing another slot' : ''}
                  </small>
                </div>
                <p>{data.weather.effective_advice}</p>
              </>
            ) : (
              <div className="atmos-copy-loading">
                <div className="skeleton sk-line w60" />
                <div className="skeleton sk-line w40" />
                <div className="skeleton sk-line w90" />
              </div>
            )}
          </div>
        </div>

        <div className="suggest-controls">
          <div className="suggest-control-row">
            <span className="control-label">Meal time</span>
            <div className="suggest-chips" role="group" aria-label="Meal time">
              {MEAL_OPTIONS.map((o) => (
                <button
                  key={o.value || 'auto'}
                  type="button"
                  className={`chip toggle ${occasion === o.value ? 'on' : ''}`}
                  aria-pressed={occasion === o.value}
                  onClick={() => setOccasion(o.value)}
                >
                  <span className="chip-ico" aria-hidden="true">
                    <MealIcon slot={o.value} size={13} />
                  </span>{' '}
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div className="suggest-control-row">
            <span className="control-label">Weather</span>
            <div className="suggest-chips" role="group" aria-label="Weather hint">
              {HINT_OPTIONS.map((o) => (
                <button
                  key={o.value || 'auto'}
                  type="button"
                  className={`chip toggle ${hint === o.value ? 'on' : ''}`}
                  aria-pressed={hint === o.value}
                  onClick={() => setHint(o.value)}
                >
                  <span className="chip-ico" aria-hidden="true">
                    <HintIcon hint={o.value} size={13} />
                  </span>{' '}
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div className="suggest-safe-note">
            <IconShield size={14} />
            <span>{data?.safe_note ?? 'Every pick is checked against your diet and allergens.'}</span>
            {filtered && (
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setOccasion('');
                  setHint('');
                }}
              >
                Reset to now
              </button>
            )}
          </div>
        </div>
      </div>

      {error && !data && (
        <div className="inline-error">
          <span className="inline-error-msg">
            <IconAlert size={15} /> {error}
          </span>
          <button type="button" className="btn btn-ghost-dark btn-sm" onClick={() => setReloadKey((k) => k + 1)}>
            Try again
          </button>
        </div>
      )}

      {!data && !error && (
        <div className="sug-grid" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="sug-card sug-skeleton">
              <div className="skeleton sk-media" />
              <div className="sug-skeleton-body">
                <div className="skeleton sk-line w40" />
                <div className="skeleton sk-line w70" />
                <div className="skeleton sk-line w50" />
                <div className="skeleton sk-pill" />
              </div>
            </div>
          ))}
        </div>
      )}

      {data && (
        <>
          <div className="sug-headline-row">
            <p className="sug-headline">
              {data.headline}
              {loading && (
                <span className="sug-updating">
                  <span className="spinner" aria-hidden="true" /> updating
                </span>
              )}
            </p>
            <div className="sug-headline-actions">
              <button
                type="button"
                className="link-btn"
                onClick={() =>
                  onAskGenie(
                    `What should I eat for ${data.meal.slot.replace('_', ' ')}? It's ${hint || data.weather.effective_condition} outside.`,
                  )
                }
              >
                Ask Genie instead <IconArrowRight size={13} />
              </button>
            </div>
          </div>

          {data.suggestions.length > 0 ? (
            <div className={`sug-grid ${loading ? 'is-updating' : ''}`}>
              {data.suggestions.map((s, i) => {
                const added = justAdded === s.dish_id;
                const busy = busyId === s.dish_id;
                return (
                  <article key={s.dish_id} className="sug-card" style={{ animationDelay: `${i * 70}ms` }}>
                    <button
                      type="button"
                      className="sug-card-main"
                      onClick={() => onOpenMenu(s.restaurant.id)}
                      aria-label={`Open ${s.restaurant.name} menu for ${s.dish_name}`}
                    >
                      <div className="sug-media">
                        <img src={dishImage(s.dish_name, s.restaurant.cuisine)} alt="" loading="lazy" />
                        <span className="sug-media-shade" aria-hidden="true" />
                        <span className="sug-safe">
                          <IconShield size={12} /> Safe for you
                        </span>
                        <span className="sug-price">{rupees(s.price)}</span>
                      </div>
                      <div className="sug-body">
                        <span className="sug-why">{s.why}</span>
                        <div className="sug-title">
                          <VegMark type={s.veg_type} size="sm" />
                          <h3>{s.dish_name}</h3>
                        </div>
                        <div className="sug-rest">
                          <strong>{s.restaurant.name}</strong>
                          <span>
                            {s.restaurant.cuisine} · <IconStar size={11} /> {s.restaurant.rating.toFixed(1)}
                          </span>
                        </div>
                        <div className="sug-meta">
                          <span>
                            <IconClock size={12} /> {s.eta_minutes} min
                          </span>
                          <span>{rupees(s.restaurant.delivery_fee)} delivery</span>
                        </div>
                        <div className="sug-tags">
                          {s.tags.slice(0, 3).map((t) => (
                            <span key={t} className="mini-tag soft">
                              {t}
                            </span>
                          ))}
                        </div>
                      </div>
                    </button>
                    <div className="sug-actions">
                      <button
                        type="button"
                        className="btn btn-ghost-dark btn-sm"
                        onClick={() =>
                          onAskGenie(`Order ${s.dish_name} from ${s.restaurant.name}`)
                        }
                      >
                        <IconSparkles size={14} /> Ask Genie
                      </button>
                      <button
                        type="button"
                        className={`btn btn-primary btn-sm ${added ? 'added' : ''}`}
                        disabled={busy}
                        onClick={() => void handleAdd(s.dish_id)}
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
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="sug-empty">
              <span className="sug-empty-emoji" aria-hidden="true">
                <IconUtensils size={32} />
              </span>
              <div>
                <strong>No open kitchen matches those filters right now.</strong>
                <p>{data.tips[0] ?? 'Try another meal slot or ask Genie to hunt across cuisines.'}</p>
                <div className="sug-empty-actions">
                  {filtered && (
                    <button
                      type="button"
                      className="btn btn-ghost-dark btn-sm"
                      onClick={() => {
                        setOccasion('');
                        setHint('');
                      }}
                    >
                      Reset to now
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onAskGenie('What should I eat right now?')}
                  >
                    <IconSparkles size={14} /> Ask Genie
                  </button>
                </div>
              </div>
            </div>
          )}

          {data.tips.length > 0 && (
            <p className="sug-tip">
              <IconBulb size={15} aria-hidden="true" /> {data.tips[data.tips.length - 1]}
            </p>
          )}
        </>
      )}
    </section>
  );
}
