import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Eraser, Trash2, Undo2 } from 'lucide-react';
import type { CanvasPoint, CanvasStroke } from '../shared/types';
import { apiFetch } from '../utils/api';

interface LoveCanvasProps {
  userId: string;
  strokes: CanvasStroke[];
  onStrokesChange: (next: CanvasStroke[]) => void;
  onSavedToMemory?: () => void;
}

const SWATCHES = ['#ff7aa8', '#ffd37a', '#8cf5d2', '#b79aff', '#fdf6fb', '#ff9e7a'];

export const LoveCanvas: React.FC<LoveCanvasProps> = ({
  userId,
  strokes,
  onStrokesChange,
  onSavedToMemory,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const currentPointsRef = useRef<CanvasPoint[]>([]);
  const [color, setColor] = useState(SWATCHES[0]);
  const [size, setSize] = useState(6);
  const [eraser, setEraser] = useState(false);
  const [title, setTitle] = useState('Our Twilight Sketch');
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const renderAll = useCallback((list: CanvasStroke[], activePoints?: CanvasPoint[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#180c2b';
    ctx.fillRect(0, 0, w, h);

    // Subtle twilight constellation dots scattered across the sky backdrop
    ctx.fillStyle = 'rgba(255, 214, 234, 0.22)';
    for (let i = 0; i < 24; i++) {
      const sx = (((i * 53 + 17) % 97) / 97) * w * 0.94 + w * 0.03;
      const sy = (((i * 37 + 11) % 89) / 89) * h * 0.92 + h * 0.04;
      ctx.beginPath();
      ctx.arc(sx, sy, (i % 3) * 0.6 + 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    const drawStroke = (s: { color: string; size: number; eraser?: boolean; points: CanvasPoint[] }) => {
      if (s.points.length === 0) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = s.size;
      ctx.strokeStyle = s.eraser ? '#180c2b' : s.color;
      ctx.beginPath();
      ctx.moveTo(s.points[0].x * w, s.points[0].y * h);
      if (s.points.length === 1) {
        ctx.lineTo(s.points[0].x * w + 0.5, s.points[0].y * h + 0.5);
      } else {
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x * w, s.points[i].y * h);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    for (const stroke of list) drawStroke(stroke);
    if (activePoints && activePoints.length > 0) {
      drawStroke({ color, size, eraser, points: activePoints });
    }
  }, [color, size, eraser]);

  useEffect(() => {
    renderAll(strokes);
  }, [strokes, renderAll]);

  const toNormalized = (e: React.PointerEvent<HTMLCanvasElement>): CanvasPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = toNormalized(e);
    currentPointsRef.current = [pt];
    renderAll(strokes, currentPointsRef.current);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const pt = toNormalized(e);
    currentPointsRef.current.push(pt);
    if (currentPointsRef.current.length > 380) {
      currentPointsRef.current = currentPointsRef.current.slice(-380);
    }
    renderAll(strokes, currentPointsRef.current);
  };

  const finishStroke = async () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const pts = currentPointsRef.current;
    currentPointsRef.current = [];
    if (pts.length === 0) return;

    const stroke: CanvasStroke = {
      id: `stk-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
      userId,
      color,
      size,
      eraser,
      points: pts,
    };
    onStrokesChange([...strokes, stroke]);
    try {
      await apiFetch('/api/sweet/canvas/stroke', {
        method: 'POST',
        body: JSON.stringify({ stroke }),
      });
    } catch {
      // Ignore transient failure
    }
  };

  const handleUndo = async () => {
    const res = await apiFetch<{ strokes: CanvasStroke[] }>('/api/sweet/canvas/undo', {
      method: 'POST',
    });
    onStrokesChange(res.strokes);
  };

  const handleClear = async () => {
    await apiFetch('/api/sweet/canvas/clear', { method: 'POST' });
    onStrokesChange([]);
  };

  const handleSave = async () => {
    const canvas = canvasRef.current;
    if (!canvas || strokes.length === 0) return;
    setSaving(true);
    try {
      const dataUrl = canvas.toDataURL('image/png');
      await apiFetch('/api/sweet/canvas/save', {
        method: 'POST',
        body: JSON.stringify({ title, imageDataUrl: dataUrl }),
      });
      setNote('Saved to your Memories timeline.');
      onSavedToMemory?.();
      window.setTimeout(() => setNote(null), 2800);
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="tl-glass rounded-3xl p-5 sm:p-7 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs text-[var(--tl-ink-muted)]">
            Draw hearts, doodles, or love notes together — synced live between both screens
          </p>
          <h2 className="font-display text-2xl font-semibold">Draw Together</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleUndo}
            disabled={strokes.length === 0}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3 text-xs font-semibold hover:bg-white/10 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" /> Undo
          </button>
          <button
            type="button"
            onClick={handleClear}
            disabled={strokes.length === 0}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3 text-xs font-semibold hover:bg-white/10 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        </div>
      </div>

      {/* Palette & Brush Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--tl-border)] bg-black/15 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {SWATCHES.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={`Select brush color ${swatch}`}
              onClick={() => {
                setColor(swatch);
                setEraser(false);
              }}
              style={{ backgroundColor: swatch }}
              className={`h-8 w-8 rounded-full transition-transform ${
                !eraser && color === swatch ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#1d0f31]' : 'opacity-80 hover:opacity-100'
              }`}
            />
          ))}
          <button
            type="button"
            aria-label="Eraser tool"
            onClick={() => setEraser((v) => !v)}
            className={`ml-1 inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold ${
              eraser
                ? 'border-[var(--tl-rose)] bg-[#ff7aa8]/20 text-[var(--tl-rose)]'
                : 'border-[var(--tl-border)] bg-white/5 text-[var(--tl-ink-soft)]'
            }`}
          >
            <Eraser className="h-3.5 w-3.5" /> Erase
          </button>
        </div>

        <label className="flex items-center gap-2 text-xs text-[var(--tl-ink-muted)]">
          <span>Brush</span>
          <input
            type="range"
            min={2}
            max={24}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            className="w-24 accent-[#ff7aa8]"
          />
          <span className="font-mono w-6 text-right">{size}</span>
        </label>
      </div>

      {/* Live Shared Canvas */}
      <div className="overflow-hidden rounded-2xl border border-[var(--tl-border)] bg-[#180c2b]">
        <canvas
          ref={canvasRef}
          width={960}
          height={480}
          data-testid="love-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="h-64 w-full cursor-crosshair touch-none sm:h-80 md:h-96"
        />
      </div>

      {/* Save to Memories */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <label htmlFor="canvas-title" className="sr-only">
          Drawing title
        </label>
        <input
          id="canvas-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title your drawing…"
          className="min-h-[42px] flex-1 rounded-xl border border-[var(--tl-border)] bg-black/15 px-4 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
        />
        <button
          type="button"
          disabled={saving || strokes.length === 0}
          onClick={handleSave}
          className="tl-btn-primary inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-5 text-xs whitespace-nowrap"
        >
          <BookmarkPlus className="h-4 w-4" />
          {saving ? 'Saving…' : 'Save to Memories'}
        </button>
      </div>

      {note && (
        <p className="text-xs font-semibold text-[#8cf5d2]">{note}</p>
      )}
    </section>
  );
};
