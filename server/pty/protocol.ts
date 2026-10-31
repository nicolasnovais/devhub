import type { PtyClientMsg } from '../../shared/types.ts';

export function parseClientMsg(v: unknown): PtyClientMsg | null {
  if (!v || typeof v !== 'object') return null;
  const m = v as Record<string, unknown>;
  if (m.t === 'in' && typeof m.d === 'string') return { t: 'in', d: m.d };
  if (m.t === 'resize' && typeof m.cols === 'number' && typeof m.rows === 'number') return { t: 'resize', cols: m.cols, rows: m.rows };
  return null;
}
