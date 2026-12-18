import React, { useId } from 'react';

const STARS = [
  { x: 8, y: 12, s: 2, d: 0 },
  { x: 18, y: 28, s: 1.5, d: 1.2 },
  { x: 29, y: 9, s: 2.2, d: 2.4 },
  { x: 43, y: 19, s: 1.6, d: 0.7 },
  { x: 58, y: 11, s: 2.4, d: 1.9 },
  { x: 71, y: 24, s: 1.8, d: 3.1 },
  { x: 84, y: 14, s: 2.1, d: 0.4 },
  { x: 92, y: 31, s: 1.5, d: 2.8 },
  { x: 14, y: 64, s: 1.8, d: 1.5 },
  { x: 36, y: 76, s: 2, d: 3.4 },
  { x: 66, y: 69, s: 1.6, d: 0.9 },
  { x: 88, y: 78, s: 2.2, d: 2.1 },
];

export const AmbientBackdrop: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      <div
        className="tl-drift-1 absolute -left-24 -top-24 h-[460px] w-[460px] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, var(--tl-rose-glow) 0%, transparent 70%)' }}
      />
      <div
        className="tl-drift-2 absolute -right-24 top-1/4 h-[520px] w-[520px] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, var(--tl-violet-glow) 0%, transparent 70%)' }}
      />
      <div
        className="tl-drift-1 absolute bottom-[-140px] left-1/3 h-[440px] w-[440px] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, var(--tl-gold-glow) 0%, transparent 70%)' }}
      />
      <div className="hidden dark:block">
        {STARS.map((star, idx) => (
          <span
            key={idx}
            className="tl-twinkle absolute rounded-full bg-[#fff5e9]"
            style={{
              left: `${star.x}%`,
              top: `${star.y}%`,
              width: `${star.s}px`,
              height: `${star.s}px`,
              animationDelay: `${star.d}s`,
            }}
          />
        ))}
      </div>
    </div>
  );
};

export const TwinlightLogo: React.FC<{ size?: number; animated?: boolean }> = ({
  size = 44,
  animated = true,
}) => {
  const uid = useId();
  const roseId = `tlRose-${uid}`;
  const goldId = `tlGold-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className={animated ? 'tl-heartbeat shrink-0' : 'shrink-0'}
    >
      <defs>
        <radialGradient id={roseId} cx="38%" cy="48%" r="48%">
          <stop offset="0%" stopColor="#ff9ec1" stopOpacity="0.96" />
          <stop offset="56%" stopColor="#ff7aa8" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#ff7aa8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={goldId} cx="62%" cy="48%" r="48%">
          <stop offset="0%" stopColor="#ffe7ad" stopOpacity="0.96" />
          <stop offset="56%" stopColor="#ffd37a" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#ffd37a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="43" cy="60" r="39" fill={`url(#${roseId})`} />
      <circle cx="77" cy="60" r="39" fill={`url(#${goldId})`} />
      <path
        d="M60 80.5C60 80.5 40 67.4 40 53.2C40 46.5 45.2 41.5 51.5 41.5C55.4 41.5 58.6 43.6 60 46.8C61.4 43.6 64.6 41.5 68.5 41.5C74.8 41.5 80 46.5 80 53.2C80 67.4 60 80.5 60 80.5Z"
        fill="#ffffff"
        fillOpacity="0.96"
      />
    </svg>
  );
};

export interface FloatingHeartItem {
  id: string;
  leftPct: number;
  size: number;
  color: string;
  driftX: number;
}

export const FloatingHeartsLayer: React.FC<{ hearts: FloatingHeartItem[] }> = ({ hearts }) => {
  if (hearts.length === 0) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {hearts.map((h) => (
        <span
          key={h.id}
          className="tl-float-heart absolute bottom-10"
          style={
            {
              left: `${h.leftPct}%`,
              '--drift-x': `${h.driftX}px`,
            } as React.CSSProperties
          }
        >
          <svg width={h.size} height={h.size} viewBox="0 0 24 24" fill={h.color}>
            <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
          </svg>
        </span>
      ))}
    </div>
  );
};
