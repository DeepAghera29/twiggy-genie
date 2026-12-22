import { useState } from 'react';
import type { Meta } from '../types';
import { ALLERGEN_LABELS, DIET_LABELS } from '../lib/visuals';
import FoodScene from './FoodScene';
import {
  IconArrowRight,
  IconBolt,
  IconClock,
  IconLock,
  IconMail,
  IconShield,
  IconSparkles,
  IconUser,
  Logo,
} from './icons';

const FALLBACK_ALLERGENS = ['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'];
const FALLBACK_CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];

export default function Landing({
  meta,
  onAuthed,
}: {
  meta: Meta | null;
  onAuthed: (token: string) => void;
}) {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'form' | 'demo' | null>(null);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    city: 'Bengaluru',
    diet: 'veg',
    allergens: [] as string[],
    budget: 500,
    address_line: '',
  });

  const allergens = meta?.allergens ?? FALLBACK_ALLERGENS;
  const cities = meta?.cities?.map((c) => c.name) ?? FALLBACK_CITIES;

  const switchMode = (next: 'login' | 'signup') => {
    setMode(next);
    setError(null);
  };

  const scrollToCard = () => {
    document.getElementById('auth-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('form');
    setError(null);
    try {
      const url = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body =
        mode === 'login'
          ? { email: form.email, password: form.password }
          : {
              name: form.name,
              email: form.email,
              password: form.password,
              city: form.city,
              diet: form.diet,
              allergens: form.allergens,
              budget: Number(form.budget) || 500,
              ...(form.address_line ? { address_line: form.address_line } : {}),
            };
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? 'Something went wrong');
      onAuthed(json.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  };

  const startDemo = async () => {
    setBusy('demo');
    setError(null);
    try {
      const res = await fetch('/api/eval/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          diet: mode === 'signup' ? form.diet : 'veg',
          allergens: mode === 'signup' ? form.allergens : [],
          city: mode === 'signup' ? form.city : 'Bengaluru',
          budget: mode === 'signup' ? Number(form.budget) || 500 : 500,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? 'Could not start the demo');
      onAuthed(json.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the demo');
    } finally {
      setBusy(null);
    }
  };

  const toggleAllergen = (a: string) => {
    setForm((f) => ({
      ...f,
      allergens: f.allergens.includes(a) ? f.allergens.filter((x) => x !== a) : [...f.allergens, a],
    }));
  };

  const demoProfile =
    mode === 'signup'
      ? `${form.city} · ${DIET_LABELS[form.diet]?.label ?? form.diet}${
          form.allergens.length
            ? ` · ${form.allergens.map((a) => ALLERGEN_LABELS[a]?.label ?? a).join(', ')}-free`
            : ''
        }`
      : 'Fresh demo profile · Bengaluru · veg';

  return (
    <div className="landing">
      <div className="landing-bg" aria-hidden="true">
        <span className="blob b1" />
        <span className="blob b2" />
        <span className="blob b3" />
      </div>

      <header className="landing-nav">
        <Logo />
        <div className="landing-nav-right">
          <span className="nav-note">
            <i className="live-dot" /> MCP server live
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              switchMode('login');
              scrollToCard();
            }}
          >
            Log in
          </button>
          <button
            type="button"
            className="btn btn-dark btn-sm"
            onClick={() => {
              switchMode('signup');
              scrollToCard();
            }}
          >
            Get started
          </button>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-copy">
          <span className="eyebrow">
            <IconSparkles size={15} /> AI-native food ordering · MCP inside
          </span>
          <h1>
            Bhookh lagi?
            <br />
            <span className="grad-text">Ask the Genie.</span>
          </h1>
          <p className="lede">
            Twiggy Genie turns <em>“something spicy under ₹300, no peanuts, in 30 minutes”</em> into
            a safe, confirmed order — right here in chat, or from any AI assistant over MCP.
          </p>

          <div className="landing-pills">
            <span className="pill">
              <IconShield size={15} /> Allergen-proof
            </span>
            <span className="pill">
              <IconSparkles size={15} /> 11 MCP tools
            </span>
            <span className="pill">
              <IconClock size={15} /> Live tracking
            </span>
            <span className="pill">
              <IconBolt size={15} /> Hinglish-ready
            </span>
          </div>

          <div className="landing-stats">
            <div>
              <strong>120+</strong>
              <span>restaurants</span>
            </div>
            <div>
              <strong>3,000+</strong>
              <span>dishes</span>
            </div>
            <div>
              <strong>6</strong>
              <span>cities</span>
            </div>
            <div>
              <strong>0</strong>
              <span>allergen slips in evals</span>
            </div>
          </div>

          <FoodScene variant="landing" />
        </section>

        <section className="landing-auth" id="auth-card">
          <div className="auth-decor" aria-hidden="true">
            <span className="auth-blob ab1">
              <img src="/img/hero-thali-2.jpg" alt="" />
            </span>
            <span className="auth-blob ab2">
              <img src="/img/hero-panipuri.jpg" alt="" />
            </span>
            <span className="auth-blob ab3">
              <img src="/img/dessert-2.jpg" alt="" />
            </span>
          </div>

          <form className="auth-card" onSubmit={submit}>
            <div className="auth-head">
              <span className="auth-kicker">{mode === 'signup' ? 'New here?' : 'Good to see you again'}</span>
              <h2>{mode === 'signup' ? 'Create your Twiggy account' : 'Welcome back'}</h2>
              <p>Your diet and allergies become guardrails that Genie can never break.</p>
            </div>

            <div className="seg auth-seg" role="tablist" aria-label="Account mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={mode === 'signup' ? 'active' : ''}
                onClick={() => switchMode('signup')}
              >
                Create account
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={mode === 'login' ? 'active' : ''}
                onClick={() => switchMode('login')}
              >
                Log in
              </button>
            </div>

            {mode === 'signup' && (
              <label className="field">
                <span>Name</span>
                <div className="input-wrap">
                  <IconUser size={17} />
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    required
                    placeholder="Asha Rao"
                    autoComplete="name"
                  />
                </div>
              </label>
            )}

            <label className="field">
              <span>Email</span>
              <div className="input-wrap">
                <IconMail size={17} />
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                  placeholder="you@example.com"
                  autoComplete="email"
                />
              </div>
            </label>

            <label className="field">
              <span>Password</span>
              <div className="input-wrap">
                <IconLock size={17} />
                <input
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  required
                  minLength={8}
                  placeholder="At least 8 characters"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                />
              </div>
            </label>

            {mode === 'signup' && (
              <>
                <div className="grid-2">
                  <label className="field">
                    <span>City</span>
                    <select value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })}>
                      {cities.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Diet</span>
                    <select value={form.diet} onChange={(e) => setForm({ ...form, diet: e.target.value })}>
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-veg</option>
                    </select>
                  </label>
                </div>

                <div className="field">
                  <span>
                    Allergens to avoid <small>guardrails are enforced in code</small>
                  </span>
                  <div className="chips">
                    {allergens.map((a) => {
                      const on = form.allergens.includes(a);
                      return (
                        <button
                          type="button"
                          key={a}
                          aria-pressed={on}
                          className={`chip toggle ${on ? 'on' : ''}`}
                          onClick={() => toggleAllergen(a)}
                        >
                          <span aria-hidden="true">{ALLERGEN_LABELS[a]?.emoji ?? '⚠️'}</span>{' '}
                          {ALLERGEN_LABELS[a]?.label ?? a.replace('_', ' ')}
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
                    <span>
                      Delivery address <small>optional</small>
                    </span>
                    <input
                      value={form.address_line}
                      onChange={(e) => setForm({ ...form, address_line: e.target.value })}
                      placeholder="Defaults to city centre"
                    />
                  </label>
                </div>
              </>
            )}

            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}

            <button className="btn btn-primary btn-lg auth-submit" type="submit" disabled={busy !== null}>
              {busy === 'form' ? (
                'Please wait…'
              ) : mode === 'login' ? (
                <>
                  Log in <IconArrowRight size={17} />
                </>
              ) : (
                <>
                  Start ordering <IconArrowRight size={17} />
                </>
              )}
            </button>

            <div className="auth-divider">
              <span>or</span>
            </div>

            <button
              type="button"
              className="btn btn-demo btn-lg"
              onClick={startDemo}
              disabled={busy !== null}
            >
              <span className="demo-spark" aria-hidden="true">
                🧞
              </span>
              <span className="demo-text">
                <strong>{busy === 'demo' ? 'Summoning the Genie…' : 'Try instant demo — no signup'}</strong>
                <small>{demoProfile}</small>
              </span>
              <IconArrowRight size={17} />
            </button>

            <p className="auth-legal">
              The demo calls <code>POST /api/eval/token</code> to mint a fresh throwaway account. No
              payments, no spam.
            </p>
          </form>
        </section>
      </main>

      <footer className="landing-foot">
        <span>Twiggy Genie · eat well, order safe</span>
        <span>11 MCP tools · Streamable HTTP · guardrails enforced in code</span>
      </footer>
    </div>
  );
}
