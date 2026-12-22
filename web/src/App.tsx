import { useCallback, useEffect, useRef, useState } from 'react';

interface User {
  id: string;
  email: string;
  name: string;
  city: string;
  diet: string;
  allergens: string[];
  budget: number;
  address_label: string;
  address_line: string;
  lat: number;
  lng: number;
}

interface CartItem {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
}

interface Cart {
  cartId: string | null;
  restaurant: { id: string; name: string; city: string; cuisine: string } | null;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  etaMinutes: number | null;
  budget: number;
  warnings: string[];
}

interface Preview {
  confirmation_id: string;
  expires_at: string;
  requires_extra_confirmation: boolean;
  cart: Cart;
  warnings: string[];
  message: string;
}

interface Order {
  id: string;
  status: string;
  restaurant: { id: string; name: string; city: string } | null;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  etaMinutes: number;
  address: string;
  placedAt: string;
  updatedAt: string;
  canCancel: boolean;
  timeline: Array<{ status: string; at: string; note: string | null }>;
}

interface ToolTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  ok?: boolean;
  summary?: string;
  duration?: number;
}

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  tools?: ToolTrace[];
  streaming?: boolean;
}

interface Meta {
  cities: Array<{ name: string; address: string }>;
  diets: string[];
  allergens: string[];
}

const EMPTY_CART: Cart = {
  cartId: null,
  restaurant: null,
  items: [],
  itemCount: 0,
  subtotal: 0,
  deliveryFee: 0,
  taxes: 0,
  total: 0,
  etaMinutes: null,
  budget: 0,
  warnings: [],
};

const STATUS_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

