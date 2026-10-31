import { useLayoutEffect, useRef, useState } from 'react';
import { useFx } from '../shell/fx.ts';
import { useWorkspaces } from '../workspaces/store.ts';
import type { Area } from './geometry.ts';
import { type DropZone, zoneRect } from './snap.ts';
import { useWm } from './store.ts';
import { Window } from './Window.tsx';

export function Desktop() {
  const ref = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<Area>({ width: 1280, height: 720 });
  const [preview, setPreview] = useState<DropZone | null>(null);
  const wins = useWm((s) => s.wins);
  const order = useWm((s) => s.order);
  const activeId = useWorkspaces((s) => s.activeId);
  const leaving = useFx((s) => s.leaving);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setArea({ width: node.clientWidth || 1280, height: node.clientHeight || 720 });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  // Stable DOM order: stacking is done with z-index only. Moving a window's node on focus would swallow the click that focused it.
  const stable = [...order].sort();
  const zOf = new Map(order.map((id, z) => [id, z]));

  const p = preview ? zoneRect(preview) : null;
  return (
    <div ref={ref} className={`desktop ${leaving ? 'leaving' : ''}`} data-testid="desktop">
      <div key={activeId ?? 'none'} className="desk-layer">
        {stable.map((id) => wins[id] && <Window key={id} win={wins[id]} z={zOf.get(id)!} area={area} areaRef={ref} onPreview={setPreview} />)}
      </div>
      {p && <div className="snap-preview" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${p.w * 100}%`, height: `${p.h * 100}%` }} />}
    </div>
  );
}
