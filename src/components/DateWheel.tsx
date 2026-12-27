import React, { useState } from 'react';
import { Send, Shuffle } from 'lucide-react';
import { computeWheelSpin, pickRandomIndex } from '../shared/sweetRules';

interface DateWheelProps {
  options: string[];
  onSendToChat?: (idea: string) => void;
}

const SLICE_COLORS = ['#ff7aa8', '#8b6cff', '#ffd37a', '#64d8b5', '#f26ca7', '#a682ff', '#ffad7a', '#78c6f7'];

function describeSlice(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x1 = cx + r * Math.cos(rad(startDeg));
  const y1 = cy + r * Math.sin(rad(startDeg));
  const x2 = cx + r * Math.cos(rad(endDeg));
  const y2 = cy + r * Math.sin(rad(endDeg));
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
}

export const DateWheel: React.FC<DateWheelProps> = ({ options, onSendToChat }) => {
  const items = options.slice(0, 8);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winnerIdx, setWinnerIdx] = useState<number | null>(null);

  const sliceAngle = items.length > 0 ? 360 / items.length : 360;

  const spin = () => {
    if (spinning || items.length === 0) return;
    const pick = pickRandomIndex(items.length, winnerIdx ?? -1);
    const { nextRotationDeg, selectedIndex } = computeWheelSpin(items.length, pick, rotation, 5);
    setSpinning(true);
    setRotation(nextRotationDeg);
    window.setTimeout(() => {
      setWinnerIdx(selectedIndex);
      setSpinning(false);
    }, 3200);
  };

  const winnerText = winnerIdx !== null ? items[winnerIdx] : null;

  return (
    <div className="tl-glass rounded-3xl p-6 space-y-5">
      <div className="text-center">
        <p className="text-xs font-semibold text-[var(--tl-gold)]">Date Night Roulette</p>
        <h3 className="font-display text-xl font-semibold">Spin Our Next Date</h3>
      </div>

      <div className="relative mx-auto flex h-64 w-64 items-center justify-center sm:h-72 sm:w-72">
        {/* Top Pointer */}
        <div
          aria-hidden="true"
          className="absolute -top-2 left-1/2 z-10 h-0 w-0 -translate-x-1/2 border-l-[10px] border-r-[10px] border-t-[18px] border-l-transparent border-r-transparent border-t-[#ffd37a] drop-shadow"
        />

        <svg
          viewBox="0 0 240 240"
          className="h-full w-full drop-shadow-xl"
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: spinning ? 'transform 3.1s cubic-bezier(0.14, 0.85, 0.22, 1)' : 'none',
          }}
        >
          {items.map((label, idx) => {
            const start = idx * sliceAngle;
            const end = (idx + 1) * sliceAngle;
            const mid = start + sliceAngle / 2;
            const rad = ((mid - 90) * Math.PI) / 180;
            const tx = 120 + 66 * Math.cos(rad);
            const ty = 120 + 66 * Math.sin(rad);
            const short = label.length > 15 ? `${label.slice(0, 14)}…` : label;
            return (
              <g key={`${idx}-${label}`}>
                <path
                  d={describeSlice(120, 120, 114, start, end)}
                  fill={SLICE_COLORS[idx % SLICE_COLORS.length]}
                  stroke="#1c0b2e"
                  strokeWidth="2"
                />
                <text
                  x={tx}
                  y={ty}
                  fill="#1a0a2c"
                  fontSize="8.5"
                  fontWeight="800"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={`rotate(${mid + 90}, ${tx}, ${ty})`}
                >
                  {short}
                </text>
              </g>
            );
          })}
          <circle cx="120" cy="120" r="18" fill="#1c0b2e" stroke="#ffd37a" strokeWidth="2.5" />
          <text x="120" y="121" fill="#ff7aa8" fontSize="14" textAnchor="middle" dominantBaseline="middle">♥</text>
        </svg>
      </div>

      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          disabled={spinning || items.length === 0}
          onClick={spin}
          className="tl-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-6 text-xs sm:text-sm"
        >
          <Shuffle className="h-4 w-4" />
          {spinning ? 'Spinning…' : 'Spin the wheel'}
        </button>

        {winnerText && !spinning && (
          <div className="tl-flip-in w-full rounded-2xl border border-[#8cf5d2]/45 bg-[#8cf5d2]/10 p-4 text-center space-y-2.5">
            <p className="text-xs font-semibold text-[#8cf5d2]">Tonight’s winner</p>
            <p className="font-display text-lg font-semibold">{winnerText}</p>
            {onSendToChat && (
              <button
                type="button"
                onClick={() => onSendToChat(`The Date Wheel chose: "${winnerText}" — when are we doing this?`)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-white/10 px-4 text-xs font-bold hover:bg-white/15"
              >
                <Send className="h-3.5 w-3.5" /> Send to chat
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