function rupees(n: number): string {
  return `₹${Number(n).toLocaleString('en-IN')}`;
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

async function readSse(res: Response, onEvent: (ev: Record<string, any>) => void): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const line = frame.split('\n').find((l) => l.startsWith('data: '));
      if (!line) continue;
      try {
        onEvent(JSON.parse(line.slice(6)));
      } catch {
        // ignore malformed frame
      }
    }
  }
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('twiggy_token'));
  const [meta, setMeta] = useState<Meta | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [speak, setSpeak] = useState(false);
  const speakRef = useRef(false);
  const lastStatusRef = useRef<string | null>(null);
  const orderWatchRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    speakRef.current = speak;
  }, [speak]);

  useEffect(() => {
    fetch('/api/meta')
      .then((r) => r.json())
      .then(setMeta)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const authHeaders = useCallback(
    (t = token) => ({
      'Content-Type': 'application/json',
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    }),
    [token],
  );

  const logout = useCallback(() => {
    localStorage.removeItem('twiggy_token');
    orderWatchRef.current?.abort();
    setToken(null);
    setUser(null);
    setMessages([]);
    setCart(EMPTY_CART);
    setPreview(null);
    setPending(null);
    setOrder(null);
    setSessionId(undefined);
  }, []);

  const appendSystem = useCallback((text: string) => {
    setMessages((prev) => [...prev, { id: uid(), role: 'system', text }]);
  }, []);

  const watchOrder = useCallback(
    async (orderId: string, t: string, initialStatus: string | null) => {
      orderWatchRef.current?.abort();
      const controller = new AbortController();
      orderWatchRef.current = controller;
      lastStatusRef.current = initialStatus;
      try {
        const res = await fetch(`/api/orders/${orderId}/stream`, {
          headers: { Authorization: `Bearer ${t}` },
          signal: controller.signal,
        });
        if (!res.ok) return;
        await readSse(res, (ev) => {
          if (ev.type === 'order') {
            const next = ev.order as Order;
            setOrder(next);
            if (lastStatusRef.current && lastStatusRef.current !== next.status) {
              appendSystem(`Order ${next.id} is now ${next.status.replace(/_/g, ' ')}.`);
            }
            lastStatusRef.current = next.status;
          }
        });
      } catch {
        // aborted or stream closed
      }
    },
    [appendSystem],
  );

  const loadData = useCallback(
    async (t: string) => {
      try {
        const [meRes, cartRes, ordersRes] = await Promise.all([
          fetch('/api/me', { headers: { Authorization: `Bearer ${t}` } }),
          fetch('/api/cart', { headers: { Authorization: `Bearer ${t}` } }),
          fetch('/api/orders', { headers: { Authorization: `Bearer ${t}` } }),
        ]);
        if (meRes.status === 401) {
          logout();
          return;
        }
        const me = await meRes.json();
        setUser(me.user);
        const cartJson = await cartRes.json();
        setCart(cartJson.cart ?? EMPTY_CART);
        const ordersJson = await ordersRes.json();
        const latest: Order | undefined = ordersJson.orders?.[0];
        if (latest) {
          setOrder(latest);
          if (!['DELIVERED', 'CANCELLED'].includes(latest.status)) {
            void watchOrder(latest.id, t, latest.status);
          }
        }
      } catch {
        setNotice('Could not reach the Twiggy server.');
      }
    },
    [logout, watchOrder],
  );

  useEffect(() => {
    if (token) void loadData(token);
  }, [token, loadData]);

  const onAuthed = (newToken: string) => {
    localStorage.setItem('twiggy_token', newToken);
    setToken(newToken);
  };

  const updateLastAssistant = (fn: (m: Message) => Message) => {
    setMessages((prev) => {
      const copy = [...prev];
      for (let i = copy.length - 1; i >= 0; i--) {
        if (copy[i].role === 'assistant') {
          copy[i] = fn(copy[i]);
          break;
        }
      }
      return copy;
    });
  };

  const send = useCallback(
    async (raw?: string) => {
      const text = (raw ?? input).trim();
      if (!text || busy || !token) return;
      setInput('');
      setNotice(null);
      setBusy(true);
      setMessages((prev) => [
        ...prev,
        { id: uid(), role: 'user', text },
        { id: uid(), role: 'assistant', text: '', tools: [], streaming: true },
      ]);
      let fullText = '';
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ message: text, session_id: sessionId }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ message: 'Request failed' }));
          throw new Error(err.message ?? 'Request failed');
        }
        await readSse(res, (ev) => {
          switch (ev.type) {
            case 'session':
              setSessionId(ev.session_id);
              break;
            case 'text':
              fullText += ev.delta;
              updateLastAssistant((m) => ({ ...m, text: m.text + ev.delta }));
              break;
            case 'tool_call':
              updateLastAssistant((m) => ({
                ...m,
                tools: [
                  ...(m.tools ?? []),
                  { id: ev.id, name: ev.name, args: ev.arguments ?? {} },
                ],
              }));
              break;
            case 'tool_result':
              updateLastAssistant((m) => ({
                ...m,
                tools: (m.tools ?? []).map((t) =>
                  t.id === ev.id
                    ? { ...t, ok: ev.ok, summary: ev.summary, duration: ev.duration_ms }
                    : t,
                ),
              }));
              break;
            case 'cart':
              setCart(ev.cart);
              break;
            case 'preview':
              setPreview(ev.preview);
              break;
            case 'order': {
              const next = ev.order as Order;
              setOrder(next);
              setPreview(null);
              lastStatusRef.current = next.status;
              if (!['DELIVERED', 'CANCELLED'].includes(next.status)) {
                void watchOrder(next.id, token, next.status);
              }
              break;
            }
            case 'pending':
              setPending(ev.kind ?? null);
              break;
            case 'done':
              updateLastAssistant((m) => ({ ...m, streaming: false }));
              setBusy(false);
              if (speakRef.current && fullText && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
                window.speechSynthesis.speak(new SpeechSynthesisUtterance(fullText));
              }
              break;
            case 'error':
              updateLastAssistant((m) => ({
                ...m,
                text: m.text || `Something went wrong: ${ev.message}`,
                streaming: false,
              }));
              setBusy(false);
              break;
          }
        });
      } catch (err) {
        updateLastAssistant((m) => ({
          ...m,
          text: m.text || `Something went wrong: ${err instanceof Error ? err.message : 'unknown error'}`,
          streaming: false,
        }));
      } finally {
        setBusy(false);
        updateLastAssistant((m) => ({ ...m, streaming: false }));
      }
    },
    [authHeaders, busy, input, sessionId, token, watchOrder],
  );

  const changeQty = async (dishId: string, quantity: number) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/cart/items/${dishId}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ quantity }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? 'Could not update cart');
      setCart(json.cart);
      setPreview(null);
      setPending(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not update cart');
    }
  };

  const clearCart = async () => {
    if (!token) return;
    const res = await fetch('/api/cart', { method: 'DELETE', headers: authHeaders() });
    const json = await res.json();
    setCart(json.cart);
    setPreview(null);
    setPending(null);
  };

  const cancelOrder = async (orderId: string) => {
    if (!token) return;
    const res = await fetch(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ reason: 'Cancelled from Genie web app' }),
    });
    const json = await res.json();
    if (res.ok) {
      setOrder(json.order);
      appendSystem(`Order ${orderId} was cancelled.`);
    } else {
      setNotice(json.message ?? 'Could not cancel order');
    }
  };

  const newChat = () => {
    setMessages([]);
    setSessionId(undefined);
    setPreview(null);
    setPending(null);
  };

  const startVoice = () => {
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      setNotice('Voice input is not supported in this browser.');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e: any) => {
      const transcript = e.results?.[0]?.[0]?.transcript ?? '';
      setInput(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
    setListening(true);
  };

  if (!token || !user) {
    return <AuthScreen meta={meta} onAuthed={onAuthed} />;
  }

  const suggestions = [
    'Something spicy under ₹300 that arrives in 30 minutes',
    'Chicken biryani for two',
    'Jain lunch, gluten free',
    'My usual',
    'Make it two',
  ];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">T</span>
          <div>
            <div className="brand-name">Twiggy Genie</div>
            <div className="brand-sub">Order food by chatting · MCP powered</div>
          </div>
        </div>
        <div className="topbar-actions">
          <button className="ghost" onClick={() => setShowProfile(true)}>
            <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
            {user.name} · {user.city}
          </button>
          <button className="ghost" onClick={newChat} title="Start a new chat">
            New chat
          </button>
          <button className="ghost" onClick={logout}>
            Log out
          </button>
        </div>
      </header>

      {notice && (
        <div className="notice" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}

      <main className="layout">
        <section className="chat-panel">
          <div className="messages">
            {messages.length === 0 && (
              <div className="welcome">
                <h1>What are you craving?</h1>
                <p>
                  Tell Genie your budget, diet and allergies in plain language. It searches Twiggy,
                  checks every dish against your profile in code, shows a cart preview and only
                  orders after you say yes.
                </p>
                <div className="chips">
                  {suggestions.map((s) => (
                    <button key={s} className="chip" onClick={() => void send(s)} disabled={busy}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m) => (
              <MessageBubble key={m.id} message={m} />
            ))}
            <div ref={bottomRef} />
          </div>

          <div className="composer">
            <button
              className={`icon-btn ${listening ? 'active' : ''}`}
              onClick={startVoice}
              title="Voice input"
              type="button"
            >
              🎙
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={busy ? 'Genie is thinking…' : 'e.g. spicy veg dinner under ₹300, no peanuts'}
              disabled={busy}
            />
            <button
              className={`icon-btn ${speak ? 'active' : ''}`}
              onClick={() => setSpeak((s) => !s)}
              title="Read replies aloud"
              type="button"
            >
              🔊
            </button>
            <button className="send" onClick={() => void send()} disabled={busy || !input.trim()}>
              {busy ? '…' : 'Send'}
            </button>
          </div>
        </section>

        <aside className="sidebar">
          <ProfileCard user={user} onEdit={() => setShowProfile(true)} />
          <CartPanel
            cart={cart}
            preview={preview}
            pending={pending}
            busy={busy}
            onQty={changeQty}
            onClear={clearCart}
            onConfirm={() => void send('yes')}
            onDecline={() => void send('no')}
          />
          {order && <OrderCard order={order} onCancel={cancelOrder} />}
        </aside>
      </main>

      {showProfile && (
        <ProfileModal
          user={user}
          meta={meta}
          token={token}
          onClose={() => setShowProfile(false)}
          onSaved={(u) => {
            setUser(u);
            setShowProfile(false);
            setNotice('Profile updated. Guardrails now use your new preferences.');
          }}
        />
      )}
    </div>
  );
}

function MessageBubble({ message }: { message: Message }) {
  if (message.role === 'system') {
    return <div className="system-line">{message.text}</div>;
  }
  if (message.role === 'user') {
    return (
      <div className="msg-row user">
        <div className="bubble user-bubble">{message.text}</div>
      </div>
    );
  }
  return (
    <div className="msg-row assistant">
      <div className="genie-avatar">G</div>
      <div className="assistant-col">
        {message.tools && message.tools.length > 0 && (
          <details className="trace" open={message.streaming}>
            <summary>
              {message.tools.length} MCP tool call{message.tools.length > 1 ? 's' : ''}
            </summary>
            <ul>
              {message.tools.map((t) => (
                <li key={t.id} className={t.ok === false ? 'tool-fail' : t.ok ? 'tool-ok' : 'tool-pending'}>
                  <code>{t.name}</code>
                  <span className="tool-args">
                    {Object.keys(t.args).length > 0 ? JSON.stringify(t.args) : '{}'}
                  </span>
                  <span className="tool-result">
                    {t.ok === undefined ? 'running…' : `${t.ok ? '✓' : '✗'} ${t.summary ?? ''}`}
                    {t.duration !== undefined ? ` · ${t.duration}ms` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="bubble assistant-bubble">
          {message.text || (message.streaming ? <span className="typing">Thinking…</span> : '')}
        </div>
      </div>
    </div>
  );
}

function ProfileCard({ user, onEdit }: { user: User; onEdit: () => void }) {
  return (
    <div className="card">
      <div className="card-head">
        <h3>Your profile</h3>
        <button className="link" onClick={onEdit}>
          Edit
        </button>
      </div>
      <div className="profile-grid">
        <span className="label">City</span>
        <span>{user.city}</span>
        <span className="label">Diet</span>
        <span className="pill">{user.diet}</span>
        <span className="label">Allergens</span>
        <span>
          {user.allergens.length ? (
            user.allergens.map((a) => (
              <span key={a} className="pill danger">
                {a.replace('_', ' ')}
              </span>
            ))
          ) : (
            <span className="muted">none</span>
          )}
        </span>
        <span className="label">Budget</span>
        <span>{rupees(user.budget)}</span>
        <span className="label">Address</span>
        <span>{user.address_line}</span>
      </div>
    </div>
  );
}

function CartPanel(props: {
  cart: Cart;
  preview: Preview | null;
  pending: string | null;
  busy: boolean;
  onQty: (dishId: string, quantity: number) => void;
  onClear: () => void;
  onConfirm: () => void;
  onDecline: () => void;
}) {
  const { cart, preview, pending, busy } = props;
  return (
    <div className="card cart-card">
      <div className="card-head">
        <h3>Live cart</h3>
        {cart.items.length > 0 && (
          <button className="link" onClick={props.onClear}>
            Clear
          </button>
        )}
      </div>
      {cart.items.length === 0 ? (
        <p className="muted">Your cart is empty. Ask Genie for something tasty.</p>
      ) : (
        <>
          {cart.restaurant && (
            <div className="cart-restaurant">
              {cart.restaurant.name} <span className="muted">· {cart.restaurant.cuisine}</span>
            </div>
          )}
          <ul className="cart-items">
            {cart.items.map((item) => (
              <li key={item.dishId}>
                <div className="cart-item-main">
                  <span className={`veg-dot ${item.vegType}`} />
                  <div>
                    <div className="cart-item-name">{item.name}</div>
                    <div className="muted small">
                      {rupees(item.unitPrice)} each · spice {item.spiceLevel}/5
                      {item.allergens.length > 0 ? ` · contains ${item.allergens.join(', ')}` : ''}
                    </div>
                  </div>
                </div>
                <div className="qty">
                  <button onClick={() => props.onQty(item.dishId, item.quantity - 1)} disabled={busy}>
                    −
                  </button>
                  <span>{item.quantity}</span>
                  <button onClick={() => props.onQty(item.dishId, item.quantity + 1)} disabled={busy}>
                    +
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="totals">
            <div>
              <span>Subtotal</span>
              <span>{rupees(cart.subtotal)}</span>
            </div>
            <div>
              <span>Delivery</span>
              <span>{rupees(cart.deliveryFee)}</span>
            </div>
            <div>
              <span>Taxes</span>
              <span>{rupees(cart.taxes)}</span>
            </div>
            <div className="grand">
              <span>Total</span>
              <span>{rupees(cart.total)}</span>
            </div>
            {cart.etaMinutes !== null && (
              <div className="muted small">Estimated arrival in ~{cart.etaMinutes} min</div>
            )}
          </div>
          {cart.warnings.length > 0 && (
            <ul className="warnings">
              {cart.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {preview && pending && (
            <div className="confirm-box">
              <div className="small">
                Confirmation <code>{preview.confirmation_id.slice(0, 14)}…</code> ready
                {preview.requires_extra_confirmation ? ' · above ₹2,000' : ''}
              </div>
              <div className="confirm-actions">
                <button className="primary" onClick={props.onConfirm} disabled={busy}>
                  {preview.requires_extra_confirmation ? 'Yes, confirm above ₹2,000' : 'Confirm & place order'}
                </button>
                <button className="ghost" onClick={props.onDecline} disabled={busy}>
                  No
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function OrderCard({ order, onCancel }: { order: Order; onCancel: (id: string) => void }) {
  const cancelled = order.status === 'CANCELLED';
  const currentIndex = STATUS_STEPS.indexOf(order.status);
  return (
    <div className="card order-card">
      <div className="card-head">
        <h3>Order {order.id}</h3>
        <span className={`status-badge ${order.status.toLowerCase()}`}>{order.status.replace(/_/g, ' ')}</span>
      </div>
      <div className="muted small">
        {order.restaurant?.name} · {rupees(order.total)} · ETA {order.etaMinutes} min
      </div>
      {!cancelled && (
        <div className="stepper">
          {STATUS_STEPS.map((step, i) => (
            <div key={step} className={`step ${i <= currentIndex ? 'done' : ''}`}>
              <span className="dot" />
              <span className="step-label">{step.replace(/_/g, ' ').toLowerCase()}</span>
            </div>
          ))}
        </div>
      )}
      <ul className="timeline">
        {order.timeline.map((e, i) => (
          <li key={`${e.status}-${i}`}>
            <span>{e.status.replace(/_/g, ' ')}</span>
            <span className="muted small">{new Date(e.at).toLocaleTimeString('en-IN')}</span>
          </li>
        ))}
      </ul>
      {order.canCancel && (
        <button className="danger-btn" onClick={() => onCancel(order.id)}>
          Cancel order
        </button>
      )}
    </div>
  );
}

function AuthScreen({ meta, onAuthed }: { meta: Meta | null; onAuthed: (token: string) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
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
              budget: Number(form.budget),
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
      setBusy(false);
    }
  };

  const toggleAllergen = (a: string) => {
    setForm((f) => ({
      ...f,
      allergens: f.allergens.includes(a) ? f.allergens.filter((x) => x !== a) : [...f.allergens, a],
    }));
  };

  const allergens = meta?.allergens ?? ['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'];
  const cities = meta?.cities?.map((c) => c.name) ?? ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];

  return (
    <div className="auth-page">
      <div className="auth-hero">
        <div className="brand big">
          <span className="brand-mark">T</span>
          <div>
            <div className="brand-name">Twiggy Genie</div>
            <div className="brand-sub">Order food from any AI assistant, over MCP</div>
          </div>
        </div>
        <h1>
          “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts.”
        </h1>
        <p>
          Genie searches Twiggy's restaurants, checks every dish against your diet and allergies in
          code, shows a live cart preview and waits for your yes before placing an order.
        </p>
        <ul className="feature-list">
          <li>Allergen and diet guardrails enforced server-side</li>
          <li>Preview → confirmation id → place order</li>
          <li>Live order tracking pushed into the chat</li>
          <li>Same MCP tools available to Claude, Cursor or any MCP client</li>
        </ul>
      </div>

      <form className="auth-card" onSubmit={submit}>
        <div className="auth-tabs">
          <button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => setMode('signup')}>
            Create account
          </button>
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>
            Log in
          </button>
        </div>

        {mode === 'signup' && (
          <label>
            Name
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="Asha Rao" />
          </label>
        )}
        <label>
          Email
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required placeholder="you@example.com" />
        </label>
        <label>
          Password
          <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} placeholder="At least 8 characters" />
        </label>

        {mode === 'signup' && (
          <>
            <div className="row-2">
              <label>
                City
                <select value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })}>
                  {cities.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Diet
                <select value={form.diet} onChange={(e) => setForm({ ...form, diet: e.target.value })}>
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-veg</option>
                </select>
              </label>
            </div>
            <label>
              Default budget (₹)
              <input type="number" min={50} value={form.budget} onChange={(e) => setForm({ ...form, budget: Number(e.target.value) })} />
            </label>
            <div className="field">
              <span>Allergens to avoid</span>
              <div className="allergen-grid">
                {allergens.map((a) => (
                  <button
                    type="button"
                    key={a}
                    className={`toggle ${form.allergens.includes(a) ? 'on' : ''}`}
                    onClick={() => toggleAllergen(a)}
                  >
                    {a.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>
            <label>
              Delivery address (optional)
              <input value={form.address_line} onChange={(e) => setForm({ ...form, address_line: e.target.value })} placeholder="Defaults to the city centre" />
            </label>
          </>
        )}

        {error && <div className="form-error">{error}</div>}
        <button className="primary wide" type="submit" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Start ordering'}
        </button>
      </form>
    </div>
  );
}

function ProfileModal(props: {
  user: User;
  meta: Meta | null;
  token: string;
  onClose: () => void;
  onSaved: (u: User) => void;
}) {
  const { user, meta, token } = props;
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

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? 'Could not save profile');
      props.onSaved(json.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save profile');
    } finally {
      setBusy(false);
    }
  };

  const allergens = meta?.allergens ?? ['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'];
  const cities = meta?.cities?.map((c) => c.name) ?? ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];

  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="card-head">
          <h3>Edit profile</h3>
          <button type="button" className="link" onClick={props.onClose}>
            Close
          </button>
        </div>
        <label>
          Name
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        </label>
        <div className="row-2">
          <label>
            City
            <select value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })}>
              {cities.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Diet
            <select value={form.diet} onChange={(e) => setForm({ ...form, diet: e.target.value })}>
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-veg</option>
            </select>
          </label>
        </div>
        <label>
          Default budget (₹)
          <input type="number" min={50} value={form.budget} onChange={(e) => setForm({ ...form, budget: Number(e.target.value) })} />
        </label>
        <div className="field">
          <span>Allergens to avoid</span>
          <div className="allergen-grid">
            {allergens.map((a) => (
              <button
                type="button"
                key={a}
                className={`toggle ${form.allergens.includes(a) ? 'on' : ''}`}
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    allergens: f.allergens.includes(a) ? f.allergens.filter((x) => x !== a) : [...f.allergens, a],
                  }))
                }
              >
                {a.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>
        <label>
          Delivery address
          <input value={form.address_line} onChange={(e) => setForm({ ...form, address_line: e.target.value })} required />
        </label>
        {error && <div className="form-error">{error}</div>}
        <button className="primary wide" type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save profile'}
        </button>
      </form>
    </div>
  );
}
