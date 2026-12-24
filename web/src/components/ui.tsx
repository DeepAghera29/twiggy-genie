import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Notice } from '../types';
import { IconAlert, IconCheckCircle, IconFlame, IconSparkles, IconX } from './icons';

export function VegMark({ type, size = 'md' }: { type: string; size?: 'sm' | 'md' }) {
  const label = type === 'veg' ? 'Vegetarian' : type === 'egg' ? 'Contains egg' : 'Non-vegetarian';
  return (
    <span className={`veg-mark ${type} ${size}`} title={label} aria-label={label} role="img">
      <i />
    </span>
  );
}

export function SpiceMeter({ level }: { level: number }) {
  if (!level) {
    return <span className="spice-meter none">No heat</span>;
  }
  const label = level <= 2 ? 'Mild' : level === 3 ? 'Medium' : 'Spicy';
  return (
    <span className={`spice-meter lvl-${level}`} title={`Spice level ${level}/5`}>
      {Array.from({ length: level }).map((_, i) => (
        <IconFlame key={i} size={12} />
      ))}
      <span>{label}</span>
    </span>
  );
}

export function AllergenChips({ allergens }: { allergens: string[] }) {
  if (!allergens.length) return null;
  return (
    <span className="allergen-chips">
      {allergens.map((a) => (
        <span key={a} className="allergen-chip">
          {a.replace('_', ' ')}
        </span>
      ))}
    </span>
  );
}

/** Full-screen overlay used by modals and the cart drawer. Closes on Escape and locks body scroll. */
export function Overlay({
  children,
  onClose,
  className = '',
  label,
}: {
  children: ReactNode;
  onClose: () => void;
  className?: string;
  label?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  // Portaled to <body> so overlays always sit above the sticky nav and any
  // animated ancestor's stacking context.
  return createPortal(
    <div
      className={`overlay ${className}`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

export function CloseButton({ onClick, label = 'Close' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="icon-round" onClick={onClick} aria-label={label} title={label}>
      <IconX size={18} />
    </button>
  );
}

export function Toasts({ items, onDismiss }: { items: Notice[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toasts" aria-live="polite">
      {items.map((n) => (
        <div key={n.id} className={`toast toast-${n.tone ?? 'info'}`} role="status">
          <span className="toast-ico" aria-hidden="true">
            {n.tone === 'error' ? (
              <IconAlert size={18} />
            ) : n.tone === 'success' ? (
              <IconCheckCircle size={18} />
            ) : (
              <IconSparkles size={18} />
            )}
          </span>
          <span className="toast-text">{n.text}</span>
          <button type="button" className="toast-x" onClick={() => onDismiss(n.id)} aria-label="Dismiss">
            <IconX size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="spinner-wrap" role="status">
      <span className="spinner" aria-hidden="true" />
      {label && <span>{label}</span>}
    </span>
  );
}

/** Decorative Genie orb used in chat and the landing scene copy. */
export function GenieOrb({ size = 40 }: { size?: number }) {
  return (
    <span className="genie-orb" style={{ width: size, height: size }} aria-hidden="true">
      <span className="genie-orb-glow" />
      <span className="genie-orb-face" style={{ width: size * 0.5, height: size * 0.5 }}>
        <IconSparkles size={size * 0.5} />
      </span>
    </span>
  );
}
