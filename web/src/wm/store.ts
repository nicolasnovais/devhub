import { create } from 'zustand';
import type { SnapZone, WindowRow, WinState } from '../../../shared/types.ts';
import type { Rect } from './geometry.ts';
import { type DropZone, zoneRect } from './snap.ts';

export type Win = {
  id: string;
  appId: string;
  rect: Rect;
  prev: Rect | null;
  state: WinState;
  resume: WinState;
  snap: SnapZone | null;
  props: Record<string, unknown>;
};

export type OpenOptions = { singleton?: boolean; size?: { w: number; h: number }; props?: Record<string, unknown> };

type WmState = {
  wins: Record<string, Win>;
  order: string[];
  focused: string | null;
  open(appId: string, o?: OpenOptions): string;
  close(id: string): void;
  focus(id: string): void;
  minimize(id: string): void;
  toggleMaximize(id: string): void;
  restore(id: string): void;
  setRect(id: string, rect: Rect): void;
  setProps(id: string, p: Record<string, unknown>): void;
  snapTo(id: string, zone: DropZone): void;
  unsnapAt(id: string, cx: number, cy: number): void;
  load(rows: WindowRow[]): void;
  serialize(): WindowRow[];
};

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
const DEFAULT_SIZE = { w: 0.45, h: 0.6 };

export function visibleRect(w: Win): Rect {
  if (w.state === 'maximized') return FULL;
  if (w.state === 'snapped' && w.snap) return zoneRect(w.snap);
  return w.rect;
}

const topVisible = (order: string[], wins: Record<string, Win>, except?: string): string | null =>
  [...order].reverse().find((id) => id !== except && wins[id] && wins[id].state !== 'minimized') ?? null;

const round = (n: number) => Math.round(n * 1e6) / 1e6;

export const useWm = create<WmState>((set, get) => {
  const patch = (id: string, p: Partial<Win>) =>
    set((s) => (s.wins[id] ? { wins: { ...s.wins, [id]: { ...s.wins[id], ...p } } } : s));

  return {
    wins: {},
    order: [],
    focused: null,

    open(appId, o = {}) {
      const s = get();
      if (o.singleton) {
        const existing = s.order.find((id) => s.wins[id].appId === appId);
        if (existing) {
          if (s.wins[existing].state === 'minimized') get().restore(existing);
          else get().focus(existing);
          return existing;
        }
      }
      const id = crypto.randomUUID();
      const n = s.order.length % 6;
      const size = o.size ?? DEFAULT_SIZE;
      const win: Win = {
        id,
        appId,
        rect: { x: round(0.08 + n * 0.03), y: round(0.06 + n * 0.03), w: size.w, h: size.h },
        prev: null,
        state: 'normal',
        resume: 'normal',
        snap: null,
        props: o.props ?? {},
      };
      set({ wins: { ...s.wins, [id]: win }, order: [...s.order, id], focused: id });
      return id;
    },

    close(id) {
      set((s) => {
        const { [id]: _closed, ...wins } = s.wins;
        const order = s.order.filter((x) => x !== id);
        return { wins, order, focused: s.focused === id ? topVisible(order, wins) : s.focused };
      });
    },

    focus(id) {
      set((s) => (s.wins[id] && !(s.focused === id && s.order[s.order.length - 1] === id) ? { order: [...s.order.filter((x) => x !== id), id], focused: id } : s));
    },

    minimize(id) {
      const w = get().wins[id];
      if (!w || w.state === 'minimized') return;
      patch(id, { state: 'minimized', resume: w.state });
      set((s) => ({ focused: s.focused === id ? topVisible(s.order, s.wins, id) : s.focused }));
    },

    toggleMaximize(id) {
      let w = get().wins[id];
      if (!w) return;
      if (w.state === 'minimized') {
        get().restore(id);
        w = get().wins[id];
      }
      if (w.state === 'maximized') return get().restore(id);
      patch(id, { state: 'maximized', snap: null, prev: w.state === 'normal' ? w.rect : w.prev });
      get().focus(id);
    },

    restore(id) {
      const w = get().wins[id];
      if (!w) return;
      if (w.state === 'minimized') patch(id, { state: w.resume === 'minimized' ? 'normal' : w.resume });
      else if (w.state !== 'normal') patch(id, { state: 'normal', snap: null, rect: w.prev ?? w.rect, prev: null });
      get().focus(id);
    },

    setProps(id, p) {
      const w = get().wins[id];
      if (w) patch(id, { props: { ...w.props, ...p } });
    },
    setRect(id, rect) {
      patch(id, { rect, state: 'normal', snap: null });
    },

    snapTo(id, zone) {
      let w = get().wins[id];
      if (!w) return;
      if (w.state === 'minimized') {
        get().restore(id);
        w = get().wins[id];
      }
      if (zone === 'max') {
        if (w.state !== 'maximized') get().toggleMaximize(id);
        return;
      }
      patch(id, { state: 'snapped', snap: zone, rect: zoneRect(zone), prev: w.state === 'normal' ? w.rect : w.prev });
      get().focus(id);
    },

    unsnapAt(id, cx, cy) {
      const w = get().wins[id];
      if (!w || w.state === 'normal') return;
      const size = w.prev ?? { x: 0, y: 0, ...DEFAULT_SIZE };
      patch(id, {
        state: 'normal',
        snap: null,
        prev: null,
        rect: { x: round(cx - size.w / 2), y: round(Math.max(0, cy - 0.02)), w: size.w, h: size.h },
      });
    },

    load(rows) {
      const sorted = [...rows].sort((a, b) => a.z - b.z);
      const wins: Record<string, Win> = {};
      for (const r of sorted) {
        const snap = r.state === 'normal' || r.state === 'maximized' ? null : r.snap;
        const resume: WinState = r.state === 'minimized' && snap ? 'snapped' : 'normal';
        wins[r.id] = { id: r.id, appId: r.appId, rect: { x: r.x, y: r.y, w: r.w, h: r.h }, prev: null, state: r.state, resume, snap, props: r.props ?? {} };
      }
      const order = sorted.map((r) => r.id);
      set({ wins, order, focused: topVisible(order, wins) });
    },

    serialize() {
      const { wins, order } = get();
      return order.map((id, z) => {
        const w = wins[id];
        return { id, appId: w.appId, x: w.rect.x, y: w.rect.y, w: w.rect.w, h: w.rect.h, z, state: w.state, snap: w.snap, props: w.props };
      });
    },
  };
});

export const resetWm = () => useWm.setState({ wins: {}, order: [], focused: null });
