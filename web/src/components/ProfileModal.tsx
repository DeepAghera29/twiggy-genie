import { useState } from 'react';
import type { Meta, User } from '../types';
import { ApiError, apiJson } from '../lib/api';
import { ALLERGEN_LABELS, DIET_LABELS } from '../lib/visuals';
import { AllergenIcon, DietIcon } from './foodIcons';
import { IconCheck, IconMapPin } from './icons';
import { CloseButton, Overlay } from './ui';

const FALLBACK_ALLERGENS = ['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'];
const FALLBACK_CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const DIET_KEYS = ['veg', 'jain', 'eggetarian', 'nonveg'];

export default function ProfileModal({
  user,
  meta,
  token,
  onClose,
  onSaved,
}: {
  user: User;
  meta: Meta | null;
  token: string;
  onClose: () => void;
  onSaved: (u: User) => void;
}) {
  const [form, setForm] = useState({
    name: user.name,
    city: user.city,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.budget,
    address_line: user.address_line,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const allergens = meta?.allergens ?? FALLBACK_ALLERGENS;
  const cities = meta?.cities?.map((c) => c.name) ?? FALLBACK_CITIES;
  const cityChanged = form.city !== user.city;

  const changeCity = (city: string) => {
    const hub = meta?.cities?.find((c) => c.name === city);
    setForm((f) => ({
      ...f,
      city,
      address_line: hub?.address ?? f.address_line,
    }));
  };

  const toggleAllergen = (a: string) => {
    setForm((f) => ({
      ...f,
      allergens: f.allergens.includes(a) ? f.allergens.filter((x) => x !== a) : [...f.allergens, a],
    }));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiJson<{ user: User }>('/api/me', token, {
        method: 'PATCH',
        body: JSON.stringify({ ...form, budget: Math.max(50, Math.round(Number(form.budget) || 500)) }),
      });
      onSaved(res.user);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Could not save profile');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Overlay onClose={onClose} className="overlay-modal" label="Edit your food profile">
      <form className="modal profile-modal" onSubmit={save}>
        <header className="pm-head">
          <div className="pm-head-id">
            <span className="avatar lg">{user.name.slice(0, 1).toUpperCase()}</span>
            <div>
              <span className="kicker">Guardrails &amp; preferences</span>
              <h2>Your food profile</h2>
              <p>Genie treats these as hard rules — the checkout and MCP tools enforce them too.</p>
            </div>
          </div>
          <CloseButton onClick={onClose} label="Close profile" />
        </header>

        <div className="pm-body">
          <div className="grid-2">
            <label className="field">
              <span>Name</span>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                autoComplete="name"
              />
            </label>
            <label className="field">
              <span>City</span>
              <select value={form.city} onChange={(e) => changeCity(e.target.value)}>
                {cities.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="field">
            <span>
              Diet <small>never broken — not even if you ask nicely</small>
            </span>
            <div className="diet-grid" role="radiogroup" aria-label="Diet">
              {DIET_KEYS.map((key) => {
                const d = DIET_LABELS[key] ?? { label: key, hint: '' };
                const on = form.diet === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={`diet-card ${on ? 'on' : ''}`}
                    onClick={() => setForm({ ...form, diet: key })}
                  >
                    <span className="diet-emoji" aria-hidden="true">
                      <DietIcon diet={key} size={19} />
                    </span>
                    <span className="diet-text">
                      <strong>{d.label}</strong>
                      <small>{d.hint}</small>
                    </span>
                    {on && (
                      <span className="diet-check">
                        <IconCheck size={11} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field">
            <span>
              Allergens to avoid <small>never added to your cart</small>
            </span>
            <div className="chips">
              {allergens.map((a) => {
                const on = form.allergens.includes(a);
                return (
                  <button
                    type="button"
                    key={a}
                    aria-pressed={on}
                    className={`chip toggle ${on ? 'on danger' : ''}`}
                    onClick={() => toggleAllergen(a)}
                  >
                    <AllergenIcon allergen={a} size={13} />{' '}
                    {ALLERGEN_LABELS[a]?.label ?? a.replace('_', ' ')}
                    {on && <span className="chip-x">×</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid-2">
            <label className="field">
              <span>Default budget</span>
              <div className="input-wrap">
                <span className="input-glyph">₹</span>
                <input
                  type="number"
                  min={50}
                  value={form.budget}
                  onChange={(e) => setForm({ ...form, budget: Number(e.target.value) })}
                />
              </div>
            </label>
            <label className="field">
              <span>Delivery address</span>
              <input
                value={form.address_line}
                onChange={(e) => setForm({ ...form, address_line: e.target.value })}
                required
                placeholder="Flat, street, area"
              />
            </label>
          </div>

          {cityChanged && (
            <div className="city-note">
              <IconMapPin size={15} aria-hidden="true" />
              <span>
                Switching to {form.city} resets your delivery address to the {form.city} city centre — edit it
                if you like, then save.
              </span>
            </div>
          )}

          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
        </div>

        <footer className="pm-foot">
          <button type="button" className="btn btn-ghost-dark" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save profile'}
          </button>
        </footer>
      </form>
    </Overlay>
  );
}
