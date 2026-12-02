import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/**
 * One shared "ribbon" behind the active sidebar link that flows to the new
 * link on navigation, with a football rolling along its edge.
 *
 * The edge facing the travel direction leads on a stiff spring and the
 * trailing edge follows on a softer one, so the ribbon stretches across the
 * links in between and settles with a small squash. The ball hops like the
 * Alpha FC nav ball: it jumps a little above the old link, drops in one arc
 * onto the new one, squashes on landing and makes one tiny rebound.
 *
 * Positions are measured from the DOM (`[data-nav-path]` inside `navRef`)
 * and re-synced on resize, scroll and nav content changes.
 */

const BALL_R = 11; // px, radius of the drawn ball
const BALL_GUTTER = 48; // px, right padding of the active link (pr-12)

export function FootballGlyph({ className }: { className?: string }) {
  // Classic truncated-icosahedron look: centre pentagon, five cut pentagons
  // on the rim, seams between them.
  const pent = (cx: number, cy: number, r: number, rot = -90) =>
    Array.from({ length: 5 }, (_, i) => {
      const a = ((rot + i * 72) * Math.PI) / 180;
      return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
    }).join(" ");
  const rim = Array.from({ length: 5 }, (_, i) => {
    const a = ((-90 + 36 + i * 72) * Math.PI) / 180;
    return { x: 12 + 10.9 * Math.cos(a), y: 12 + 10.9 * Math.sin(a), rot: -90 + 36 + i * 72 };
  });
  const inner = Array.from({ length: 5 }, (_, i) => {
    const a = ((-90 + i * 72) * Math.PI) / 180;
    return { x: 12 + 3.4 * Math.cos(a), y: 12 + 3.4 * Math.sin(a) };
  });
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="nbr-shade" cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#e8edf5" />
          <stop offset="100%" stopColor="#aab4c4" />
        </radialGradient>
        <clipPath id="nbr-clip">
          <circle cx="12" cy="12" r="11" />
        </clipPath>
      </defs>
      <circle cx="12" cy="12" r="11" fill="url(#nbr-shade)" />
      <g clipPath="url(#nbr-clip)" fill="#0f172a" stroke="#0f172a" strokeWidth="0.6" strokeLinejoin="round">
        <polygon points={pent(12, 12, 3.4)} />
        {rim.map((p, i) => (
          <polygon key={i} points={pent(p.x, p.y, 3.3, p.rot + 180)} />
        ))}
        <g fill="none" strokeWidth="0.7" stroke="#334155">
          {inner.map((p, i) => {
            const a = ((-90 + i * 72) * Math.PI) / 180;
            const mx = 12 + 6.6 * Math.cos(a);
            const my = 12 + 6.6 * Math.sin(a);
            const l = rim[(i + 4) % 5];
            const r = rim[i];
            return (
              <path
                key={i}
                d={`M${p.x} ${p.y}L${mx} ${my}M${mx} ${my}L${(mx + l.x) / 2 + (l.x - mx) * 0.12} ${(my + l.y) / 2 + (l.y - my) * 0.12}M${mx} ${my}L${(mx + r.x) / 2 + (r.x - mx) * 0.12} ${(my + r.y) / 2 + (r.y - my) * 0.12}`}
              />
            );
          })}
        </g>
      </g>
      <circle cx="12" cy="12" r="11" fill="none" stroke="#0f172a" strokeOpacity=".35" strokeWidth=".8" />
      <ellipse cx="8.6" cy="7.4" rx="3.2" ry="1.8" fill="#fff" opacity=".55" transform="rotate(-30 8.6 7.4)" />
    </svg>
  );
}

type Props = {
  navRef: RefObject<HTMLElement | null>;
  activeKey: string | null;
};

