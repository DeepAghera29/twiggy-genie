import { useEffect, useState } from 'react';
import { IconArrowRight, IconCheck, IconStar } from './icons';
import { VegMark } from './ui';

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

const COUNT = DISHES.length;

/**
 * Horizontal dish showcase that advances one card every 3 seconds.
 * The track renders the list twice so the loop resets invisibly; hover, focus
 * and touch pause the timer, and reduced-motion users get manual controls only.
 */
export default function DishCarousel() {
  const [index, setIndex] = useState(0);
  const [snap, setSnap] = useState(false);
  const [paused, setPaused] = useState(false);
  const slides = [...DISHES, ...DISHES];

  useEffect(() => {
    if (paused) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (reduce?.matches) return;
    const id = window.setInterval(() => setIndex((i) => i + 1), 3000);
    return () => window.clearInterval(id);
  }, [paused]);

  // Once the track reaches the duplicated half, jump back to the real first slide.
  useEffect(() => {
    if (index < COUNT) return;
    const id = window.setTimeout(() => {
      setSnap(true);
      setIndex((i) => i - COUNT);
    }, 660);
    return () => window.clearTimeout(id);
  }, [index]);

  // Re-enable the slide transition after the invisible snap paints.
  useEffect(() => {
    if (!snap) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setSnap(false));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [snap]);

  const next = () => setIndex((i) => i + 1);
  const prev = () => setIndex((i) => (i <= 0 ? COUNT - 1 : i - 1));
  const active = ((index % COUNT) + COUNT) % COUNT;

  return (
    <div
      className="ls-dish-carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
    >
      <div className="ls-dish-viewport">
        <div
          className={`ls-dish-track${snap ? ' snap' : ''}`}
          style={{ ['--i' as string]: index }}
        >
          {slides.map((d, i) => (
            <article key={`${d.name}-${i}`} className="ls-dish">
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
      </div>

      <div className="ls-dish-controls">
        <div className="ls-dish-dots" aria-label="Choose a dish">
          {DISHES.map((d, i) => (
            <button
              key={d.name}
              type="button"
              className={`ls-dish-dot${active === i ? ' active' : ''}`}
              aria-label={`Show ${d.name}`}
              aria-current={active === i ? 'true' : undefined}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
        <div className="ls-dish-arrows">
          <button type="button" className="ls-dish-arrow prev" onClick={prev} aria-label="Previous dish">
            <IconArrowRight size={16} />
          </button>
          <button type="button" className="ls-dish-arrow" onClick={next} aria-label="Next dish">
            <IconArrowRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
