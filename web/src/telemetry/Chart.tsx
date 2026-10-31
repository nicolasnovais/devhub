import { useEffect, useRef } from 'react';

export type Series = { values: number[]; color: string };

export function toPoints(values: number[], w: number, h: number, max = 100): [number, number][] {
  if (values.length === 0) return [];
  const step = values.length > 1 ? w / (values.length - 1) : 0;
  const r = (n: number) => Math.round(n * 10) / 10;
  return values.map((v, i) => [r(i * step), r(h - (Math.max(0, Math.min(max, v)) / max) * h)]);
}

export function Chart({ series, label, height = 140 }: { series: Series[]; label: string; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const draw = () => {
      const ctx = c.getContext('2d');
      if (!ctx) return; // jsdom
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth;
      const h = c.clientHeight;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      for (const f of [0.25, 0.5, 0.75]) {
        ctx.beginPath();
        ctx.moveTo(0, Math.round(h * f) + 0.5);
        ctx.lineTo(w, Math.round(h * f) + 0.5);
        ctx.stroke();
      }
      for (const s of series) {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        toPoints(s.values, w, h - 4).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y + 2) : ctx.lineTo(x, y + 2)));
        ctx.stroke();
      }
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [series]);
  return <canvas ref={ref} className="chart" style={{ height }} role="img" aria-label={label} />;
}
