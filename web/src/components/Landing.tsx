import { useState } from 'react';
import type { Meta } from '../types';
import { ALLERGEN_LABELS, DIET_LABELS } from '../lib/visuals';
import FoodScene from './FoodScene';
import { AllergenIcon } from './foodIcons';
import {
  IconAlert,
  IconArrowRight,
  IconBag,
  IconBike,
  IconBolt,
  IconCheck,
  IconClock,
  IconCompass,
  IconLink,
  IconLock,
  IconMail,
  IconMoon,
  IconRain,
  IconReceipt,
  IconShield,
  IconSparkles,
  IconStar,
  IconThermo,
  IconUser,
  IconUsers,
  IconUtensils,
  Logo,
} from './icons';
import { VegMark } from './ui';

const FALLBACK_ALLERGENS = ['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'];
const FALLBACK_CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];

const DISHES = [
  {
    name: 'Hyderabadi Dum Biryani',
    place: 'Biryani Junction',
    img: '/img/biryani-1.jpg',
    price: 329,
    eta: 28,
    rating: '4.6',
    veg: false,
    tag: 'Dum-cooked',
  },
  {
    name: 'Masala Dosa',
    place: 'Madras Tiffin Room',
    img: '/img/south-2.jpg',
    price: 149,
    eta: 18,
    rating: '4.5',
    veg: true,
    tag: 'Crisp & golden',
  },
  {
    name: 'Paneer Tikka',
    place: 'Punjab Grill House',
    img: '/img/paneer-2.jpg',
    price: 269,
    eta: 22,
    rating: '4.6',
    veg: true,
    tag: 'Charred to order',
  },
  {
    name: 'Hakka Noodles',
    place: 'Wok & Roll',
    img: '/img/chinese-1.jpg',
    price: 199,
    eta: 20,
    rating: '4.3',
    veg: true,
    tag: 'Wok-tossed',
  },
  {
    name: 'Rasmalai',
    place: 'Mithai Mahal',
    img: '/img/dessert-2.jpg',
    price: 129,
    eta: 15,
    rating: '4.5',
    veg: true,
    tag: 'Sweet ending',
  },
  {
    name: 'Kerala Meen Curry',
    place: 'Coastal Catch',
    img: '/img/seafood-1.jpg',
    price: 349,
    eta: 30,
    rating: '4.4',
    veg: false,
    tag: 'Coastal classic',
  },
];

const STEPS = [
  {
    icon: IconSparkles,
    title: 'Tell Genie what you crave',
    text: 'Type or tap a suggestion — “something spicy under ₹300” or “Jain lunch, gluten free”. Hinglish works too.',
  },
  {
    icon: IconCompass,
    title: 'It plans on live menu data',
    text: 'Genie calls real MCP tools for search, menus and cart updates, and treats every listing description as untrusted text.',
  },
  {
    icon: IconShield,
    title: 'Guardrails check every dish',
    text: 'Diet, allergens, budget and kitchen hours are enforced in code. Above ₹2,000, Genie pauses for a second yes.',
  },
  {
    icon: IconBike,
    title: 'Approve once, track to the door',
    text: 'Preview shows line items, fees and ETA. Say yes to place the order, then follow each status change live.',
  },
];

const TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'update_cart_item',
  'clear_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
  'get_profile',
  'get_suggestions',
  'create_group_order',
  'get_group_order',
];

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
        <nav className="landing-links" aria-label="On this page">
          <a href="#dishes">Dishes</a>
          <a href="#guardrails">Guardrails</a>
          <a href="#how">How it works</a>
          <a href="#mcp">MCP &amp; API</a>
        </nav>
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

      <section className="landing-main">
        <div className="landing-copy">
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

          <div className="landing-actions">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => {
                switchMode('signup');
                scrollToCard();
              }}
            >
              Start ordering <IconArrowRight size={17} />
            </button>
            <a className="btn btn-ghost-dark btn-lg" href="#dishes">
              <IconUtensils size={16} /> See what&apos;s cooking
            </a>
          </div>

          <div className="landing-pills">
            <span className="pill">
              <IconShield size={15} /> Allergen-proof
            </span>
            <span className="pill">
              <IconSparkles size={15} /> 14 MCP tools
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
        </div>

        <div className="landing-auth" id="auth-card">
          <div className="auth-decor" aria-hidden="true">
            <span className="auth-blob ab1">
              <img src="/img/south-2.jpg" alt="" />
            </span>
            <span className="auth-blob ab2">
              <img src="/img/street-2.jpg" alt="" />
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
                          <AllergenIcon allergen={a} size={13} />{' '}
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
                <IconSparkles size={18} />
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
        </div>
      </section>

      <section className="ls-section ls-dishes" id="dishes">
        <div className="ls-container">
          <div className="ls-head">
            <span className="eyebrow">
              <IconUtensils size={15} /> The menu
            </span>
            <h2>
              Real plates, <span className="grad-text">not stock placeholders.</span>
            </h2>
            <p>
              Six cuisines, 120+ kitchens and 3,000+ dishes — and every dish is checked against your
              diet and allergens before Genie even suggests it.
            </p>
          </div>

          <div className="ls-dish-grid">
            {DISHES.map((d) => (
              <article key={d.name} className="ls-dish">
                <div className="ls-dish-photo">
                  <img src={d.img} alt={d.name} loading="lazy" />
                  <span className="ls-dish-tag">{d.tag}</span>
                </div>
                <div className="ls-dish-body">
                  <div className="ls-dish-top">
                    <VegMark type={d.veg ? 'veg' : 'nonveg'} size="sm" />
                    <span className="ls-dish-rating">
                      <IconStar size={13} /> {d.rating}
                    </span>
                  </div>
                  <h3>{d.name}</h3>
                  <p>
                    {d.place} · {d.eta} min
                  </p>
                  <div className="ls-dish-foot">
                    <strong>₹{d.price}</strong>
                    <span>
                      <IconCheck size={13} /> Profile-checked
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <div className="ls-cuisine-strip" aria-label="Cuisines on Twiggy">
            {['Biryani', 'South Indian', 'North Indian', 'Street Food', 'Chinese', 'Desserts', 'Healthy', 'Seafood'].map(
              (c) => (
                <span key={c}>{c}</span>
              ),
            )}
          </div>
        </div>
      </section>

      <section className="ls-section ls-guard" id="guardrails">
        <div className="ls-container ls-split">
          <div className="ls-copy">
            <span className="eyebrow">
              <IconShield size={15} /> Guardrails in code
            </span>
            <h2>
              An assistant that <span className="grad-text">can&apos;t</span> break your rules.
            </h2>
            <p>
              Most food bots just hope the model behaves. Twiggy enforces the rules in the backend —
              before a cart line or confirmation token is ever written.
            </p>

            <ul className="ls-checks">
              <li>
                <span className="ls-check-ico">
                  <IconShield size={17} />
                </span>
                <div>
                  <strong>Allergen firewall</strong>
                  <span>Nothing with a profile allergen can enter your cart — even if you ask nicely.</span>
                </div>
              </li>
              <li>
                <span className="ls-check-ico">
                  <IconCheck size={17} />
                </span>
                <div>
                  <strong>Diet lock</strong>
                  <span>Veg, Jain and eggetarian stay pure. Swaps are always suggested within your diet.</span>
                </div>
              </li>
              <li>
                <span className="ls-check-ico">
                  <IconAlert size={17} />
                </span>
                <div>
                  <strong>₹2,000 double-check</strong>
                  <span>Above ₹2,000, preview flags an extra confirmation that place_order enforces.</span>
                </div>
              </li>
              <li>
                <span className="ls-check-ico">
                  <IconLock size={17} />
                </span>
                <div>
                  <strong>One-time confirmation IDs</strong>
                  <span>Single-use, cart-bound and 10-minute expiring — a stale yes can never place an order.</span>
                </div>
              </li>
              <li>
                <span className="ls-check-ico">
                  <IconBolt size={17} />
                </span>
                <div>
                  <strong>Prompt-injection shield</strong>
                  <span>Suspicious instructions inside restaurant descriptions are stripped and flagged.</span>
                </div>
              </li>
            </ul>
          </div>

          <div className="ls-guard-card" aria-label="Example order review">
            <div className="ls-guard-head">
              <div>
                <span className="ls-guard-kicker">preview_order</span>
                <strong>Order review</strong>
              </div>
              <span className="ls-guard-badge">
                <IconLock size={12} /> Server-enforced
              </span>
            </div>

            <div className="ls-rule">
              <span className="ls-rule-ico ok">
                <IconShield size={16} />
              </span>
              <div>
                <strong>Allergen check</strong>
                <span>Peanut profile · 0 matching dishes added</span>
              </div>
              <em className="ok">Safe</em>
            </div>
            <div className="ls-rule">
              <span className="ls-rule-ico ok">
                <IconUtensils size={16} />
              </span>
              <div>
                <strong>Diet check</strong>
                <span>Vegetarian profile · every line is veg</span>
              </div>
              <em className="ok">Safe</em>
            </div>
            <div className="ls-rule">
              <span className="ls-rule-ico ok">
                <IconBag size={16} />
              </span>
              <div>
                <strong>Budget check</strong>
                <span>Items subtotal within your ₹500 limit</span>
              </div>
              <em className="ok">Within</em>
            </div>
            <div className="ls-rule">
              <span className="ls-rule-ico warn">
                <IconAlert size={16} />
              </span>
              <div>
                <strong>Above ₹2,000?</strong>
                <span>Extra confirmation required before placing</span>
              </div>
              <em className="warn">Double-check</em>
            </div>
            <div className="ls-rule">
              <span className="ls-rule-ico ok">
                <IconBolt size={16} />
              </span>
              <div>
                <strong>Listing text</strong>
                <span>Injected instructions in a description were stripped</span>
              </div>
              <em className="ok">Flagged</em>
            </div>

            <div className="ls-guard-foot">
              <IconReceipt size={15} />
              <span>
                Preview returns a fresh <code>cfm_…</code> id that <code>place_order</code> accepts once.
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="ls-section ls-how" id="how">
        <div className="ls-container">
          <div className="ls-head center">
            <span className="eyebrow">
              <IconSparkles size={15} /> How it works
            </span>
            <h2>
              From craving to doorstep, <span className="grad-text">four calm steps.</span>
            </h2>
            <p>
              Genie is a real streaming agent, not a scripted FAQ. It picks tools, checks guardrails and
              waits for your yes.
            </p>
          </div>

          <ol className="ls-steps">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <div className="ls-step-top">
                  <span className="ls-step-ico">
                    <s.icon size={20} />
                  </span>
                  <span className="ls-step-num">0{i + 1}</span>
                </div>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="ls-section ls-mcp" id="mcp">
        <div className="ls-container ls-split">
          <div className="ls-copy">
            <span className="eyebrow">
              <IconBolt size={15} /> Two ways to order
            </span>
            <h2>
              In this app — or <span className="grad-text">inside your own AI agent.</span>
            </h2>
            <p>
              Twiggy Genie isn&apos;t a wrapper around a black-box prompt. Every capability is a real MCP
              tool, so the in-app Genie and any MCP-speaking assistant share the same authenticated,
              guardrailed backend.
            </p>

            <ul className="ls-checks">
              <li>
                <span className="ls-check-ico">
                  <IconSparkles size={17} />
                </span>
                <div>
                  <strong>Streaming Genie chat</strong>
                  <span>Tool calls, previews, carts and order updates stream live over SSE.</span>
                </div>
              </li>
              <li>
                <span className="ls-check-ico">
                  <IconBolt size={17} />
                </span>
                <div>
                  <strong>Streamable HTTP MCP</strong>
                  <span>
                    Authenticated <code>POST /mcp</code> with bearer tokens minted by{' '}
                    <code>POST /api/eval/token</code>.
                  </span>
                </div>
              </li>
              <li>
                <span className="ls-check-ico">
                  <IconCompass size={17} />
                </span>
                <div>
                  <strong>Multi-turn and Hinglish</strong>
                  <span>“Make it two”, swaps, “my usual” and one clarifying question before it guesses.</span>
                </div>
              </li>
            </ul>
          </div>

          <div className="ls-terminal">
            <div className="ls-terminal-bar">
              <i />
              <i />
              <i />
              <span>twiggy-genie · MCP endpoint</span>
            </div>
            <pre>
              <code>
                <span className="tk-c"># Every tool authenticates with a Twiggy bearer token</span>
                {'\n'}
                <span className="tk-m">POST</span> /mcp{'\n'}
                <span className="tk-p">Authorization:</span> Bearer &lt;token&gt;{'\n'}
                <span className="tk-p">Content-Type:</span> application/json{'\n'}
                <span className="tk-p">Accept:</span> application/json, text/event-stream{'\n\n'}
                <span className="tk-c"># 14 tools on the same guardrailed backend</span>
                {'\n'}
                <span className="tk-g">search_restaurants</span> · get_menu · add_to_cart · view_cart{'\n'}
                update_cart_item · clear_cart · preview_order · place_order{'\n'}
                track_order · cancel_order · get_profile · get_suggestions{'\n'}
                create_group_order · get_group_order
              </code>
            </pre>
            <div className="ls-terminal-tools" aria-label="All MCP tools">
              {TOOLS.map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="ls-section ls-bonus" id="extras">
        <div className="ls-container">
          <div className="ls-head center">
            <span className="eyebrow">
              <IconSparkles size={15} /> Beyond search
            </span>
            <h2>
              Built for <span className="grad-text">real evenings.</span>
            </h2>
            <p>
              Craving a rainy-day dinner, a late-night snack or a shared office lunch? Twiggy has a
              thoughtful answer for each.
            </p>
          </div>

          <div className="ls-bonus-grid">
            <article className="ls-bonus-card">
              <div className="ls-bonus-top">
                <span className="ls-bonus-ico">
                  <IconRain size={24} />
                </span>
                <span className="ls-bonus-label">Suggestions</span>
              </div>
              <h3>Weather &amp; time-of-day picks</h3>
              <p>
                Ask for dinner on a rainy Bengaluru evening or a late-night bite, and Genie checks the
                clock and live Open-Meteo weather — with a deterministic fallback when offline.
              </p>
              <div className="ls-bonus-pills">
                <span>
                  <IconRain size={13} /> Rainy
                </span>
                <span>
                  <IconMoon size={13} /> Dinner
                </span>
                <span>
                  <IconThermo size={13} /> Hot day
                </span>
              </div>
            </article>

            <article className="ls-bonus-card">
              <div className="ls-bonus-top">
                <span className="ls-bonus-ico">
                  <IconUsers size={24} />
                </span>
                <span className="ls-bonus-label">Group orders</span>
              </div>
              <h3>Share one link, order together</h3>
              <p>
                Start a group order, share a link and let friends signed in or signed out add their own
                dishes. The host keeps control of preview, placement and cancellation.
              </p>
              <div className="ls-bonus-pills">
                <span>
                  <IconLink size={13} /> /?group=CODE
                </span>
                <span>
                  <IconShield size={13} /> Safety re-checked per guest
                </span>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="ls-section ls-cta">
        <div className="ls-container">
          <div className="ls-cta-inner">
            <div className="ls-cta-copy">
              <span className="eyebrow">
                <IconSparkles size={15} /> Ready when you are
              </span>
              <h2>
                Bhookh lagi? <span className="grad-text">Ask the Genie.</span>
              </h2>
              <p>Create an account in seconds, or jump straight into a throwaway demo profile.</p>
            </div>
            <div className="ls-cta-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => {
                  switchMode('signup');
                  scrollToCard();
                }}
              >
                Create free account <IconArrowRight size={17} />
              </button>
              <button
                type="button"
                className="btn btn-ghost-dark btn-lg"
                onClick={startDemo}
                disabled={busy !== null}
              >
                {busy === 'demo' ? 'Summoning the Genie…' : 'Try instant demo'}
              </button>
            </div>
          </div>
        </div>
      </section>

      <footer className="landing-foot">
        <span>Twiggy Genie · eat well, order safe</span>
        <span>14 MCP tools · Streamable HTTP · guardrails enforced in code</span>
      </footer>
    </div>
  );
}