type Trip = {
  y0: number;
  vy0: number;
  g: number;
  Tf: number;
  toY: number;
  vReb: number;
  tReb: number;
  total: number;
  H: number;
  t: number;
  landed: boolean;
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Plan the ball's hop from `y` (ball centre, nav-content px, y down) onto the
 * link centred at `toY`, the same way the Alpha FC side nav does it:
 *  1. lift-off: a short jump a little above the higher of the two links,
 *  2. one accelerating drop straight onto the new link,
 *  3. a single tiny rebound in place.
 * Gravity is solved so the flight takes 0.42–0.72 s depending on distance.
 * Mid-air interrupts keep the current vertical speed; if the new link is
 * above and the current arc would not clear it, the ball gets a fresh kick.
 */
function planTrip(y: number, vy: number, airborne: boolean, toY: number): Trip {
  const D = Math.abs(toY - y);
  const H = clamp(11 + D * 0.016, 11, 18);
  const T = clamp(0.42 + D / 1100, 0.42, 0.72);
  const apexRest = Math.min(y, toY) - H;
  const Hr = y - apexRest;
  const Hf = toY - apexRest;
  const g = Math.pow((Math.sqrt(2 * Hr) + Math.sqrt(2 * Hf)) / T, 2);

  let vy0: number;
  if (!airborne) {
    vy0 = -Math.sqrt(2 * g * Hr);
  } else {
    vy0 = vy;
    if (toY < y) {
      const need = toY - H;
      const natural = vy0 < 0 ? y - (vy0 * vy0) / (2 * g) : y;
      if (natural > need) vy0 = -Math.sqrt(2 * g * (y - need));
    }
  }
  const t1 = vy0 < 0 ? -vy0 / g : 0;
  const ya = vy0 < 0 ? y - (vy0 * vy0) / (2 * g) : y;
  const vApex = vy0 < 0 ? 0 : vy0;
  const fall = Math.max(0, toY - ya);
  const t2 = (-vApex + Math.sqrt(vApex * vApex + 2 * g * fall)) / g;
  const Tf = Math.max(0.05, t1 + t2);
  const vReb = Math.sqrt(2 * g * 2.5);
  const tReb = (2 * vReb) / g;
  return { y0: y, vy0, g, Tf, toY, vReb, tReb, total: Tf + tReb, H, t: 0, landed: false };
}

function sampleTrip(P: Trip, t: number) {
  const tt = clamp(t, 0, P.total);
  if (tt < P.Tf) {
    return { y: P.y0 + P.vy0 * tt + 0.5 * P.g * tt * tt, vy: P.vy0 + P.g * tt, air: true };
  }
  const lt = tt - P.Tf;
  const hs = lt < P.tReb ? Math.max(0, P.vReb * lt - 0.5 * P.g * lt * lt) : 0;
  return { y: P.toY - hs, vy: lt < P.tReb ? -(P.vReb - P.g * lt) : 0, air: false };
}

export function NavBallRibbon({ navRef, activeKey }: Props) {
  const ribbonRef = useRef<HTMLDivElement>(null);
  const ballRef = useRef<HTMLDivElement>(null);
  const spinRef = useRef<HTMLDivElement>(null);
  const trailRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);

  // Latest active key for code running inside an older render's rAF loop.
  const keyRef = useRef(activeKey);
  keyRef.current = activeKey;

  const s = useRef({
    top: 0,
    bot: 0,
    vTop: 0,
    vBot: 0,
    tTop: 0,
    tBot: 0,
    angle: 0,
    // ball centre (nav-content px) and its vertical speed
    by: 0,
    bvy: 0,
    air: false,
    trip: null as Trip | null,
    dir: 1,
    left: 16,
    width: 0,
    visible: false,
    placed: false,
    raf: 0,
    last: 0,
  });

  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const paint = (ribbonSpeed: number) => {
    const st = s.current;
    const ribbon = ribbonRef.current;
    const ball = ballRef.current;
    if (!ribbon || !ball) return;
    const h = Math.max(8, st.bot - st.top);
    ribbon.style.transform = `translateY(${st.top}px)`;
    ribbon.style.height = `${h}px`;
    ribbon.style.left = `${st.left}px`;
    ribbon.style.width = `${st.width}px`;
    ribbon.style.opacity = st.visible ? "1" : "0";
    ribbon.dataset.moving = ribbonSpeed > 40 ? "1" : "0";

    // Ball sits centred in the active link's right gutter (its pr-12 area).
    ball.style.left = `${st.left + st.width - BALL_GUTTER / 2 - BALL_R}px`;
    ball.style.transform = `translateY(${st.by - BALL_R}px)`;
    ball.style.opacity = st.visible ? "1" : "0";
    if (spinRef.current) spinRef.current.style.transform = `rotate(${st.angle}deg)`;
    // Shadow stays on the floor: it shrinks and fades while the ball is up.
    if (shadowRef.current) {
      const trip = st.trip;
      const floor = trip ? (st.air ? Math.max(st.by, Math.min(trip.y0, trip.toY)) : trip.toY) : st.by;
      const lift = trip ? clamp((floor - st.by) / (trip.H + 6), 0, 1) : 0;
      shadowRef.current.style.opacity = String(1 - 0.75 * lift);
      shadowRef.current.style.transform = `translateY(${floor - st.by}px) scale(${1 - 0.45 * lift})`;
    }
    if (trailRef.current) {
      const k = st.air ? Math.min(1, Math.abs(st.bvy) / 900) : 0;
      trailRef.current.style.opacity = String(k);
      trailRef.current.style.height = `${8 + k * 46}px`;
      trailRef.current.style.transform =
        st.bvy > 0 ? "translate(-50%, -100%)" : "translate(-50%, 0) rotate(180deg)";
    }
  };

  const centre = () => (s.current.tTop + s.current.tBot) / 2;

  const startTrip = () => {
    const st = s.current;
    st.trip = planTrip(st.by, st.bvy, st.air, centre());
    st.air = true;
    ballRef.current?.classList.remove("nbr-land");
  };

  const step = (now: number) => {
    const st = s.current;
    const dt = Math.min(0.032, (now - st.last) / 1000 || 0.016);
    st.last = now;
    const lead = { k: 300, c: 2 * Math.sqrt(300) * 0.8 };
    const trail = { k: 95, c: 2 * Math.sqrt(95) * 0.92 };
    const topSp = st.dir < 0 ? lead : trail;
    const botSp = st.dir > 0 ? lead : trail;
    const aTop = -topSp.k * (st.top - st.tTop) - topSp.c * st.vTop;
    const aBot = -botSp.k * (st.bot - st.tBot) - botSp.c * st.vBot;
    st.vTop += aTop * dt;
    st.vBot += aBot * dt;
    st.top += st.vTop * dt;
    st.bot += st.vBot * dt;
    const speed = Math.max(Math.abs(st.vTop), Math.abs(st.vBot));
    const ribbonDone =
      Math.abs(st.top - st.tTop) < 0.3 &&
      Math.abs(st.bot - st.tBot) < 0.3 &&
      speed < 4;
    if (ribbonDone) {
      st.top = st.tTop;
      st.bot = st.tBot;
      st.vTop = st.vBot = 0;
    }

    // ---- ball: ballistic hop onto the new link ----
    const trip = st.trip;
    if (trip) {
      trip.t += dt;
      const p = sampleTrip(trip, trip.t);
      const dy = p.y - st.by;
      // steady spin in the air, direction of travel
      if (p.air) st.angle += (Math.abs(dy) / BALL_R) * (180 / Math.PI) * st.dir;
      st.by = p.y;
      st.bvy = p.vy;
      st.air = p.air;
      if (!trip.landed && trip.t >= trip.Tf) {
        trip.landed = true;
        const ball = ballRef.current;
        if (ball) {
          ball.classList.remove("nbr-land");
          void ball.offsetWidth;
          ball.classList.add("nbr-land");
        }
      }
      if (trip.t >= trip.total) {
        st.by = trip.toY;
        st.bvy = 0;
        st.air = false;
        st.trip = null;
      }
    }

    paint(ribbonDone ? 0 : speed);
    if (ribbonDone && !st.trip) {
      st.raf = 0;
      // Settle check: re-measure the active link once the hop is over and
      // snap to it, so nothing that moved during the flight (fonts, labels,
      // sidebar width, scrollbar) can leave the ball off-centre.
      settle();
      return;
    }
    st.raf = requestAnimationFrame(step);
  };

  const measure = () => {
    const nav = navRef.current;
    const key = keyRef.current;
    if (!nav || !key) return null;
    const el = nav.querySelector<HTMLElement>(`[data-nav-path="${CSS.escape(key)}"]`);
    if (!el || el.offsetParent === null) return null;
    // Layout box relative to the nav's padding box. offsetTop/offsetLeft
    // ignore transforms (whileTap scale, hover x), unlike getBoundingClientRect.
    let top = 0;
    let left = 0;
    let n: HTMLElement | null = el;
    while (n && n !== nav) {
      top += n.offsetTop;
      left += n.offsetLeft;
      n = n.offsetParent as HTMLElement | null;
    }
    if (n !== nav) {
      const navBox = nav.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      top = box.top - navBox.top + nav.scrollTop - nav.clientTop;
      left = box.left - navBox.left - nav.clientLeft;
    }
    return { top, bot: top + el.offsetHeight, left, width: el.offsetWidth };
  };

  const settle = () => {
    const st = s.current;
    const m = measure();
    if (!m || !st.visible) return;
    st.left = m.left;
    st.width = m.width;
    st.top = st.tTop = m.top;
    st.bot = st.tBot = m.bot;
    st.by = (m.top + m.bot) / 2;
    st.bvy = 0;
    paint(0);
  };

  const sync = (animate: boolean) => {
    const st = s.current;
    const m = measure();
    if (!m) {
      st.visible = false;
      paint(0);
      return;
    }
    const wasVisible = st.visible;
    st.visible = true;
    st.width = m.width;
    st.left = m.left;
    const flying = st.raf !== 0;
    if (!st.placed || reduced || !wasVisible || (!animate && !flying)) {
      st.placed = true;
      st.top = st.tTop = m.top;
      st.bot = st.tBot = m.bot;
      st.vTop = st.vBot = 0;
      st.by = (m.top + m.bot) / 2;
      st.bvy = 0;
      st.air = false;
      st.trip = null;
      if (reduced && ribbonRef.current) ribbonRef.current.style.transition = "transform .16s, height .16s";
      paint(0);
      return;
    }
    if (Math.abs(m.top - st.tTop) < 0.5 && Math.abs(m.bot - st.tBot) < 0.5) return;
    if (animate) st.dir = m.top > st.tTop ? 1 : -1;
    st.tTop = m.top;
    st.tBot = m.bot;
    startTrip();
    if (!st.raf) {
      st.last = performance.now();
      st.raf = requestAnimationFrame(step);
    }
  };

  // Route change: fly.
  useLayoutEffect(() => {
    sync(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);

  // Layout changes (resize, fonts, language, items appear): jump.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const again = () => sync(false);
    const ro = new ResizeObserver(again);
    ro.observe(nav);
    const mo = new MutationObserver(again);
    mo.observe(nav, { childList: true, subtree: true, characterData: true });
    window.addEventListener("resize", again);
    document.fonts?.ready.then(again).catch(() => {});
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", again);
      // Don't cancel the flight here: this effect re-runs on every route
      // change, right after the layout effect above has started the hop.
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);

  // Unmount: stop the animation loop.
  useEffect(() => {
    const st = s.current;
    return () => {
      cancelAnimationFrame(st.raf);
      st.raf = 0;
    };
  }, []);

  return (
    <>
      <div ref={ribbonRef} className="nbr-ribbon" aria-hidden="true" />
      <div ref={ballRef} className="nbr-ball" aria-hidden="true">
        <div ref={trailRef} className="nbr-trail" />
        <div ref={shadowRef} className="nbr-shadow" />
        <div ref={spinRef} className="nbr-spin">
          <FootballGlyph className="nbr-glyph" />
        </div>
      </div>
    </>
  );
}
