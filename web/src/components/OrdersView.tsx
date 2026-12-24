import { useEffect, useRef, useState } from 'react';
import type { Order } from '../types';
import { clockTime, rupees, timeAgo } from '../lib/api';
import { STATUS_LABELS, STATUS_STEPS, dishImage, orderImage } from '../lib/visuals';
import { StatusIcon } from './foodIcons';
import {
  IconArrowRight,
  IconBike,
  IconCheck,
  IconClock,
  IconMapPin,
  IconParty,
  IconReceipt,
  IconShield,
  IconSparkles,
  IconUtensils,
  IconX,
} from './icons';
import { Spinner, VegMark } from './ui';

const TERMINAL = ['DELIVERED', 'CANCELLED'];

function isActive(order: Order): boolean {
  return !TERMINAL.includes(order.status);
}

export default function OrdersView({
  orders,
  onCancel,
  onBrowse,
  onAskGenie,
}: {
  orders: Order[];
  onCancel: (orderId: string) => Promise<boolean>;
  onBrowse: () => void;
  onAskGenie: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cancelAsk, setCancelAsk] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const lastAuto = useRef<string | null>(null);

  const activeOrder = orders.find(isActive);
  const autoId = activeOrder?.id ?? orders[0]?.id ?? null;

  // Jump to a newly placed order (or the live one) without hijacking manual browsing.
  useEffect(() => {
    if (autoId && autoId !== lastAuto.current) {
      lastAuto.current = autoId;
      setSelectedId(autoId);
      setCancelAsk(false);
    }
  }, [autoId]);

  const selected = orders.find((o) => o.id === selectedId) ?? orders[0] ?? null;

  if (!selected) {
    return (
      <div className="orders-view">
        <div className="orders-empty">
          <div className="orders-empty-art" aria-hidden="true">
            <span className="oe-plate">
              <IconUtensils size={44} />
            </span>
            <span className="oe-receipt">
              <IconReceipt size={23} />
            </span>
            <span className="oe-scooter">
              <IconBike size={25} />
            </span>
          </div>
          <h2>No orders yet</h2>
          <p>
            When you place an order — through Genie chat or the checkout drawer — it shows up here with live
            tracking from the kitchen to your door.
          </p>
          <div className="empty-actions">
            <button type="button" className="btn btn-primary" onClick={onBrowse}>
              Browse restaurants
            </button>
            <button type="button" className="btn btn-ghost-dark" onClick={onAskGenie}>
              <IconSparkles size={15} /> Ask Genie
            </button>
          </div>
        </div>
      </div>
    );
  }

  const active = isActive(selected);
  const cancelled = selected.status === 'CANCELLED';
  const currentIndex = Math.max(0, STATUS_STEPS.indexOf(selected.status));
  const pct = cancelled ? 0 : (currentIndex / (STATUS_STEPS.length - 1)) * 100;
  const itemCount = selected.items.reduce((n, i) => n + i.quantity, 0);
  const placedDate = new Date(selected.placedAt);

  const handleCancel = async () => {
    setCancelling(true);
    try {
      const ok = await onCancel(selected.id);
      if (ok) setCancelAsk(false);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="orders-view">
      <div className="orders-head">
        <div>
          <span className="kicker">
            <IconClock size={13} /> Live from the kitchen
          </span>
          <h2>
            Your orders <span className="count-pill">{orders.length}</span>
          </h2>
        </div>
        {activeOrder && (
          <span className="live-badge">
            <i className="live-dot" /> Tracking {activeOrder.id} live
          </span>
        )}
      </div>

      <div className="orders-layout">
        <article className="order-detail">
          <div className="order-top">
            <div className="order-rest">
              <img src={orderImage(selected.restaurant?.id ?? selected.id)} alt="" />
              <div>
                <span className="kicker">Order {selected.id}</span>
                <h3>{selected.restaurant?.name ?? 'Twiggy kitchen'}</h3>
                <span className="order-sub">
                  Placed {placedDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} at{' '}
                  {clockTime(selected.placedAt)} · {itemCount} item{itemCount === 1 ? '' : 's'} ·{' '}
                  {selected.restaurant?.city}
                </span>
              </div>
            </div>
            <span className={`status-badge st-${selected.status.toLowerCase()}`}>
              <StatusIcon status={selected.status} size={15} />
              {STATUS_LABELS[selected.status] ?? selected.status.replace(/_/g, ' ')}
              {active && <i className="live-dot" />}
            </span>
          </div>

          {cancelled ? (
            <div className="cancelled-banner">
              <span className="cancel-ico">
                <IconX size={18} />
              </span>
              <div>
                <strong>This order was cancelled</strong>
                <span>No amount was charged. Your cart is untouched — reorder whenever you&apos;re ready.</span>
              </div>
            </div>
          ) : (
            <>
              <div
                className={`track ${active ? 'live' : 'complete'}`}
                style={{ ['--pct' as string]: pct }}
                aria-label={`Order status: ${STATUS_LABELS[selected.status]}`}
              >
                <div className="track-rail">
                  <i className="track-fill" />
                </div>
                {active && (
                  <span className="track-scooter" aria-hidden="true">
                    <IconBike size={24} />
                  </span>
                )}
                <div className="track-steps">
                  {STATUS_STEPS.map((step, i) => (
                    <div
                      key={step}
                      className={`track-step ${i < currentIndex ? 'done' : ''} ${
                        i === currentIndex ? 'current' : ''
                      }`}
                    >
                      <span className="track-dot">
                        {i < currentIndex ? (
                          <IconCheck size={15} />
                        ) : (
                          <StatusIcon status={step} size={17} />
                        )}
                      </span>
                      <span className="track-label">{STATUS_LABELS[step]}</span>
                      {i === currentIndex && selected.timeline.find((t) => t.status === step) && (
                        <span className="track-time">
                          {clockTime(selected.timeline.find((t) => t.status === step)!.at)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className={`eta-banner ${selected.status === 'DELIVERED' ? 'done' : ''}`}>
                {selected.status === 'DELIVERED' ? (
                  <>
                    <span className="eta-emoji">
                      <IconParty size={24} />
                    </span>
                    <div>
                      <strong>Delivered — enjoy your meal!</strong>
                      <span>Arrived at {clockTime(selected.updatedAt)} · {selected.address}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="eta-emoji">
                      <StatusIcon status={selected.status} size={24} />
                    </span>
                    <div>
                      <strong>
                        {selected.status === 'OUT_FOR_DELIVERY'
                          ? `Your rider is on the way · ~${selected.etaMinutes} min`
                          : `Arriving in about ${selected.etaMinutes} minutes`}
                      </strong>
                      <span>
                        {selected.restaurant?.name} is {STATUS_LABELS[selected.status]?.toLowerCase() ?? 'working on it'} ·
                        updates stream in automatically
                      </span>
                    </div>
                    <div className="eta-pulse" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          <div className="order-cols">
            <div className="order-col">
              <div className="order-block">
                <h4>Items in this order</h4>
                <ul className="order-items">
                  {selected.items.map((it) => (
                    <li key={it.dishId}>
                      <img src={dishImage(it.name, '')} alt="" loading="lazy" />
                      <VegMark type={it.vegType} size="sm" />
                      <div className="order-item-info">
                        <strong>{it.name}</strong>
                        <span>
                          {it.quantity} × {rupees(it.unitPrice)}
                          {it.allergens.length > 0
                            ? ` · contains ${it.allergens.map((a) => a.replace('_', ' ')).join(', ')}`
                            : ''}
                        </span>
                      </div>
                      <strong className="order-item-total">{rupees(it.lineTotal)}</strong>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="order-block address-block">
                <h4>
                  <IconMapPin size={15} /> Delivering to
                </h4>
                <div className="address-line">
                  <strong>{selected.address}</strong>
                  <span>
                    {selected.restaurant?.name} → your door · ETA {selected.etaMinutes} min
                  </span>
                </div>
              </div>
            </div>

            <div className="order-col">
              <div className="order-block bill-block">
                <h4>Bill summary</h4>
                <div className="bill-row">
                  <span>Subtotal</span>
                  <span>{rupees(selected.subtotal)}</span>
                </div>
                <div className="bill-row">
                  <span>Delivery fee</span>
                  <span>{rupees(selected.deliveryFee)}</span>
                </div>
                <div className="bill-row">
                  <span>Taxes &amp; charges</span>
                  <span>{rupees(selected.taxes)}</span>
                </div>
                <div className="bill-row bill-grand">
                  <span>Total paid</span>
                  <span>{rupees(selected.total)}</span>
                </div>
                <div className="bill-safe">
                  <IconShield size={13} /> Re-checked against your diet &amp; allergens at placement
                </div>
              </div>

              <div className="order-block">
                <h4>Timeline</h4>
                <ul className="timeline">
                  {[...selected.timeline].reverse().map((e, i) => (
                    <li key={`${e.status}-${i}`}>
                      <span className="tl-dot" aria-hidden="true">
                        <StatusIcon status={e.status} size={15} />
                      </span>
                      <div className="tl-main">
                        <strong>{STATUS_LABELS[e.status] ?? e.status.replace(/_/g, ' ')}</strong>
                        <span>{clockTime(e.at)}</span>
                        {e.note && <small>{e.note}</small>}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              {selected.canCancel && (
                <div className="cancel-zone">
                  {cancelAsk ? (
                    <div className="cancel-confirm">
                      <span>Cancel this order? This can&apos;t be undone.</span>
                      <div className="cancel-confirm-actions">
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => void handleCancel()}
                          disabled={cancelling}
                        >
                          {cancelling ? <Spinner label="Cancelling…" /> : 'Yes, cancel order'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost-dark btn-sm"
                          onClick={() => setCancelAsk(false)}
                          disabled={cancelling}
                        >
                          Keep order
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-danger-soft btn-block"
                      onClick={() => setCancelAsk(true)}
                    >
                      Cancel order
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </article>

        <aside className="orders-side">
          <div className="orders-side-head">
            <h3>Order history</h3>
            <span className="muted-small">Updates live via SSE</span>
          </div>
          <ul className="orders-list">
            {orders.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  className={`order-item-btn ${o.id === selected.id ? 'selected' : ''}`}
                  onClick={() => {
                    setSelectedId(o.id);
                    setCancelAsk(false);
                  }}
                >
                  <img src={orderImage(o.restaurant?.id ?? o.id)} alt="" loading="lazy" />
                  <span className="oib-main">
                    <strong>{o.restaurant?.name ?? 'Twiggy kitchen'}</strong>
                    <small>
                      {o.id} · {timeAgo(o.placedAt)}
                    </small>
                    <span className={`status-text st-${o.status.toLowerCase()}`}>
                      <StatusIcon status={o.status} size={12} /> {STATUS_LABELS[o.status] ?? o.status}
                    </span>
                  </span>
                  <span className="oib-right">
                    <strong>{rupees(o.total)}</strong>
                    <IconArrowRight size={14} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-soft btn-block" onClick={onBrowse}>
            Order something else <IconArrowRight size={15} />
          </button>
        </aside>
      </div>
    </div>
  );
}
