import { Component, useRef, type PointerEvent as RPointerEvent, type ReactNode, type RefObject } from 'react';
import { appById } from '../apps/registry.tsx';
import { Icon } from '../apps/icons.tsx';
import { playSound } from '../lib/sound.ts';
import { clampPx, MIN_H, MIN_W, toFrac, toPx, type Area, type Rect } from './geometry.ts';
import { requestClose } from './guards.ts';
import { detectZone, type DropZone } from './snap.ts';
import { useWm, visibleRect, type Win } from './store.ts';

class AppBoundary extends Component<{ children: ReactNode; onReopen: () => void }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="app crashed">
        <h3>O app travou</h3>
        <p className="sub">{this.state.error.message}</p>
        <button className="btn" onClick={() => { this.setState({ error: null }); this.props.onReopen(); }}>Reabrir</button>
      </div>
    );
  }
}

type Dir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const DIRS: Dir[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
const pct = (r: Rect) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

type Props = { win: Win; z: number; area: Area; areaRef: RefObject<HTMLDivElement | null>; onPreview: (z: DropZone | null) => void };

export function Window({ win, z, area, areaRef, onPreview }: Props) {
  const wm = useWm.getState;
  const focused = useWm((s) => s.focused === win.id);
  const drag = useRef<{ mode: 'move' | Dir; sx: number; sy: number; start: Rect; zone: DropZone | null; moved: boolean } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const app = appById(win.appId);
  if (!app) return null;
  const AppComp = app.component;

  const local = (e: { clientX: number; clientY: number }) => {
    const box = areaRef.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  const begin = (mode: 'move' | Dir) => (e: RPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    wm().focus(win.id);
    if (mode !== 'move' && win.state !== 'normal') wm().setRect(win.id, visibleRect(win));
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { mode, sx: e.clientX, sy: e.clientY, start: toPx(visibleRect(wm().wins[win.id]), area), zone: null, moved: false };
    el.current?.classList.add('dragging');
  };

  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    if (d.mode === 'move') {
      const cur = wm().wins[win.id];
      if (cur.state !== 'normal') {
        const p = local(e);
        wm().unsnapAt(win.id, p.x / area.width, p.y / area.height);
        d.start = toPx(wm().wins[win.id].rect, area);
        d.sx = e.clientX;
        d.sy = e.clientY;
        return;
      }
      wm().setRect(win.id, toFrac(clampPx({ ...d.start, x: d.start.x + dx, y: d.start.y + dy }, area), area));
      const p = local(e);
      d.zone = detectZone(p.x, p.y, area);
      onPreview(d.zone);
      return;
    }
    const r = { ...d.start };
    if (d.mode.includes('e')) r.w = Math.max(MIN_W, d.start.w + dx);
    if (d.mode.includes('s')) r.h = Math.max(MIN_H, d.start.h + dy);
    if (d.mode.includes('w')) { r.w = Math.max(MIN_W, d.start.w - dx); r.x = d.start.x + d.start.w - r.w; }
    if (d.mode.includes('n')) { r.h = Math.max(MIN_H, d.start.h - dy); r.y = d.start.y + d.start.h - r.h; }
    wm().setRect(win.id, toFrac(clampPx(r, area), area));
  };

  const end = () => {
    const d = drag.current;
    drag.current = null;
    el.current?.classList.remove('dragging');
    onPreview(null);
    if (d?.mode === 'move' && d.zone) wm().snapTo(win.id, d.zone);
  };

  const rect = visibleRect(win);
  return (
    <div
      ref={el}
      className={`win ${focused ? 'focused' : ''}`}
      data-testid="window"
      data-app={win.appId}
      data-state={win.state}
      role="dialog"
      aria-label={app.title}
      style={{ ...pct(rect), zIndex: 10 + z, display: win.state === 'minimized' ? 'none' : undefined, ['--i' as string]: z }}
      onPointerDown={() => wm().focus(win.id)}
      onFocusCapture={() => wm().focus(win.id)}
    >
      <div className="win-title" onPointerDown={begin('move')} onPointerMove={move} onPointerUp={end} onDoubleClick={() => wm().toggleMaximize(win.id)}>
        <Icon name={app.icon} size={15} />
        <span>{app.title}</span>
        <div className="win-btns" onPointerDown={(e) => e.stopPropagation()}>
          <button aria-label="Minimizar" onClick={() => wm().minimize(win.id)}><Icon name="min" size={14} /></button>
          <button aria-label="Maximizar" onClick={() => wm().toggleMaximize(win.id)}><Icon name="max" size={12} /></button>
          <button aria-label="Fechar" className="x" onClick={() => void requestClose(win.id).then((ok) => { if (ok) playSound('close'); })}><Icon name="close" size={14} /></button>
        </div>
      </div>
      <div className="win-body">
        <AppBoundary onReopen={() => wm().focus(win.id)}>
          <AppComp winId={win.id} />
        </AppBoundary>
      </div>
      {win.state === 'normal' &&
        DIRS.map((dir) => <div key={dir} className={`rz rz-${dir}`} onPointerDown={begin(dir)} onPointerMove={move} onPointerUp={end} />)}
    </div>
  );
}
