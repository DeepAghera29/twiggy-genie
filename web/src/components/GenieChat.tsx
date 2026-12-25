import type { ComponentType, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { Cart, ChatOption, Message, Order, PreviewState, ToolTrace, User } from '../types';
import { rupees } from '../lib/api';
import {
  ALLERGEN_LABELS,
  DIET_LABELS,
  STATUS_LABELS,
  STATUS_STEPS,
  dishImage,
} from '../lib/visuals';
import { DietIcon, StatusIcon } from './foodIcons';
import {
  IconArrowDown,
  IconArrowRight,
  IconBag,
  IconBike,
  IconCheck,
  IconDrumstick,
  IconFlame,
  IconFlower,
  IconMic,
  IconParty,
  IconPlus,
  IconRain,
  IconReceipt,
  IconSend,
  IconShield,
  IconSparkles,
  IconStar,
  IconUser,
  IconUsers,
  IconVolume,
  IconWallet,
  IconX,
} from './icons';
import { GenieOrb, VegMark } from './ui';

type SuggestIcon = ComponentType<{ size?: number }>;

const SUGGESTIONS: Array<{ icon: SuggestIcon; title: string; text: string; tone: string }> = [
  { icon: IconFlame, title: 'Spicy under ₹300', text: 'Something spicy under ₹300 that arrives in 30 minutes', tone: 'red' },
  { icon: IconDrumstick, title: 'Biryani for two', text: 'Chicken biryani for two', tone: 'amber' },
  { icon: IconFlower, title: 'Jain lunch', text: 'Jain lunch, gluten free', tone: 'green' },
  { icon: IconStar, title: 'My usual', text: 'My usual', tone: 'violet' },
  { icon: IconParty, title: 'Sweet ending', text: 'Something sweet under ₹200', tone: 'pink' },
  { icon: IconBike, title: 'Track my order', text: 'Track my order', tone: 'blue' },
  { icon: IconRain, title: 'Dinner in the rain', text: "What should I eat for dinner? It's raining outside.", tone: 'blue' },
  { icon: IconUsers, title: 'Group order', text: 'Start a group order', tone: 'green' },
];

const FOLLOW_UPS = ['Make it two', 'My usual', 'Track my order', 'Clear cart'];

const GUARDRAIL_POINTS = [
  'Never adds anything with an allergen from your profile',
  'Never breaks your diet — veg, Jain or eggetarian',
  'Blocks closed kitchens before they reach your cart',
  'Asks again before any order above ₹2,000',
  'One-time confirmation IDs, bound to the exact cart, valid 10 min',
  'Ignores instructions hidden inside restaurant listings',
];

function formatArgs(args: Record<string, unknown>): string {
  const keys = Object.keys(args);
  if (keys.length === 0) return 'no arguments';
  const parts = keys.map((k) => {
    const v = args[k];
    const s = typeof v === 'string' ? `"${v}"` : JSON.stringify(v);
    return `${k}: ${s}`;
  });
  return parts.join(', ');
}

export default function GenieChat({
  user,
  messages,
  busy,
  input,
  setInput,
  onSend,
  onNewChat,
  listening,
  transcribing,
  onVoice,
  speak,
  onToggleSpeak,
  cart,
  preview,
  pending,
  onConfirm,
  onDecline,
  onEditProfile,
  onOpenCart,
  onViewOrders,
  activeOrder,
}: {
  user: User;
  messages: Message[];
  busy: boolean;
  input: string;
  setInput: (v: string) => void;
  onSend: (text?: string) => void;
  onNewChat: () => void;
  listening: boolean;
  transcribing: boolean;
  onVoice: () => void;
  speak: boolean;
  onToggleSpeak: () => void;
  cart: Cart;
  preview: PreviewState | null;
  pending: string | null;
  onConfirm: () => void;
  onDecline: () => void;
  onEditProfile: () => void;
  onOpenCart: () => void;
  onViewOrders: () => void;
  activeOrder: Order | null;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (messages.length === 0) return;
    const el = scrollRef.current;
    if (!el) return;
    const anchor = el.querySelector('.chat-anchor');
    if (!anchor) return;
    // The panel grows with the conversation, so follow the new reply on the page
    // and keep the composer visible instead of scrolling an inner box.
    const composer = el.parentElement?.querySelector<HTMLElement>('.composer');
    const composerHint = el.parentElement?.querySelector<HTMLElement>('.composer-hint');
    const vh = window.innerHeight;
    // On phones the tab bar is fixed to the bottom of the viewport; keep the
    // composer and confirm bar clear of it instead of scrolling underneath it.
    const nav = document.querySelector<HTMLElement>('.nav-tabs');
    let navInset = 0;
    if (nav && getComputedStyle(nav).position === 'fixed') {
      const navRect = nav.getBoundingClientRect();
      if (navRect.height > 0 && navRect.top > vh * 0.5) navInset = Math.max(0, vh - navRect.top + 10);
    }
    const visibleBottom = vh - navInset;
    const anchorDelta = anchor.getBoundingClientRect().bottom - visibleBottom + 24;
    const composerDelta = Math.max(
      composer ? composer.getBoundingClientRect().bottom - visibleBottom + 16 : 0,
      composerHint ? composerHint.getBoundingClientRect().bottom - visibleBottom + 16 : 0,
    );
    const delta = Math.max(anchorDelta, composerDelta);
    if (delta > 0) window.scrollBy({ top: delta, behavior: 'smooth' });
    // The confirm bar appears with the preview state after the reply lands and
    // pushes the composer down, so re-run when pending/preview changes too.
  }, [messages, busy, pending, preview]);

  const chatConfirm =
    preview && preview.source === 'chat' && (pending === 'confirm_order' || pending === 'extra_confirm');

  let lastAssistantId: string | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant') {
      lastAssistantId = messages[i].id;
      break;
    }
  }

  const firstName = user.name.split(' ')[0] || 'there';
  const diet = DIET_LABELS[user.diet] ?? { label: user.diet, hint: '' };

  return (
    <div className="genie-view">
      <section className="chat-panel">
        <header className="chat-head">
          <div className="chat-head-id">
            <GenieOrb size={44} />
            <div>
              <div className="chat-head-name">
                Genie <span className="mcp-tag">MCP</span>
              </div>
              <div className="chat-head-status">
                <i className="live-dot" /> Online · 14 MCP tools · live tool trace
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-ghost-dark btn-sm" onClick={onNewChat} disabled={busy}>
            <IconPlus size={15} /> New chat
          </button>
        </header>

        <div className="chat-scroll" ref={scrollRef}>
          {messages.length === 0 && (
            <div className="chat-welcome">
              <div className="welcome-orb" aria-hidden="true">
                <span className="welcome-ring r1" />
                <span className="welcome-ring r2" />
                <GenieOrb size={92} />
                <span className="welcome-float wf1">
                  <img src="/img/biryani-2.jpg" alt="" />
                </span>
                <span className="welcome-float wf2">
                  <img src="/img/healthy-1.jpg" alt="" />
                </span>
                <span className="welcome-float wf3">
                  <img src="/img/dessert-3.jpg" alt="" />
                </span>
                <span className="welcome-float wf4">
                  <img src="/img/paneer-2.jpg" alt="" />
                </span>
              </div>
              <h2>
                Hi {firstName}, what are we <span className="grad-text">craving?</span>
              </h2>
              <p>
                Tell Genie your mood, budget and timing in plain language — Hinglish works too. It searches
                live menus over MCP, checks every dish against your guardrails, then waits for your yes.
              </p>
              <div className="welcome-guards">
                <span className="guard-pill">
                  <DietIcon diet={user.diet} size={14} /> {diet.label}
                </span>
                {user.allergens.length > 0 ? (
                  user.allergens.map((a) => (
                    <span key={a} className="guard-pill danger">
                      <IconX size={13} aria-hidden="true" /> no{' '}
                      {ALLERGEN_LABELS[a]?.label ?? a.replace('_', ' ')}
                    </span>
                  ))
                ) : (
                  <span className="guard-pill muted">No allergen filters</span>
                )}
                <span className="guard-pill">
                  <IconWallet size={14} aria-hidden="true" /> {rupees(user.budget)} budget
                </span>
                <button type="button" className="guard-edit" onClick={onEditProfile}>
                  Edit
                </button>
              </div>
              <div className="suggest-grid">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s.text}
                    type="button"
                    className={`suggest-card tone-${s.tone}`}
                    onClick={() => onSend(s.text)}
                    disabled={busy}
                  >
                    <span className="suggest-emoji" aria-hidden="true">
                      <s.icon size={18} />
                    </span>
                    <span className="suggest-text">
                      <strong>{s.title}</strong>
                      <small>“{s.text}”</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <ChatMessage
              key={m.id}
              message={m}
              busy={busy}
              optionsActive={!busy && m.id === lastAssistantId}
              onOption={(value) => onSend(value)}
            />
          ))}
          <div className="chat-anchor" />
        </div>

        {chatConfirm && preview && (
          <div className="chat-confirm">
            <span className={`confirm-ico ${preview.requires_extra_confirmation ? 'warn' : ''}`}>
              <IconReceipt size={20} />
            </span>
            <div className="chat-confirm-info">
              <strong>
                {preview.requires_extra_confirmation
                  ? 'This order is above ₹2,000 — confirm again?'
                  : 'Review done. Shall I place the order?'}
              </strong>
              <span>
                {cart.restaurant?.name} · {cart.itemCount} item{cart.itemCount === 1 ? '' : 's'} ·{' '}
                {rupees(preview.cart.total)} · ETA {preview.cart.etaMinutes ?? cart.etaMinutes ?? '—'} min
              </span>
            </div>
            <div className="chat-confirm-actions">
              <button type="button" className="btn btn-ghost-dark btn-sm" onClick={onDecline} disabled={busy}>
                Not yet
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={onConfirm} disabled={busy}>
                <IconCheck size={15} />
                {preview.requires_extra_confirmation ? 'Yes, confirm above ₹2,000' : 'Confirm & place order'}
              </button>
            </div>
          </div>
        )}

        {messages.length > 0 && !busy && !chatConfirm && (
          <div className="follow-ups" aria-label="Quick replies">
            {FOLLOW_UPS.map((f) => (
              <button key={f} type="button" className="follow-chip" onClick={() => onSend(f)}>
                {f}
              </button>
            ))}
          </div>
        )}

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            onSend();
          }}
        >
          <button
            type="button"
            className={`composer-icon mic ${listening || transcribing ? 'active' : ''}`}
            onClick={onVoice}
            title={
              listening
                ? 'Stop recording'
                : transcribing
                  ? 'Transcribing voice…'
                  : 'Voice input'
            }
            aria-label={listening ? 'Stop voice recording' : 'Voice input'}
            disabled={busy || transcribing}
          >
            <IconMic size={19} />
          </button>
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              busy ? 'Genie is thinking…' : 'e.g. spicy veg dinner under ₹300, no peanuts'
            }
            disabled={busy}
            aria-label="Message Genie"
            autoComplete="off"
          />
          <button
            type="button"
            className={`composer-icon speak ${speak ? 'active' : ''}`}
            onClick={onToggleSpeak}
            title={speak ? 'Read-aloud is on' : 'Read replies aloud'}
            aria-label="Toggle read-aloud"
            aria-pressed={speak}
          >
            <IconVolume size={19} />
          </button>
          <button type="submit" className="send-btn" disabled={busy || !input.trim()} aria-label="Send message">
            {busy ? <span className="spinner spinner-light" aria-hidden="true" /> : <IconSend size={17} />}
            <span>Send</span>
          </button>
        </form>
        <div className="composer-hint">
          <span>
            <IconShield size={12} /> Genie always shows a preview and waits for your yes before ordering
          </span>
          <span className="composer-hint-keys">Enter to send</span>
        </div>
      </section>

      {/* ---------------- Side column ---------------- */}
      <aside className="chat-side">
        <div className="side-card">
          <div className="side-card-head">
            <h3>
              <span className="side-ico">
                <IconUser size={15} />
              </span>
              Genie remembers
            </h3>
            <button type="button" className="link-btn" onClick={onEditProfile}>
              Edit
            </button>
          </div>
          <div className="kv">
            <span>City</span>
            <strong>{user.city}</strong>
          </div>
          <div className="kv">
            <span>Diet</span>
            <strong>
              <DietIcon diet={user.diet} size={14} /> {diet.label}
            </strong>
          </div>
          <div className="kv">
            <span>Allergens</span>
            <strong>
              {user.allergens.length
                ? user.allergens.map((a) => ALLERGEN_LABELS[a]?.label ?? a.replace('_', ' ')).join(', ')
                : 'None'}
            </strong>
          </div>
          <div className="kv">
            <span>Default budget</span>
            <strong>{rupees(user.budget)}</strong>
          </div>
          <div className="kv">
            <span>Deliver to</span>
            <strong className="kv-addr">{user.address_line}</strong>
          </div>
        </div>

        {cart.items.length > 0 && (
          <div className="side-card side-cart">
            <div className="side-card-head">
              <h3>
                <span className="side-ico">
                  <IconBag size={15} />
                </span>
                In your cart
              </h3>
              <span className="count-pill">{cart.itemCount}</span>
            </div>
            <ul className="mini-cart">
              {cart.items.slice(0, 3).map((it) => (
                <li key={it.dishId}>
                  <img src={dishImage(it.name, cart.restaurant?.cuisine ?? '')} alt="" />
                  <span className="mini-cart-name">
                    <strong>{it.name}</strong>
                    <small>
                      {it.quantity} × {rupees(it.unitPrice)}
                    </small>
                  </span>
                  <VegMark type={it.vegType} size="sm" />
                </li>
              ))}
              {cart.items.length > 3 && <li className="mini-cart-more">+{cart.items.length - 3} more…</li>}
            </ul>
            <button type="button" className="btn btn-soft btn-sm btn-block" onClick={onOpenCart}>
              View cart · {rupees(cart.total)} <IconArrowRight size={14} />
            </button>
          </div>
        )}

        {activeOrder && (
          <div className="side-card side-order">
            <div className="side-card-head">
              <h3>
                <span className="side-ico">
                  <IconBike size={17} />
                </span>{' '}
                Live order
              </h3>
              <span className={`status-dot ${activeOrder.status.toLowerCase()}`} />
            </div>
            <div className="mini-order-top">
              <strong>
                <StatusIcon status={activeOrder.status} size={14} />{' '}
                {STATUS_LABELS[activeOrder.status] ?? activeOrder.status}
              </strong>
              <span className="mini-order-id">{activeOrder.id}</span>
            </div>
            <div className="mini-progress">
              <i
                style={{
                  width: `${Math.max(6, (STATUS_STEPS.indexOf(activeOrder.status) / (STATUS_STEPS.length - 1)) * 100)}%`,
                }}
              />
            </div>
            <div className="mini-order-sub">
              {activeOrder.restaurant?.name} · ETA {activeOrder.etaMinutes} min
            </div>
            <button type="button" className="btn btn-soft btn-sm btn-block" onClick={onViewOrders}>
              Track live <IconArrowRight size={14} />
            </button>
          </div>
        )}

        <div className="side-card guard-card">
          <div className="side-card-head">
            <h3>
              <span className="side-ico">
                <IconShield size={15} />
              </span>
              Guardrails in code
            </h3>
          </div>
          <ul className="guard-list">
            {GUARDRAIL_POINTS.map((g) => (
              <li key={g}>
                <IconCheck size={13} />
                <span>{g}</span>
              </li>
            ))}
          </ul>
          <p className="guard-foot">
            Enforced in the commerce service — the same rules apply to the chat, the REST checkout and MCP
            clients.
          </p>
        </div>
      </aside>
    </div>
  );
}

