import { useEffect, useState } from 'react';
import type { Cart, PreviewState, User } from '../types';
import { rupees } from '../lib/api';
import { dishImage, restaurantImage } from '../lib/visuals';
import {
  IconAlert,
  IconArrowRight,
  IconBag,
  IconBike,
  IconCheck,
  IconLock,
  IconShield,
  IconSparkles,
  IconTrash,
} from './icons';
import { CloseButton, Overlay, Spinner, VegMark } from './ui';

export default function CartDrawer({
  open,
  onClose,
  user,
  cart,
  preview,
  pending,
  chatBusy,
  restBusy,
  onQty,
  onClear,
  onPreview,
  onPlace,
  onCancelPreview,
  onChatConfirm,
  onChatDecline,
  onBrowse,
  onAskGenie,
}: {
  open: boolean;
  onClose: () => void;
  user: User;
  cart: Cart;
  preview: PreviewState | null;
  pending: string | null;
  chatBusy: boolean;
  restBusy: boolean;
  onQty: (dishId: string, quantity: number) => Promise<void>;
  onClear: () => void;
  onPreview: () => void;
  onPlace: () => void;
  onCancelPreview: () => void;
  onChatConfirm: () => void;
  onChatDecline: () => void;
  onBrowse: () => void;
  onAskGenie: () => void;
}) {
  const [extraOk, setExtraOk] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setExtraOk(false);
  }, [preview?.confirmation_id]);

  useEffect(() => {
    if (!open) setConfirmClear(false);
  }, [open]);

  if (!open) return null;

  const cuisine = cart.restaurant?.cuisine ?? '';
  const chatConfirm =
    preview && preview.source === 'chat' && (pending === 'confirm_order' || pending === 'extra_confirm');
  const chatWaiting = preview && preview.source === 'chat' && !chatConfirm;
  const restPreview = preview && preview.source === 'rest' ? preview : null;
  const busy = restBusy || chatBusy;

  return (
    <Overlay onClose={onClose} className="overlay-drawer" label="Your cart">
      <aside className="cart-drawer">
        <header className="drawer-head">
          <div>
            <span className="kicker">Checkout</span>
            <h2>
              Your cart{' '}
              {cart.itemCount > 0 && <span className="count-pill">{cart.itemCount}</span>}
            </h2>
          </div>
          <CloseButton onClick={onClose} label="Close cart" />
        </header>

        {cart.items.length === 0 ? (
          <div className="drawer-empty">
            <span className="empty-emoji">
              <IconBag size={38} />
            </span>
            <h3>Your cart is feeling light</h3>
            <p>
              Add a safe dish from {user.city}&apos;s kitchens, or let Genie pick something that fits your
              diet, allergies and budget.
            </p>
            <div className="empty-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onClose();
                  onBrowse();
                }}
              >
                Explore restaurants
              </button>
              <button
                type="button"
                className="btn btn-ghost-dark"
                onClick={() => {
                  onClose();
                  onAskGenie();
                }}
              >
                <IconSparkles size={15} /> Ask Genie
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="drawer-scroll">
              {cart.restaurant && (
                <div className="drawer-rest">
                  <img src={restaurantImage(cuisine, cart.restaurant.id)} alt="" />
                  <div className="drawer-rest-info">
                    <strong>{cart.restaurant.name}</strong>
                    <span>
                      {cuisine} · {cart.restaurant.city}
                      {cart.etaMinutes !== null ? ` · ~${cart.etaMinutes} min` : ''}
                    </span>
                  </div>
                  {confirmClear ? (
                    <span className="clear-confirm">
                      <button
                        type="button"
                        className="link-btn danger"
                        onClick={() => {
                          setConfirmClear(false);
                          onClear();
                        }}
                      >
                        Yes, clear
                      </button>
                      <button type="button" className="link-btn" onClick={() => setConfirmClear(false)}>
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="icon-round subtle"
                      onClick={() => setConfirmClear(true)}
                      title="Clear cart"
                      aria-label="Clear cart"
                      disabled={busy}
                    >
                      <IconTrash size={16} />
                    </button>
                  )}
                </div>
              )}

              <ul className="drawer-items">
                {cart.items.map((item) => (
                  <li key={item.dishId} className="drawer-item">
                    <img
                      className="drawer-item-img"
                      src={dishImage(item.name, cuisine)}
                      alt=""
                      loading="lazy"
                    />
                    <div className="drawer-item-main">
                      <div className="drawer-item-name">
                        <VegMark type={item.vegType} size="sm" />
                        <strong>{item.name}</strong>
                      </div>
                      <div className="drawer-item-meta">
                        {rupees(item.unitPrice)} each · spice {item.spiceLevel}/5
                      </div>
                      {item.allergens.length > 0 && (
                        <div className="drawer-item-allergens">
                          Contains {item.allergens.map((a) => a.replace('_', ' ')).join(', ')}
                        </div>
                      )}
                      <div className="drawer-item-row">
                        <div className="qty">
                          <button
                            type="button"
                            aria-label={`Remove one ${item.name}`}
                            onClick={() => void onQty(item.dishId, item.quantity - 1)}
                            disabled={busy}
                          >
                            −
                          </button>
                          <span>{item.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Add one more ${item.name}`}
                            onClick={() => void onQty(item.dishId, item.quantity + 1)}
                            disabled={busy || item.quantity >= 50}
                          >
                            +
                          </button>
                        </div>
                        <strong className="drawer-item-total">{rupees(item.lineTotal)}</strong>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>

              {cart.warnings.length > 0 && (
                <ul className="cart-warnings">
                  {cart.warnings.map((w) => (
                    <li key={w}>
                      <IconAlert size={14} />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="bill">
                <div>
                  <span>Subtotal</span>
                  <span>{rupees(cart.subtotal)}</span>
                </div>
                <div>
                  <span>Delivery fee</span>
                  <span>{rupees(cart.deliveryFee)}</span>
                </div>
                <div>
                  <span>Taxes &amp; charges</span>
                  <span>{rupees(cart.taxes)}</span>
                </div>
                <div className="bill-total">
                  <span>To pay</span>
                  <span>{rupees(cart.total)}</span>
                </div>
                {cart.etaMinutes !== null && (
                  <div className="bill-eta">
                    <IconBike size={15} /> Estimated arrival in ~{cart.etaMinutes} min
                  </div>
                )}
              </div>
            </div>

            <footer className="drawer-foot">
              {restPreview && (
                <div className="checkout-panel">
                  <div className="checkout-head">
                    <span className="checkout-ico">
                      <IconLock size={16} />
                    </span>
                    <div>
                      <strong>One-time confirmation ready</strong>
                      <span>
                        Code <code>{restPreview.confirmation_id.slice(0, 14)}…</code> · valid 10 min · bound to
                        this exact cart
                      </span>
                    </div>
                  </div>
                  {restPreview.requires_extra_confirmation && (
                    <div className="extra-confirm">
                      <p>
                        <strong>This order is above ₹2,000.</strong> Please confirm again that you want to
                        place it.
                      </p>
                      <label className="check-confirm">
                        <input
                          type="checkbox"
                          checked={extraOk}
                          onChange={(e) => setExtraOk(e.target.checked)}
                        />
                        <span>
                          Yes, I understand this order totals {rupees(restPreview.cart.total)} and I want to
                          place it.
                        </span>
                      </label>
                    </div>
                  )}
                  <div className="checkout-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-lg btn-grow"
                      onClick={onPlace}
                      disabled={
                        busy || (restPreview.requires_extra_confirmation && !extraOk)
                      }
                    >
                      {restBusy ? (
                        <Spinner label="Placing…" />
                      ) : (
                        <>
                          <IconCheck size={17} />
                          {restPreview.requires_extra_confirmation
                            ? `Yes, place ${rupees(restPreview.cart.total)} order`
                            : 'Place order'}
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost-dark"
                      onClick={onCancelPreview}
                      disabled={busy}
                    >
                      Back
                    </button>
                  </div>
                </div>
              )}

              {chatConfirm && preview && (
                <div className="checkout-panel">
                  <div className="checkout-head">
                    <span className="checkout-ico">
                      <IconSparkles size={16} />
                    </span>
                    <div>
                      <strong>Genie is ready to place your order</strong>
                      <span>
                        {preview.requires_extra_confirmation
                          ? 'Above ₹2,000 — needs your explicit yes.'
                          : 'Say yes and it goes straight to the kitchen.'}
                      </span>
                    </div>
                  </div>
                  <div className="checkout-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-lg btn-grow"
                      onClick={onChatConfirm}
                      disabled={busy}
                    >
                      {chatBusy ? (
                        <Spinner label="Placing…" />
                      ) : (
                        <>
                          <IconCheck size={17} />
                          {preview.requires_extra_confirmation
                            ? 'Yes, confirm above ₹2,000'
                            : 'Confirm & place order'}
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost-dark"
                      onClick={onChatDecline}
                      disabled={busy}
                    >
                      Not yet
                    </button>
                  </div>
                </div>
              )}

              {chatWaiting && (
                <div className="checkout-panel">
                  <div className="checkout-head">
                    <span className="checkout-ico">
                      <IconSparkles size={16} />
                    </span>
                    <div>
                      <strong>Genie is waiting on your answer in chat</strong>
                      <span>Reply in the chat tab to continue this order.</span>
                    </div>
                  </div>
                </div>
              )}

              {!preview && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary btn-lg btn-block"
                    onClick={onPreview}
                    disabled={busy}
                  >
                    {restBusy ? (
                      <Spinner label="Locking in your confirmation…" />
                    ) : (
                      <>
                        Review order &amp; get confirmation <IconArrowRight size={17} />
                      </>
                    )}
                  </button>
                  <p className="drawer-note">
                    <IconShield size={13} /> Nothing is placed yet — we&apos;ll show the final bill and wait
                    for your confirmation.
                  </p>
                </>
              )}
            </footer>
          </>
        )}
      </aside>
    </Overlay>
  );
}
