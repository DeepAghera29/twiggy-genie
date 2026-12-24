import { useRef } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { IconBike, IconBolt, IconShield, IconSparkles, IconStar } from './icons';

/**
 * The 3D hero scene: a layered food "platter" with floating glass cards.
 * It tilts with the pointer (CSS variables --rx/--ry) and every layer floats
 * independently, giving depth without any 3D library or WebGL payload.
 */
export default function FoodScene({ variant }: { variant: 'landing' | 'discover' }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const max = variant === 'landing' ? 9 : 7;

  const onMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--ry', (px * max).toFixed(2));
    el.style.setProperty('--rx', (-py * max).toFixed(2));
    el.style.setProperty('--mx', `${(50 + px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(50 + py * 100).toFixed(1)}%`);
  };

  const onLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--ry', '0');
    el.style.setProperty('--rx', '0');
  };

  return (
    <div
      ref={ref}
      className={`scene scene-${variant}`}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      aria-label="Genie finds a safe biryani dinner and tracks the order live"
      role="img"
    >
      <span className="scene-glow g1" aria-hidden="true" />
      <span className="scene-glow g2" aria-hidden="true" />
      <span className="scene-glow g3" aria-hidden="true" />

      <div className="scene-plane">
        <div className="scene-disc">
          <span className="scene-conic" aria-hidden="true" />
          <span className="scene-ring ring-a" aria-hidden="true" />
          <span className="scene-ring ring-b" aria-hidden="true" />
          <div className="plate">
            <img src="/img/biryani-1.jpg" alt="" draggable={false} />
            <span className="plate-gloss" aria-hidden="true" />
          </div>
          <span className="orbit-dot od1" aria-hidden="true">
            <img src="/img/south-2.jpg" alt="" draggable={false} />
          </span>
          <span className="orbit-dot od2" aria-hidden="true">
            <img src="/img/paneer-2.jpg" alt="" draggable={false} />
          </span>
          <span className="orbit-dot od3" aria-hidden="true">
            <img src="/img/dessert-3.jpg" alt="" draggable={false} />
          </span>
        </div>

        <div className="float-card fc-rating">
          <span className="fc-ico gold">
            <IconStar size={14} />
          </span>
          <div>
            <strong>
              4.6 <small>avg rating</small>
            </strong>
            <span>120+ places near you</span>
          </div>
        </div>

        <div className="float-card fc-genie">
          <span className="genie-mini" aria-hidden="true">
            <IconSparkles size={16} />
          </span>
          <div>
            <span className="fc-kicker">Genie</span>
            <p>“Found a spicy, peanut-free dinner under ₹300.”</p>
            <span className="fc-meta">
              <i className="fc-live" /> 4 MCP tool calls · 25 ms
            </span>
          </div>
        </div>

        <div className="float-card fc-dish">
          <img src="/img/paneer-2.jpg" alt="" draggable={false} />
          <div>
            <span className="fc-kicker">Genie-safe pick</span>
            <strong>Paneer Tikka</strong>
            <span className="fc-meta">₹249 · 22 min</span>
          </div>
        </div>

        <div className="float-card fc-order">
          <span className="fc-ico orange" aria-hidden="true">
            <IconBike size={18} />
          </span>
          <div className="fc-order-text">
            <strong>Out for delivery</strong>
            <span>TWG-8K2QX · arriving in 12 min</span>
          </div>
          <div className="fc-progress">
            <i />
          </div>
        </div>

        <span className="float-chip fc-chip-a">
          <IconShield size={13} aria-hidden="true" /> 0 allergen slips
        </span>
        <span className="float-chip fc-chip-b">
          <IconBolt size={13} aria-hidden="true" /> Guardrails in code
        </span>
      </div>

      <span className="spark s1" aria-hidden="true">
        <IconSparkles size={20} />
      </span>
      <span className="spark s2" aria-hidden="true">
        <IconSparkles size={14} />
      </span>
      <span className="spark s3" aria-hidden="true">
        <IconSparkles size={16} />
      </span>
      <span className="spark s4" aria-hidden="true">
        <IconSparkles size={13} />
      </span>
    </div>
  );
}