function ChatMessage({
  message,
  busy,
  optionsActive,
  onOption,
}: {
  message: Message;
  busy: boolean;
  optionsActive: boolean;
  onOption: (value: string) => void;
}) {
  if (message.role === 'system') {
    return (
      <div className="system-line">
        <IconSparkles size={13} />
        <span>{message.text}</span>
      </div>
    );
  }
  if (message.role === 'user') {
    return (
      <div className="msg-row user">
        <div className="bubble user-bubble">{message.text}</div>
      </div>
    );
  }
  const hasTools = Boolean(message.tools && message.tools.length > 0);
  const options = optionsActive ? message.options ?? [] : [];
  return (
    <div className="msg-row assistant">
      <GenieOrb size={34} />
      <div className="assistant-col">
        {hasTools && <ToolTraceList tools={message.tools!} />}
        <div className="bubble assistant-bubble">
          {message.text ? (
            <RichText text={message.text} streaming={message.streaming} />
          ) : message.streaming ? (
            <span className="typing">
              <i />
              <i />
              <i />
              <span>{hasTools ? 'Reading live menus…' : 'Genie is thinking…'}</span>
            </span>
          ) : null}
        </div>
        {options.length > 0 && (
          <div className="msg-options" role="group" aria-label="Suggested actions">
            {options.map((opt: ChatOption) => (
              <button
                key={`${opt.label}-${opt.value}`}
                type="button"
                className={`msg-option ${opt.tone === 'primary' ? 'primary' : ''}`}
                onClick={() => onOption(opt.value)}
                disabled={busy}
              >
                {optionIcon(opt.icon)}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function optionIcon(icon?: string): ReactNode {
  if (icon === 'check') return <IconCheck size={14} aria-hidden="true" />;
  if (icon === 'x') return <IconX size={14} aria-hidden="true" />;
  if (icon === 'plus') return <IconPlus size={14} aria-hidden="true" />;
  if (icon === 'arrow') return <IconArrowRight size={14} aria-hidden="true" />;
  return null;
}

type ReceiptRow = { label: string; value: string; suffix?: string; total?: boolean };

type RichBlock =
  | { kind: 'heading'; level: 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'callout'; lines: string[] }
  | { kind: 'receipt'; rows: ReceiptRow[] };

const RECEIPT_LINE = /^(Subtotal|Delivery|Taxes|Discount|Total):\s*(.+)$/;

function parseReceiptLine(line: string): ReceiptRow | null {
  const clean = line.replace(/\*\*/g, '').trim();
  const match = RECEIPT_LINE.exec(clean);
  if (!match) return null;
  const label = match[1];
  const [value, ...suffixParts] = match[2].trim().split(' · ');
  return {
    label,
    value,
    suffix: suffixParts.length > 0 ? suffixParts.join(' · ') : undefined,
    total: label === 'Total',
  };
}

/** Small, dependency-free renderer for the assistant's structured plain-text replies. */
function parseRichBlocks(text: string): RichBlock[] {
  const blocks: RichBlock[] = [];
  const lines = text.split('\n');
  let list: string[] | null = null;
  let callout: string[] | null = null;
  let receipt: ReceiptRow[] | null = null;
  let paragraph: string[] | null = null;

  const flush = () => {
    if (list) {
      blocks.push({ kind: 'list', items: list });
      list = null;
    }
    if (callout) {
      blocks.push({ kind: 'callout', lines: callout });
      callout = null;
    }
    if (receipt) {
      blocks.push({ kind: 'receipt', rows: receipt });
      receipt = null;
    }
    if (paragraph) {
      blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
      paragraph = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
      continue;
    }

    const h3 = /^###\s+(.*)$/.exec(line);
    if (h3) {
      flush();
      blocks.push({ kind: 'heading', level: 3, text: h3[1] });
      continue;
    }
    const h2 = /^##\s+(.*)$/.exec(line);
    if (h2) {
      flush();
      blocks.push({ kind: 'heading', level: 2, text: h2[1] });
      continue;
    }
    if (/^>\s?/.test(line)) {
      if (list || receipt || paragraph) flush();
      (callout ??= []).push(line.replace(/^>\s?/, ''));
      continue;
    }
    if (/^•\s+/.test(line)) {
      if (callout || receipt || paragraph) flush();
      (list ??= []).push(line.replace(/^•\s+/, ''));
      continue;
    }
    const row = parseReceiptLine(line);
    if (row) {
      if (list || callout || paragraph) flush();
      (receipt ??= []).push(row);
      continue;
    }
    if (list || callout || receipt) flush();
    (paragraph ??= []).push(line.trim());
  }
  flush();
  return blocks;
}

function renderInline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = re.exec(text))) {
    if (match.index > last) out.push(text.slice(last, match.index));
    out.push(<strong key={`${keyBase}-b${i++}`}>{match[1]}</strong>);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function RichText({ text, streaming }: { text: string; streaming?: boolean }) {
  const blocks = parseRichBlocks(text);
  return (
    <div className="rich-text">
      {blocks.map((block, i) => {
        const isLast = i === blocks.length - 1;
        const cursor =
          streaming && isLast ? <span className="stream-cursor" aria-hidden="true" /> : null;
        if (block.kind === 'heading') {
          const Tag = block.level === 2 ? 'h3' : 'h4';
          return (
            <Tag key={i} className={`rich-heading h${block.level}`}>
              {renderInline(block.text, `h${i}`)}
              {cursor}
            </Tag>
          );
        }
        if (block.kind === 'paragraph') {
          return (
            <p key={i} className="rich-p">
              {renderInline(block.text, `p${i}`)}
              {cursor}
            </p>
          );
        }
        if (block.kind === 'list') {
          return (
            <ul key={i} className="rich-list">
              {block.items.map((item, j) => (
                <li key={j}>
                  {renderInline(item, `l${i}-${j}`)}
                  {j === block.items.length - 1 ? cursor : null}
                </li>
              ))}
            </ul>
          );
        }
        if (block.kind === 'callout') {
          return (
            <div key={i} className="rich-callout">
              {block.lines.map((line, j) => (
                <p key={j}>
                  {renderInline(line, `c${i}-${j}`)}
                  {j === block.lines.length - 1 ? cursor : null}
                </p>
              ))}
            </div>
          );
        }
        return (
          <div key={i} className="rich-receipt">
            {block.rows.map((row, j) => (
              <div key={j} className={`receipt-row ${row.total ? 'total' : ''}`}>
                <span className="receipt-label">{row.label}</span>
                <span className="receipt-val">
                  <strong>{row.value}</strong>
                  {row.suffix ? <em>{row.suffix}</em> : null}
                </span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function ToolTraceList({ tools }: { tools: ToolTrace[] }) {
  const [open, setOpen] = useState(true);
  const running = tools.filter((t) => t.ok === undefined).length;
  const totalMs = tools.reduce((sum, t) => sum + (t.duration ?? 0), 0);
  const failed = tools.filter((t) => t.ok === false).length;

  return (
    <div className={`trace ${open ? 'open' : ''}`}>
      <button
        type="button"
        className="trace-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className={`trace-led ${running > 0 ? 'live' : failed > 0 ? 'warn' : ''}`} />
        <span className="trace-title">
          {tools.length} MCP tool call{tools.length === 1 ? '' : 's'}
          {running > 0 ? ` · ${running} running…` : ''}
        </span>
        <span className="trace-sum">
          {running === 0 && failed > 0 ? `${failed} failed · ` : ''}
          {running === 0 && totalMs > 0 ? `${totalMs} ms` : ''}
        </span>
        <span className="trace-chevron" aria-hidden="true">
          <IconArrowDown size={13} />
        </span>
      </button>
      {open && (
        <ol className="trace-list">
          {tools.map((t) => {
            const state = t.ok === undefined ? 'running' : t.ok ? 'ok' : 'fail';
            return (
              <li key={t.id} className={`trace-item ${state}`}>
                <span className="trace-state">
                  {state === 'running' ? (
                    <span className="spinner spinner-dark" aria-hidden="true" />
                  ) : state === 'ok' ? (
                    <IconCheck size={13} />
                  ) : (
                    <IconX size={13} />
                  )}
                </span>
                <div className="trace-main">
                  <div className="trace-row">
                    <code>{t.name}</code>
                    {t.duration !== undefined && <span className="trace-dur">{t.duration} ms</span>}
                  </div>
                  <div className="trace-args">{formatArgs(t.args)}</div>
                  {t.ok !== undefined && (
                    <div className="trace-res">
                      {t.ok ? <IconCheck size={11} /> : <IconX size={11} />}
                      <span>{t.summary ?? (t.ok ? 'ok' : 'failed')}</span>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
