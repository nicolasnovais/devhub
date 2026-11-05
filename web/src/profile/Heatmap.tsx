import { useRef, useState } from 'react';
import type { HeatmapDay } from '../../../shared/types.ts';

const level = (n: number) => (n === 0 ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : n <= 9 ? 3 : 4);
const date = (day: string) => day.split('-').reverse().join('/');
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const describeDay = (d: HeatmapDay) =>
  `${date(d.day)}: ${count(d.total, 'evento', 'eventos')}, ${count(d.commit, 'commit', 'commits')}, ${count(d.mission, 'missão', 'missões')}, ${count(d.deploy, 'deploy', 'deploys')}`;

export function Heatmap({ days }: { days: HeatmapDay[] }) {
  const [active, setActive] = useState(days.length - 1);
  const refs = useRef<(HTMLSpanElement | null)[]>([]);
  const lead = days.length ? new Date(`${days[0].day}T00:00:00Z`).getUTCDay() : 0;
  const go = (i: number) => {
    const next = Math.max(0, Math.min(days.length - 1, i));
    setActive(next);
    refs.current[next]?.focus();
  };
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    go(i + step);
  };
  return (
    <div className="heatmap">
      <div className="heatmap-grid" role="group" aria-label="Atividade do último ano">
        {Array.from({ length: lead }, (_, i) => <span key={`lead-${i}`} aria-hidden="true" />)}
        {days.map((d, i) => (
          <span
            key={d.day}
            ref={(el) => { refs.current[i] = el; }}
            role="img"
            className={`heat-cell heat-${level(d.total)}`}
            aria-label={describeDay(d)}
            tabIndex={i === active ? 0 : -1}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onKeyDown={(e) => onKey(e, i)}
          />
        ))}
      </div>
      <p className="heatmap-legend" aria-hidden="true">
        menos {[0, 1, 2, 3, 4].map((n) => <span key={n} className={`heat-cell heat-${n}`} />)} mais
      </p>
      {days[active] && <p className="heatmap-summary" aria-live="polite">{describeDay(days[active])}</p>}
    </div>
  );
}
