import type { Stage } from './registry.tsx';

export function makePlaceholder(title: string, stage: Stage, teaser: string[]) {
  return function Placeholder() {
    return (
      <div className="app placeholder">
        <span className="pill">Chega na {stage}</span>
        <h2>{title}</h2>
        <p className="sub">Este app ainda está em construção. Quando chegar, ele vai:</p>
        <ul>
          {teaser.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
    );
  };
}
