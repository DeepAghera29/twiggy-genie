import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Cart,
  ChatOption,
  GroupView,
  Meta,
  Message,
  Notice,
  Order,
  Preview,
  PreviewState,
  User,
} from './types';
import { ApiError, apiJson, readSse, uid } from './lib/api';
import CartDrawer from './components/CartDrawer';
import Discover from './components/Discover';
import GenieChat from './components/GenieChat';
import GroupOrderModal from './components/GroupOrderModal';
import Landing from './components/Landing';
import OrdersView from './components/OrdersView';
import ProfileModal from './components/ProfileModal';
import { Toasts } from './components/ui';
import {
  IconBag,
  IconCompass,
  IconLogOut,
  IconMapPin,
  IconReceipt,
  IconSparkles,
  Logo,
} from './components/icons';

type View = 'discover' | 'genie' | 'orders';
type Tone = 'info' | 'success' | 'error';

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

const TERMINAL = ['DELIVERED', 'CANCELLED'];

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('twiggy_token'));
  const [booting, setBooting] = useState<boolean>(() => Boolean(localStorage.getItem('twiggy_token')));
  const [meta, setMeta] = useState<Meta | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<View>('discover');

  // ---- Chat ----
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speak, setSpeak] = useState(false);
  const speakRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<number | null>(null);

  // ---- Cart / checkout ----
  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [restBusy, setRestBusy] = useState(false);

  // ---- Orders ----
  const [orders, setOrders] = useState<Order[]>([]);

  // ---- Bonus: group order opened from a shared link or started in-app ----
  const [groupCode, setGroupCode] = useState<string | null>(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('group');
    return fromUrl ? fromUrl.trim().toUpperCase() : null;
  });
  const startingGroupRef = useRef(false);

  // ---- Chrome ----
  const [showProfile, setShowProfile] = useState(false);
  const [toasts, setToasts] = useState<Notice[]>([]);
  const toastSeq = useRef(0);
  const [replaceMsg, setReplaceMsg] = useState<string | null>(null);
  const replaceResolver = useRef<((ok: boolean) => void) | null>(null);

  const streamsRef = useRef<Map<string, AbortController>>(new Map());

  useEffect(() => {
    speakRef.current = speak;
  }, [speak]);

  useEffect(() => {
    fetch('/api/meta')
      .then((r) => r.json())
      .then(setMeta)
      .catch(() => undefined);
  }, []);

  const pushToast = useCallback((text: string, tone: Tone = 'info') => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4800);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const appendSystem = useCallback((text: string) => {
    setMessages((prev) => [...prev, { id: uid(), role: 'system', text }]);
  }, []);

  const upsertOrder = useCallback((next: Order) => {
    setOrders((prev) => {
      const idx = prev.findIndex((o) => o.id === next.id);
      if (idx === -1) return [next, ...prev];
      const copy = [...prev];
      copy[idx] = next;
      return copy;
    });
  }, []);

  const stopAllStreams = useCallback(() => {
    streamsRef.current.forEach((c) => c.abort());
    streamsRef.current.clear();
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('twiggy_token');
    stopAllStreams();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setToken(null);
    setBooting(false);
    setUser(null);
    setMessages([]);
    setSessionId(undefined);
    setInput('');
    setBusy(false);
    setCart(EMPTY_CART);
    setPreview(null);
    setPending(null);
    setOrders([]);
    setCartOpen(false);
    setShowProfile(false);
    setGroupCode(null);
    setView('discover');
    setReplaceMsg(null);
    replaceResolver.current = null;
  }, [stopAllStreams]);

  /** Follow one order's live SSE stream; updates the orders list and drops a chat note on status changes. */
  const watchOrder = useCallback(
    (orderId: string, t: string, initialStatus: string | null) => {
      if (streamsRef.current.has(orderId)) return;
      const controller = new AbortController();
      streamsRef.current.set(orderId, controller);
      let lastStatus = initialStatus;

      void (async () => {
        try {
          const res = await fetch(`/api/orders/${orderId}/stream`, {
            headers: { Authorization: `Bearer ${t}` },
            signal: controller.signal,
          });
          if (!res.ok) return;
          await readSse(res, (ev) => {
            if (ev.type !== 'order') return;
            const next = ev.order as Order;
            upsertOrder(next);
            if (lastStatus && lastStatus !== next.status) {
              appendSystem(`Order ${next.id} is now ${next.status.replace(/_/g, ' ').toLowerCase()}.`);
              if (next.status === 'DELIVERED') {
                pushToast(`Order ${next.id} delivered. Enjoy your meal!`, 'success');
              }
            }
            lastStatus = next.status;
            if (TERMINAL.includes(next.status)) controller.abort();
          });
        } catch {
          // aborted or stream closed
        } finally {
          if (streamsRef.current.get(orderId) === controller) streamsRef.current.delete(orderId);
        }
      })();
    },
    [appendSystem, pushToast, upsertOrder],
  );

  // ---- Bonus: shared-link group orders ----

  /** Open the group modal and mirror the code in the URL so refresh/share keeps working. */
  const openGroup = useCallback((code: string) => {
    const next = code.trim().toUpperCase();
    if (!next) return;
    setGroupCode(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('group', next);
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // URL updates are best-effort only.
    }
  }, []);

  const closeGroup = useCallback(() => {
    setGroupCode(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('group');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // URL updates are best-effort only.
    }
  }, []);

  const startGroup = useCallback(
    async (restaurantId: string) => {
      if (!token || startingGroupRef.current) return;
      startingGroupRef.current = true;
      try {
        const res = await apiJson<{ code: string; group: GroupView }>('/api/groups', token, {
          method: 'POST',
          body: JSON.stringify({ restaurant_id: restaurantId }),
        });
        openGroup(res.code);
        pushToast(
          `Group order started at ${res.group.restaurant.name} — share the link with friends!`,
          'success',
        );
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not start a group order.', 'error');
      } finally {
        startingGroupRef.current = false;
      }
    },
    [openGroup, pushToast, token],
  );

  const handleGroupOrderPlaced = useCallback(
    (order: Order) => {
      if (!token) return;
      upsertOrder(order);
      watchOrder(order.id, token, order.status);
    },
    [token, upsertOrder, watchOrder],
  );

  const handleTrackGroupOrder = useCallback(
    (_orderId: string) => {
      closeGroup();
      if (token) setView('orders');
    },
    [closeGroup, token],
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
        if (!meRes.ok || !cartRes.ok || !ordersRes.ok) throw new Error('load failed');
        const me = await meRes.json();
        const cartJson = await cartRes.json();
        const ordersJson = await ordersRes.json();
        setUser(me.user);
        setCart(cartJson.cart ?? EMPTY_CART);
        const list: Order[] = ordersJson.orders ?? [];
        setOrders(list);
        for (const o of list) {
          if (!TERMINAL.includes(o.status)) watchOrder(o.id, t, o.status);
        }
      } catch {
        pushToast('Could not reach the Twiggy server. Please try again.', 'error');
        logout();
      } finally {
        setBooting(false);
      }
    },
    [logout, pushToast, watchOrder],
  );

  useEffect(() => {
    if (token) {
      void loadData(token);
    } else {
      setBooting(false);
    }
  }, [token, loadData]);

  const onAuthed = useCallback((newToken: string) => {
    localStorage.setItem('twiggy_token', newToken);
    setBooting(true);
    setView('discover');
    // A ?group=CODE link survives login/signup: open the shared group once authed.
    const pendingGroup = new URLSearchParams(window.location.search).get('group');
    if (pendingGroup) setGroupCode(pendingGroup.trim().toUpperCase());
    setToken(newToken);
  }, []);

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
      setView('genie');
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
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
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
                tools: [...(m.tools ?? []), { id: ev.id, name: ev.name, args: ev.arguments ?? {} }],
              }));
              break;
            case 'tool_result':
              updateLastAssistant((m) => ({
                ...m,
                tools: (m.tools ?? []).map((t) =>
                  t.id === ev.id ? { ...t, ok: ev.ok, summary: ev.summary, duration: ev.duration_ms } : t,
                ),
              }));
              break;
            case 'cart':
              setCart(ev.cart);
              break;
            case 'preview':
              setPreview({ ...(ev.preview as Preview), source: 'chat' });
              if (ev.preview?.cart) setCart(ev.preview.cart);
              break;
            case 'pending':
              setPending(ev.kind ?? null);
              if (!ev.kind) setPreview(null);
              break;
            case 'options':
              updateLastAssistant((m) => ({ ...m, options: (ev.options as ChatOption[]) ?? [] }));
              break;
            case 'order': {
              const next = ev.order as Order;
              upsertOrder(next);
              setPreview(null);
              setPending(null);
              setCart((c) => (next.status === 'CANCELLED' ? c : { ...EMPTY_CART, budget: c.budget }));
              setCartOpen(false);
              setView('orders');
              if (next.status === 'CANCELLED') {
                pushToast(`Order ${next.id} was cancelled.`, 'info');
              } else {
                pushToast(`Order ${next.id} placed at ${next.restaurant?.name ?? 'the kitchen'}!`, 'success');
                watchOrder(next.id, token, next.status);
              }
              break;
            }
            case 'done':
              updateLastAssistant((m) => ({ ...m, streaming: false }));
              setBusy(false);
              if (speakRef.current && fullText && 'speechSynthesis' in window) {
                const spoken = fullText
                  .replace(/^#{1,6}\s+/gm, '')
                  .replace(/\*\*/g, '')
                  .replace(/^[•>]\s?/gm, '')
                  .replace(/\n+/g, '. ')
                  .replace(/\s+/g, ' ')
                  .trim();
                window.speechSynthesis.cancel();
                window.speechSynthesis.speak(new SpeechSynthesisUtterance(spoken));
              }
              break;
            case 'group': {
              const nextGroup = ev.group as GroupView | undefined;
              if (nextGroup?.code) {
                openGroup(nextGroup.code);
                pushToast('Group order started — share the link with your friends!', 'success');
              }
              break;
            }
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
    [busy, input, openGroup, pushToast, sessionId, token, upsertOrder, watchOrder],
  );

  // ---- Cart operations (same service layer + guardrails as MCP) ----

  const askReplace = (msg: string) =>
    new Promise<boolean>((resolve) => {
      replaceResolver.current = resolve;
      setReplaceMsg(msg);
    });

  const answerReplace = (ok: boolean) => {
    replaceResolver.current?.(ok);
    replaceResolver.current = null;
    setReplaceMsg(null);
  };

  const addDish = useCallback(
    async (dishId: string, quantity = 1): Promise<boolean> => {
      if (!token) return false;
      const post = () =>
        apiJson<{ cart: Cart; message: string }>('/api/cart/items', token, {
          method: 'POST',
          body: JSON.stringify({ dish_id: dishId, quantity }),
        });
      try {
        const res = await post();
        setCart(res.cart);
        setPreview(null);
        setPending(null);
        pushToast(res.message, 'success');
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'CART_RESTAURANT_MISMATCH') {
          const ok = await askReplace(err.message);
          if (!ok) return false;
          try {
            await apiJson<{ cart: Cart }>('/api/cart', token, { method: 'DELETE' });
            const res = await post();
            setCart(res.cart);
            setPreview(null);
            setPending(null);
            pushToast(res.message, 'success');
            return true;
          } catch (err2) {
            pushToast(err2 instanceof Error ? err2.message : 'Could not add that dish.', 'error');
            return false;
          }
        }
        pushToast(err instanceof Error ? err.message : 'Could not add that dish.', 'error');
        return false;
      }
    },
    [pushToast, token],
  );

  const changeQty = useCallback(
    async (dishId: string, quantity: number): Promise<void> => {
      if (!token) return;
      try {
        const res = await apiJson<{ cart: Cart }>(`/api/cart/items/${dishId}`, token, {
          method: 'PATCH',
          body: JSON.stringify({ quantity }),
        });
        setCart(res.cart);
        setPreview(null);
        setPending(null);
        if (quantity === 0) pushToast('Item removed from cart.', 'info');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not update cart.', 'error');
      }
    },
    [pushToast, token],
  );

  const clearCart = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiJson<{ cart: Cart }>('/api/cart', token, { method: 'DELETE' });
      setCart(res.cart);
      setPreview(null);
      setPending(null);
      pushToast('Cart cleared.', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not clear the cart.', 'error');
    }
  }, [pushToast, token]);

  const previewRest = useCallback(async () => {
    if (!token || restBusy) return;
    setRestBusy(true);
    try {
      const res = await apiJson<Preview>('/api/cart/preview', token, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setPreview({ ...res, source: 'rest' });
      setPending(null);
      setCart(res.cart);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not prepare your confirmation.', 'error');
    } finally {
      setRestBusy(false);
    }
  }, [pushToast, restBusy, token]);

  const placeRest = useCallback(async () => {
    if (!token || !preview || preview.source !== 'rest' || restBusy) return;
    setRestBusy(true);
    try {
      const res = await apiJson<{ order: Order; message: string }>('/api/orders', token, {
        method: 'POST',
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          confirm_above_2000: preview.requires_extra_confirmation,
        }),
      });
      upsertOrder(res.order);
      setCart(EMPTY_CART);
      setPreview(null);
      setPending(null);
      setCartOpen(false);
      setView('orders');
      pushToast(`Order ${res.order.id} placed at ${res.order.restaurant?.name ?? 'the kitchen'}!`, 'success');
      watchOrder(res.order.id, token, res.order.status);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not place the order.', 'error');
      if (
        err instanceof ApiError &&
        ['CART_CHANGED', 'CONFIRMATION_EXPIRED', 'CONFIRMATION_USED', 'CART_EMPTY'].includes(err.code)
      ) {
        setPreview(null);
      }
    } finally {
      setRestBusy(false);
    }
  }, [preview, pushToast, restBusy, token, upsertOrder, watchOrder]);

  const cancelOrder = useCallback(
    async (orderId: string): Promise<boolean> => {
      if (!token) return false;
      try {
        const res = await apiJson<{ order: Order; message?: string }>(`/api/orders/${orderId}/cancel`, token, {
          method: 'POST',
          body: JSON.stringify({ reason: 'Cancelled from Twiggy web app' }),
        });
        upsertOrder(res.order);
        appendSystem(`Order ${orderId} was cancelled.`);
        pushToast(res.message ?? `Order ${orderId} cancelled.`, 'info');
        return true;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not cancel the order.', 'error');
        return false;
      }
    },
    [appendSystem, pushToast, token, upsertOrder],
  );

  // ---- Chat helpers ----
  const newChat = () => {
    if (busy) return;
    setMessages([]);
    setSessionId(undefined);
    setPreview((p) => (p?.source === 'chat' ? null : p));
    setPending(null);
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  };

  const askGenie = useCallback(
    (prefill?: string) => {
      setView('genie');
      if (prefill && !busy) void send(prefill);
    },
    [busy, send],
  );

  const stopVoice = useCallback(() => {
    if (voiceTimerRef.current !== null) {
      window.clearTimeout(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  }, []);

  const transcribeVoice = useCallback(
    async (blob: Blob) => {
      if (!token) {
        pushToast('Please sign in again to use voice input.', 'error');
        return;
      }
      if (blob.size < 128) {
        pushToast('That recording was too short — tap the mic and speak.', 'error');
        return;
      }
      setTranscribing(true);
      try {
        const res = await fetch('/api/voice/transcribe', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': blob.type || 'audio/webm',
          },
          body: blob,
        });
        const data = (await res.json().catch(() => null)) as
          | { text?: string; message?: string; error?: string }
          | null;
        if (!res.ok) {
          throw new ApiError(
            res.status,
            data?.error ?? 'VOICE_FAILED',
            data?.message ?? 'Voice transcription failed — please try again.',
          );
        }
        const text = typeof data?.text === 'string' ? data.text.trim() : '';
        if (!text) throw new Error('Couldn’t hear any words — tap the mic and try again.');
        setInput(text);
        pushToast('Voice captured — review and send when ready.', 'success');
      } catch (err) {
        pushToast(
          err instanceof Error ? err.message : 'Could not transcribe your voice — please try again.',
          'error',
        );
      } finally {
        setTranscribing(false);
      }
    },
    [pushToast, token],
  );

  const startVoice = useCallback(() => {
    if (listening) {
      stopVoice();
      return;
    }
    if (busy || transcribing) return;
    const w = window as unknown as { MediaRecorder?: typeof MediaRecorder };
    const Recorder = w.MediaRecorder;
    if (!Recorder || !navigator.mediaDevices?.getUserMedia) {
      pushToast('Voice recording is not supported in this browser. Try Chrome, Edge or Firefox.', 'error');
      return;
    }
    void (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        pushToast('Microphone access was blocked — allow mic permissions and try again.', 'error');
        return;
      }
      mediaStreamRef.current = stream;
      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const mimeType = preferred.find(
        (type) => typeof Recorder.isTypeSupported !== 'function' || Recorder.isTypeSupported(type),
      );
      let rec: MediaRecorder;
      try {
        rec = mimeType ? new Recorder(stream, { mimeType }) : new Recorder(stream);
      } catch {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        pushToast('Could not start voice recording in this browser.', 'error');
        return;
      }
      voiceChunksRef.current = [];
      mediaRecorderRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) voiceChunksRef.current.push(e.data);
      };
      rec.onerror = () => {
        if (voiceTimerRef.current !== null) window.clearTimeout(voiceTimerRef.current);
        voiceTimerRef.current = null;
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setListening(false);
        pushToast('Voice recording failed — check microphone permissions.', 'error');
      };
      rec.onstop = () => {
        if (voiceTimerRef.current !== null) {
          window.clearTimeout(voiceTimerRef.current);
          voiceTimerRef.current = null;
        }
        mediaRecorderRef.current = null;
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setListening(false);
        const type = rec.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(voiceChunksRef.current, { type });
        voiceChunksRef.current = [];
        void transcribeVoice(blob);
      };
      try {
        rec.start();
      } catch {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        pushToast('Could not start voice recording in this browser.', 'error');
        return;
      }
      setListening(true);
      // Cap clips at 30 seconds so uploads stay small.
      voiceTimerRef.current = window.setTimeout(() => stopVoice(), 30000);
    })();
  }, [busy, listening, pushToast, stopVoice, transcribing, transcribeVoice]);

  useEffect(() => {
    return () => {
      if (voiceTimerRef.current !== null) window.clearTimeout(voiceTimerRef.current);
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        rec.onstop = null;
        rec.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const activeOrder = useMemo(
    () => orders.find((o) => !TERMINAL.includes(o.status)) ?? null,
    [orders],
  );
  const activeCount = useMemo(() => orders.filter((o) => !TERMINAL.includes(o.status)).length, [orders]);

  // ---------------- Render ----------------

  if (booting && token && !user) {
    return (
      <div className="boot-screen">
        <Logo />
        <div className="boot-bar" aria-hidden="true">
          <i />
        </div>
        <p>Warming up the kitchen…</p>
      </div>
    );
  }

  if (!token || !user) {
    // A shared-link guest can open the group order and add dishes without an account.
    if (groupCode) {
      return (
        <>
          <Landing meta={meta} onAuthed={onAuthed} />
          <GroupOrderModal
            key={groupCode}
            token={null}
            user={null}
            code={groupCode}
            onClose={closeGroup}
            onToast={pushToast}
            onOrderPlaced={handleGroupOrderPlaced}
            onTrackOrder={handleTrackGroupOrder}
          />
          <Toasts items={toasts} onDismiss={dismissToast} />
        </>
      );
    }
    return <Landing meta={meta} onAuthed={onAuthed} />;
  }

  const profileKey = `${user.city}|${user.diet}|${user.allergens.join(',')}`;

  return (
    <div className="app-shell">
      <header className="topnav">
        <div className="topnav-inner">
          <button
            type="button"
            className="nav-logo"
            onClick={() => setView('discover')}
            aria-label="Twiggy Genie home"
          >
            <Logo />
          </button>

          <nav className="nav-tabs" aria-label="Main navigation">
            <button
              type="button"
              className={view === 'discover' ? 'active' : ''}
              aria-current={view === 'discover' ? 'page' : undefined}
              onClick={() => setView('discover')}
            >
              <IconCompass size={17} />
              <span>Discover</span>
            </button>
            <button
              type="button"
              className={view === 'genie' ? 'active' : ''}
              aria-current={view === 'genie' ? 'page' : undefined}
              onClick={() => setView('genie')}
            >
              <IconSparkles size={17} />
              <span>Ask Genie</span>
              <i className={`tab-spark ${busy ? 'busy' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={view === 'orders' ? 'active' : ''}
              aria-current={view === 'orders' ? 'page' : undefined}
              onClick={() => setView('orders')}
            >
              <IconReceipt size={17} />
              <span>Orders</span>
              {activeCount > 0 && <span className="tab-badge">{activeCount}</span>}
            </button>
          </nav>

          <div className="nav-right">
            <span className="nav-city" title={user.address_line}>
              <IconMapPin size={14} /> {user.city}
            </span>
            <button
              type="button"
              className="cart-btn"
              onClick={() => setCartOpen(true)}
              aria-label={`Open cart, ${cart.itemCount} item${cart.itemCount === 1 ? '' : 's'}`}
            >
              <IconBag size={18} />
              <span className="cart-btn-label">Cart</span>
              {cart.itemCount > 0 && <span className="cart-badge">{cart.itemCount}</span>}
            </button>
            <button
              type="button"
              className="avatar-btn"
              onClick={() => setShowProfile(true)}
              title="Edit your food profile"
            >
              <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
              <span className="avatar-name">{user.name.split(' ')[0]}</span>
            </button>
            <button type="button" className="icon-round subtle" onClick={logout} title="Log out" aria-label="Log out">
              <IconLogOut size={17} />
            </button>
          </div>
        </div>
      </header>

      <main className={`app-main view-${view}`}>
        {view === 'discover' && (
          <Discover
            token={token}
            user={user}
            cart={cart}
            profileKey={profileKey}
            onAdd={addDish}
            onQty={changeQty}
            onOpenCart={() => setCartOpen(true)}
            onAskGenie={askGenie}
            onStartGroup={(restaurantId) => void startGroup(restaurantId)}
          />
        )}

        {view === 'genie' && (
          <GenieChat
            user={user}
            messages={messages}
            busy={busy}
            input={input}
            setInput={setInput}
            onSend={(text) => void send(text)}
            onNewChat={newChat}
            listening={listening}
            transcribing={transcribing}
            onVoice={startVoice}
            speak={speak}
            onToggleSpeak={() => setSpeak((s) => !s)}
            cart={cart}
            preview={preview}
            pending={pending}
            onConfirm={() => void send('yes')}
            onDecline={() => void send('no')}
            onEditProfile={() => setShowProfile(true)}
            onOpenCart={() => setCartOpen(true)}
            onViewOrders={() => setView('orders')}
            activeOrder={activeOrder}
          />
        )}

        {view === 'orders' && (
          <OrdersView
            orders={orders}
            onCancel={cancelOrder}
            onBrowse={() => setView('discover')}
            onAskGenie={() => setView('genie')}
          />
        )}
      </main>

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        user={user}
        cart={cart}
        preview={preview}
        pending={pending}
        chatBusy={busy}
        restBusy={restBusy}
        onQty={changeQty}
        onClear={() => void clearCart()}
        onPreview={() => void previewRest()}
        onPlace={() => void placeRest()}
        onCancelPreview={() => setPreview(null)}
        onChatConfirm={() => void send('yes')}
        onChatDecline={() => void send('no')}
        onBrowse={() => setView('discover')}
        onAskGenie={() => setView('genie')}
      />

      {showProfile && (
        <ProfileModal
          user={user}
          meta={meta}
          token={token}
          onClose={() => setShowProfile(false)}
          onSaved={(u) => {
            setUser(u);
            setShowProfile(false);
            pushToast('Profile updated — guardrails now use your new preferences.', 'success');
          }}
        />
      )}

      {groupCode && (
        <GroupOrderModal
          key={groupCode}
          token={token}
          user={user}
          code={groupCode}
          onClose={closeGroup}
          onToast={pushToast}
          onOrderPlaced={handleGroupOrderPlaced}
          onTrackOrder={handleTrackGroupOrder}
        />
      )}

      {replaceMsg && (
        <div
          className="overlay overlay-confirm"
          role="alertdialog"
          aria-modal="true"
          aria-label="Replace cart"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) answerReplace(false);
          }}
        >
          <div className="confirm-dialog">
            <span className="confirm-dialog-ico">
              <IconBag size={28} />
            </span>
            <h3>Start a fresh cart?</h3>
            <p>{replaceMsg}</p>
            <div className="confirm-dialog-actions">
              <button type="button" className="btn btn-ghost-dark" onClick={() => answerReplace(false)}>
                Keep my cart
              </button>
              <button type="button" className="btn btn-primary" onClick={() => answerReplace(true)}>
                Clear cart &amp; add this
              </button>
            </div>
          </div>
        </div>
      )}

      {listening && (
        <div className="listening-pill" role="status">
          <span className="mic-wave" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          Listening… tap the mic when you are done
        </div>
      )}

      {transcribing && (
        <div className="listening-pill" role="status">
          <span className="spinner spinner-light" aria-hidden="true" />
          Transcribing with Whisper…
        </div>
      )}

      <Toasts items={toasts} onDismiss={dismissToast} />
    </div>
  );
}
