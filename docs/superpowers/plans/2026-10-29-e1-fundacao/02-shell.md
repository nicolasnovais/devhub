# Part 2 — Shell (Tasks 7–14)

Read `00-index.md` (Global Constraints) first. Web tests start with `// @vitest-environment jsdom`.

---

### Task 7: Base web

**Files:**
- Create: `web/vite.config.ts`, `web/index.html`, `web/src/main.tsx`, `web/src/App.tsx` (temporary), `web/src/styles.css`, `web/src/lib/api.ts`, `web/src/lib/ws.ts`, `web/src/lib/waitFor.ts`
- Test: `tests/unit/web/ws.test.ts`, `tests/unit/web/waitFor.test.ts`

**Interfaces:**
- Produces:
  - `api` object (methods below) and `class ApiError { status: number }`
  - `backoffDelay(attempt: number): number`
  - `connectWs(onEvent, onStatus, url?): { close(): void }` with `WsStatus = 'connecting' | 'open' | 'closed'`
  - `waitFor(pred: () => boolean, timeoutMs: number, intervalMs?: number): Promise<void>`. It rejects with `Error('tempo esgotado')`.

- [ ] **Step 1: Create `web/vite.config.ts`**

```ts
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:7777',
      '/auth': 'http://127.0.0.1:7777',
      '/ws': { target: 'ws://127.0.0.1:7777', ws: true },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
```

- [ ] **Step 2: Create `web/index.html`**

```html
<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>DEVHUB OS</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

The fonts come from Google Fonts. Without internet, the browser falls back to Consolas/sans-serif and everything still works.

- [ ] **Step 3: Create `web/src/styles.css` (base layer)**

```css
:root {
  --y: #fcee0a; --cyan: #00e5f5; --red: #ff4d6d; --red2: #c9184a;
  --bg: #07020a; --txt: #f1ecee; --sub: #b3a9ad; --mute: #8a8086;
  --line: rgba(255, 255, 255, 0.09); --card: rgba(14, 10, 14, 0.92); --card2: rgba(255, 255, 255, 0.04);
  --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
  --head: 'Chakra Petch', 'Segoe UI', sans-serif;
  --mono: 'JetBrains Mono', Consolas, monospace;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body, #root { height: 100%; }
body { background: var(--bg); color: var(--txt); font: 13px/1.5 var(--mono); overflow: hidden; -webkit-font-smoothing: antialiased; }
button, input, select { font: inherit; color: inherit; }
button { background: none; border: 0; cursor: pointer; }
:focus-visible { outline: 2px solid var(--y); outline-offset: 2px; }
h1, h2, h3 { font-family: var(--head); font-weight: 600; }
.ok { color: var(--cyan); } .warn { color: var(--y); } .bad { color: var(--red); }
```

Task 14 appends the shell styles to this same file.

- [ ] **Step 4: Create `web/src/main.tsx` and a temporary `web/src/App.tsx`**

```tsx
// web/src/main.tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

```tsx
// web/src/App.tsx (replaced in Task 17)
export function App() {
  return <div style={{ padding: 24, fontFamily: 'var(--head)', color: 'var(--y)', fontSize: 24 }}>DEVHUB OS</div>;
}
```

- [ ] **Step 5: Create `web/src/lib/api.ts`**

```ts
import type { Health, Notification, NotificationKind, Settings, SystemInfo, WindowRow, Workspace } from '../../../shared/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const data = (await res.json()) as { error?: string; message?: string };
      message = data.message ?? data.error ?? message;
    } catch {
      // body was not JSON
    }
    throw new ApiError(res.status, message);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  health: () => req<Health>('GET', '/api/health'),
  system: () => req<SystemInfo>('GET', '/api/system'),
  getSettings: () => req<Settings>('GET', '/api/settings'),
  putSettings: (patch: Partial<Settings>) => req<Settings>('PUT', '/api/settings', patch),
  listWorkspaces: () => req<Workspace[]>('GET', '/api/workspaces'),
  createWorkspace: (name: string) => req<Workspace>('POST', '/api/workspaces', { name }),
  patchWorkspace: (id: string, patch: { name?: string; position?: number }) => req<Workspace>('PATCH', `/api/workspaces/${id}`, patch),
  deleteWorkspace: (id: string) => req<void>('DELETE', `/api/workspaces/${id}`),
  getWindows: (id: string) => req<WindowRow[]>('GET', `/api/workspaces/${id}/windows`),
  putWindows: (id: string, rows: WindowRow[]) => req<void>('PUT', `/api/workspaces/${id}/windows`, rows),
  listNotifications: () => req<Notification[]>('GET', '/api/notifications'),
  createNotification: (n: { kind: NotificationKind; title: string; body: string }) => req<Notification>('POST', '/api/notifications', n),
  markRead: (id: string) => req<Notification>('PATCH', `/api/notifications/${id}`, { read: true }),
};
```

- [ ] **Step 6: Write the failing test `tests/unit/web/ws.test.ts`**

```ts
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { backoffDelay, connectWs } from '../../../web/src/lib/ws.ts';

class FakeWs {
  static instances: FakeWs[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  constructor(public url: string) { FakeWs.instances.push(this); }
  close() { this.onclose?.(); }
}

afterEach(() => { FakeWs.instances = []; vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('backoffDelay', () => {
  it('doubles from 1s and caps at 15s', () => {
    expect([0, 1, 2, 3, 4, 5].map(backoffDelay)).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
  });
});

describe('connectWs', () => {
  it('parses events, reports status and reconnects with backoff', () => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeWs);
    const events: unknown[] = [];
    const statuses: string[] = [];
    const conn = connectWs((e) => events.push(e), (s) => statuses.push(s), 'ws://x/ws');
    const first = FakeWs.instances[0];
    first.onopen?.();
    first.onmessage?.({ data: '{"type":"telemetry","data":{"cpu":1}}' });
    first.onmessage?.({ data: 'not json' });
    first.onclose?.();
    expect(events).toEqual([{ type: 'telemetry', data: { cpu: 1 } }]);
    expect(statuses).toEqual(['connecting', 'open', 'closed']);
    vi.advanceTimersByTime(999);
    expect(FakeWs.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWs.instances).toHaveLength(2);
    conn.close();
    vi.advanceTimersByTime(60_000);
    expect(FakeWs.instances).toHaveLength(2);
  });
});
```

The fake class uses a parameter property (`public url`). That is fine in test files because Vitest transpiles them. The erasable-only rule applies to `server/` and `shared/`, which Node runs directly.

- [ ] **Step 7: Run it to verify it fails**

Run: `npx vitest run tests/unit/web/ws.test.ts`
Expected: FAIL, cannot resolve `web/src/lib/ws.ts`.

- [ ] **Step 8: Implement `web/src/lib/ws.ts`**

```ts
import type { WsEvent } from '../../../shared/types.ts';

export type WsStatus = 'connecting' | 'open' | 'closed';

export const backoffDelay = (attempt: number): number => Math.min(15_000, 1000 * 2 ** attempt);

const defaultUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

export function connectWs(onEvent: (e: WsEvent) => void, onStatus: (s: WsStatus) => void, url = defaultUrl()): { close(): void } {
  let attempt = 0;
  let stopped = false;
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const open = () => {
    onStatus('connecting');
    socket = new WebSocket(url);
    socket.onopen = () => {
      attempt = 0;
      onStatus('open');
    };
    socket.onmessage = (m) => {
      try {
        onEvent(JSON.parse(String(m.data)) as WsEvent);
      } catch {
        // ignore malformed frames
      }
    };
    socket.onclose = () => {
      onStatus('closed');
      if (!stopped) timer = setTimeout(open, backoffDelay(attempt++));
    };
  };

  open();
  return {
    close() {
      stopped = true;
      if (timer) clearTimeout(timer);
      socket?.close();
    },
  };
}
```

- [ ] **Step 9: Write the failing test `tests/unit/web/waitFor.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { waitFor } from '../../../web/src/lib/waitFor.ts';

describe('waitFor', () => {
  it('resolves once the predicate turns true', async () => {
    let ready = false;
    setTimeout(() => { ready = true; }, 30);
    await expect(waitFor(() => ready, 500, 5)).resolves.toBeUndefined();
  });
  it('rejects after the timeout', async () => {
    await expect(waitFor(() => false, 40, 5)).rejects.toThrow('tempo esgotado');
  });
});
```

- [ ] **Step 10: Implement `web/src/lib/waitFor.ts`**

```ts
export function waitFor(pred: () => boolean, timeoutMs: number, intervalMs = 50): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (pred()) return resolve();
      if (Date.now() - started >= timeoutMs) return reject(new Error('tempo esgotado'));
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}
```

- [ ] **Step 11: Run the tests and the build**

Run: `npx vitest run tests/unit/web` and then `npm run build`
Expected: tests PASS, and Vite writes `web/dist/index.html`.

- [ ] **Step 12: Commit**

```bash
git add web tests
git commit -m "feat(web): vite base, API client, websocket client and waitFor"
```

---

### Task 8: Geometria + encaixe

**Files:**
- Create: `web/src/wm/geometry.ts`, `web/src/wm/snap.ts`
- Test: `tests/unit/web/snap.test.ts`

**Interfaces:**
- Produces:
  - `Rect = { x; y; w; h }`, `Area = { width; height }`, `MIN_W = 320`, `MIN_H = 200`
  - `toPx(r: Rect, a: Area): Rect`, `toFrac(r: Rect, a: Area): Rect`, `clampPx(r: Rect, a: Area): Rect`
  - `DropZone = SnapZone | 'max'`
  - `detectZone(px: number, py: number, a: Area, edge?: number): DropZone | null`
  - `zoneRect(z: DropZone): Rect`
  - `keySnap(current: DropZone | null, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): DropZone | 'restore' | 'minimize'`

- [ ] **Step 1: Write the failing test `tests/unit/web/snap.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { clampPx, toFrac, toPx } from '../../../web/src/wm/geometry.ts';
import { detectZone, keySnap, zoneRect } from '../../../web/src/wm/snap.ts';

const area = { width: 1000, height: 600 };

describe('geometry', () => {
  it('converts between fractions and pixels', () => {
    const px = toPx({ x: 0.1, y: 0.5, w: 0.5, h: 0.25 }, area);
    expect(px).toEqual({ x: 100, y: 300, w: 500, h: 150 });
    expect(toFrac(px, area)).toEqual({ x: 0.1, y: 0.5, w: 0.5, h: 0.25 });
  });
  it('enforces minimum size and keeps the title bar reachable', () => {
    expect(clampPx({ x: 10, y: -50, w: 100, h: 50 }, area)).toEqual({ x: 10, y: 0, w: 320, h: 200 });
    expect(clampPx({ x: 990, y: 590, w: 400, h: 300 }, area)).toEqual({ x: 920, y: 568, w: 400, h: 300 });
    expect(clampPx({ x: -1000, y: 0, w: 400, h: 300 }, area).x).toBe(-320);
  });
});

describe('detectZone', () => {
  it('finds corners before edges', () => {
    expect(detectZone(5, 5, area)).toBe('tl');
    expect(detectZone(995, 5, area)).toBe('tr');
    expect(detectZone(5, 595, area)).toBe('bl');
    expect(detectZone(995, 595, area)).toBe('br');
  });
  it('maps edges to halves and top to maximize', () => {
    expect(detectZone(500, 3, area)).toBe('max');
    expect(detectZone(2, 300, area)).toBe('left');
    expect(detectZone(999, 300, area)).toBe('right');
    expect(detectZone(500, 300, area)).toBeNull();
  });
  it('treats pointers outside the area as edges', () => {
    expect(detectZone(-30, 300, area)).toBe('left');
    expect(detectZone(500, -10, area)).toBe('max');
  });
});

describe('zoneRect and keySnap', () => {
  it('returns half and quarter rectangles', () => {
    expect(zoneRect('left')).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
    expect(zoneRect('br')).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    expect(zoneRect('max')).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it('maps Alt+arrows', () => {
    expect(keySnap(null, 'ArrowLeft')).toBe('left');
    expect(keySnap('left', 'ArrowRight')).toBe('right');
    expect(keySnap(null, 'ArrowUp')).toBe('max');
    expect(keySnap('max', 'ArrowDown')).toBe('restore');
    expect(keySnap(null, 'ArrowDown')).toBe('minimize');
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/web/snap.test.ts`
Expected: FAIL, the modules are missing.

- [ ] **Step 3: Implement `web/src/wm/geometry.ts`**

```ts
export type Rect = { x: number; y: number; w: number; h: number };
export type Area = { width: number; height: number };

export const MIN_W = 320;
export const MIN_H = 200;
const GRIP = 80; // px of title bar that must stay on screen
const TITLE_H = 32;

export const toPx = (r: Rect, a: Area): Rect => ({ x: r.x * a.width, y: r.y * a.height, w: r.w * a.width, h: r.h * a.height });
export const toFrac = (r: Rect, a: Area): Rect => ({ x: r.x / a.width, y: r.y / a.height, w: r.w / a.width, h: r.h / a.height });

export function clampPx(r: Rect, a: Area): Rect {
  const w = Math.max(r.w, MIN_W);
  const h = Math.max(r.h, MIN_H);
  const x = Math.min(Math.max(r.x, GRIP - w), a.width - GRIP);
  const y = Math.min(Math.max(r.y, 0), a.height - TITLE_H);
  return { x, y, w, h };
}
```

- [ ] **Step 4: Implement `web/src/wm/snap.ts`**

```ts
import type { SnapZone } from '../../../shared/types.ts';
import type { Area, Rect } from './geometry.ts';

export type DropZone = SnapZone | 'max';

export function detectZone(px: number, py: number, a: Area, edge = 16): DropZone | null {
  const left = px <= edge;
  const right = px >= a.width - edge;
  const top = py <= edge;
  const bottom = py >= a.height - edge;
  if (left && top) return 'tl';
  if (right && top) return 'tr';
  if (left && bottom) return 'bl';
  if (right && bottom) return 'br';
  if (top) return 'max';
  if (left) return 'left';
  if (right) return 'right';
  return null;
}

const ZONES: Record<DropZone, Rect> = {
  left: { x: 0, y: 0, w: 0.5, h: 1 },
  right: { x: 0.5, y: 0, w: 0.5, h: 1 },
  tl: { x: 0, y: 0, w: 0.5, h: 0.5 },
  tr: { x: 0.5, y: 0, w: 0.5, h: 0.5 },
  bl: { x: 0, y: 0.5, w: 0.5, h: 0.5 },
  br: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
  max: { x: 0, y: 0, w: 1, h: 1 },
};

export const zoneRect = (z: DropZone): Rect => ({ ...ZONES[z] });

export function keySnap(current: DropZone | null, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): DropZone | 'restore' | 'minimize' {
  if (key === 'ArrowLeft') return 'left';
  if (key === 'ArrowRight') return 'right';
  if (key === 'ArrowUp') return 'max';
  return current ? 'restore' : 'minimize';
}
```

- [ ] **Step 5: Run it to verify it passes**

Run: `npx vitest run tests/unit/web/snap.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add web tests
git commit -m "feat(wm): geometry and snap zones"
```

---

### Task 9: Store de janelas

**Files:**
- Create: `web/src/wm/store.ts`
- Test: `tests/unit/web/wm-store.test.ts`

**Interfaces:**
- Consumes: `Rect`, `DropZone` and `zoneRect` (Task 8), and `WindowRow` from shared.
- Produces:
  - `Win = { id; appId; rect: Rect; prev: Rect | null; state: WinState; resume: WinState; snap: SnapZone | null; props: Record<string, unknown> }`
  - `useWm`, a Zustand hook whose state is `{ wins: Record<string, Win>; order: string[]; focused: string | null }`, with actions `open(appId, o?: OpenOptions): string`, `close(id)`, `focus(id)`, `minimize(id)`, `toggleMaximize(id)`, `restore(id)`, `setRect(id, rect)`, `snapTo(id, zone: DropZone)`, `unsnapAt(id, cx, cy)`, `load(rows: WindowRow[])` and `serialize(): WindowRow[]`
  - `OpenOptions = { singleton?: boolean; size?: { w: number; h: number }; props?: Record<string, unknown> }`
  - `visibleRect(w: Win): Rect`
  - `resetWm(): void` (for tests)

- [ ] **Step 1: Write the failing test `tests/unit/web/wm-store.test.ts`**

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { resetWm, useWm, visibleRect } from '../../../web/src/wm/store.ts';

const wm = () => useWm.getState();
beforeEach(() => resetWm());

describe('window store', () => {
  it('opens cascaded windows on top and focused', () => {
    const a = wm().open('settings');
    const b = wm().open('about', { size: { w: 0.3, h: 0.4 } });
    expect(wm().order).toEqual([a, b]);
    expect(wm().focused).toBe(b);
    expect(wm().wins[b].rect).toEqual({ x: 0.11, y: 0.09, w: 0.3, h: 0.4 });
  });

  it('reuses singleton windows and restores them', () => {
    const a = wm().open('settings', { singleton: true });
    wm().minimize(a);
    expect(wm().open('settings', { singleton: true })).toBe(a);
    expect(wm().wins[a].state).toBe('normal');
    expect(wm().order).toHaveLength(1);
  });

  it('focus raises, minimize hands focus to the next visible window', () => {
    const a = wm().open('x');
    const b = wm().open('y');
    wm().focus(a);
    expect(wm().order).toEqual([b, a]);
    wm().minimize(a);
    expect(wm().focused).toBe(b);
    wm().close(b);
    expect(wm().focused).toBeNull();
  });

  it('maximizes and restores the previous rect', () => {
    const a = wm().open('x');
    const before = wm().wins[a].rect;
    wm().toggleMaximize(a);
    expect(visibleRect(wm().wins[a])).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    wm().toggleMaximize(a);
    expect(wm().wins[a]).toMatchObject({ state: 'normal', rect: before });
  });

  it('snaps, restores and unsnaps under the pointer', () => {
    const a = wm().open('x', { size: { w: 0.4, h: 0.5 } });
    wm().snapTo(a, 'left');
    expect(wm().wins[a]).toMatchObject({ state: 'snapped', snap: 'left', rect: { x: 0, y: 0, w: 0.5, h: 1 } });
    wm().unsnapAt(a, 0.6, 0.3);
    expect(wm().wins[a]).toMatchObject({ state: 'normal', snap: null, rect: { x: 0.4, y: 0.28, w: 0.4, h: 0.5 } });
    wm().snapTo(a, 'max');
    expect(wm().wins[a].state).toBe('maximized');
    wm().restore(a);
    expect(wm().wins[a].state).toBe('normal');
  });

  it('minimize then restore returns to the previous state', () => {
    const a = wm().open('x');
    wm().snapTo(a, 'right');
    wm().minimize(a);
    wm().restore(a);
    expect(wm().wins[a]).toMatchObject({ state: 'snapped', snap: 'right' });
  });

  it('serializes and loads with z order', () => {
    const a = wm().open('x', { props: { tab: 1 } });
    const b = wm().open('y');
    wm().minimize(b);
    const rows = wm().serialize();
    expect(rows.map((r) => [r.id, r.z, r.state])).toEqual([[a, 0, 'normal'], [b, 1, 'minimized']]);
    resetWm();
    wm().load([...rows].reverse());
    expect(wm().order).toEqual([a, b]);
    expect(wm().focused).toBe(a);
    expect(wm().wins[a].props).toEqual({ tab: 1 });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/web/wm-store.test.ts`
Expected: FAIL, the module is missing.

- [ ] **Step 3: Implement `web/src/wm/store.ts`**

```ts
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
      set((s) => (s.wins[id] ? { order: [...s.order.filter((x) => x !== id), id], focused: id } : s));
    },

    minimize(id) {
      const w = get().wins[id];
      if (!w || w.state === 'minimized') return;
      patch(id, { state: 'minimized', resume: w.state });
      set((s) => ({ focused: s.focused === id ? topVisible(s.order, s.wins, id) : s.focused }));
    },

    toggleMaximize(id) {
      const w = get().wins[id];
      if (!w) return;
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

    setRect(id, rect) {
      patch(id, { rect, state: 'normal', snap: null });
    },

    snapTo(id, zone) {
      const w = get().wins[id];
      if (!w) return;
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
        wins[r.id] = { id: r.id, appId: r.appId, rect: { x: r.x, y: r.y, w: r.w, h: r.h }, prev: null, state: r.state, resume: 'normal', snap: r.snap, props: r.props ?? {} };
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
```

- [ ] **Step 4: Run it to verify it passes**

Run: `npx vitest run tests/unit/web/wm-store.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add web tests
git commit -m "feat(wm): window store with focus, maximize, snap and serialization"
```

---

### Task 10: Espaços + persistência

**Files:**
- Create: `web/src/workspaces/persist.ts`, `web/src/workspaces/store.ts`
- Test: `tests/unit/web/persist.test.ts`, `tests/unit/web/workspaces.test.ts`

**Interfaces:**
- Consumes: `api` (Task 7) and `useWm` (Task 9).
- Produces:
  - `createSaver(save, onError, delay?): Saver` with `Saver = { schedule(wsId: string, rows: WindowRow[]): void; flush(): Promise<void> }`
  - `useWorkspaces`, with state `{ list: Workspace[]; activeId: string | null; switching: boolean }` and actions `load()`, `switchTo(id)`, `create(name): Promise<Workspace>`, `rename(id, name)`, `remove(id): Promise<'ok' | 'last'>`, `move(id, toIndex)` and `activeIndex(): number`
  - `initPersistence(onError: (e: unknown) => void): () => void`
  - `flushLayout(): Promise<void>`
  - `ACTIVE_KEY = 'devhub.activeWorkspace'`

- [ ] **Step 1: Write the failing test `tests/unit/web/persist.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSaver } from '../../../web/src/workspaces/persist.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `w${i}` })) as never[];

describe('createSaver', () => {
  it('debounces to the last layout after 500ms', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const saver = createSaver(save, vi.fn());
    saver.schedule('a', rows(1));
    saver.schedule('a', rows(2));
    await vi.advanceTimersByTimeAsync(499);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledExactlyOnceWith('a', rows(2));
  });

  it('flush saves immediately', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const saver = createSaver(save, vi.fn());
    saver.schedule('a', rows(1));
    await saver.flush();
    expect(save).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledOnce();
  });

  it('saves the previous workspace before switching targets', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const saver = createSaver(save, vi.fn());
    saver.schedule('a', rows(1));
    saver.schedule('b', rows(3));
    await vi.advanceTimersByTimeAsync(500);
    expect(save.mock.calls.map((c) => c[0])).toEqual(['a', 'b']);
  });

  it('reports errors and retries on the next schedule', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const onError = vi.fn();
    const saver = createSaver(save, onError);
    saver.schedule('a', rows(1));
    await vi.advanceTimersByTimeAsync(500);
    expect(onError).toHaveBeenCalledOnce();
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: Run it to verify it fails, then implement `web/src/workspaces/persist.ts`**

Run: `npx vitest run tests/unit/web/persist.test.ts` → FAIL (module missing).

```ts
import type { WindowRow } from '../../../shared/types.ts';

export type Saver = { schedule(wsId: string, rows: WindowRow[]): void; flush(): Promise<void> };

export function createSaver(save: (wsId: string, rows: WindowRow[]) => Promise<void>, onError: (e: unknown) => void, delay = 500): Saver {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { wsId: string; rows: WindowRow[] } | null = null;

  const run = async () => {
    timer = null;
    const job = pending;
    if (!job) return;
    pending = null;
    try {
      await save(job.wsId, job.rows);
    } catch (err) {
      if (!pending) pending = job;
      onError(err);
    }
  };

  return {
    schedule(wsId, rows) {
      if (pending && pending.wsId !== wsId) void run();
      pending = { wsId, rows };
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, delay);
    },
    async flush() {
      if (timer) clearTimeout(timer);
      await run();
    },
  };
}
```

Run again → PASS (4 tests).

- [ ] **Step 3: Write the failing test `tests/unit/web/workspaces.test.ts`**

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: {
    listWorkspaces: vi.fn(),
    getWindows: vi.fn(),
    putWindows: vi.fn(),
    createWorkspace: vi.fn(),
    patchWorkspace: vi.fn(),
    deleteWorkspace: vi.fn(),
  },
}));

import { api } from '../../../web/src/lib/api.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';
import { ACTIVE_KEY, initPersistence, useWorkspaces } from '../../../web/src/workspaces/store.ts';

const A = { id: 'a', name: 'Geral', position: 0 };
const B = { id: 'b', name: 'VP', position: 1 };
const row = { id: 'w1', appId: 'about', x: 0.1, y: 0.1, w: 0.4, h: 0.5, z: 0, state: 'normal' as const, snap: null, props: {} };

beforeEach(() => {
  resetWm();
  localStorage.clear();
  useWorkspaces.setState({ list: [], activeId: null, switching: false });
  vi.mocked(api.listWorkspaces).mockResolvedValue([A, B]);
  vi.mocked(api.getWindows).mockImplementation(async (id) => (id === 'b' ? [row] : []));
  vi.mocked(api.putWindows).mockResolvedValue(undefined);
  vi.mocked(api.deleteWorkspace).mockResolvedValue(undefined);
});

describe('workspaces store', () => {
  it('loads the remembered workspace and its windows', async () => {
    localStorage.setItem(ACTIVE_KEY, 'b');
    await useWorkspaces.getState().load();
    expect(useWorkspaces.getState().activeId).toBe('b');
    expect(useWm.getState().order).toEqual(['w1']);
  });

  it('falls back to the first workspace', async () => {
    localStorage.setItem(ACTIVE_KEY, 'gone');
    await useWorkspaces.getState().load();
    expect(useWorkspaces.getState().activeId).toBe('a');
  });

  it('saves the current layout before switching', async () => {
    const stop = initPersistence(vi.fn());
    await useWorkspaces.getState().load();
    useWm.getState().open('settings');
    await useWorkspaces.getState().switchTo('b');
    expect(api.putWindows).toHaveBeenCalledWith('a', expect.arrayContaining([expect.objectContaining({ appId: 'settings' })]));
    expect(localStorage.getItem(ACTIVE_KEY)).toBe('b');
    stop();
  });

  it('switches away before deleting the active workspace and refuses the last one', async () => {
    await useWorkspaces.getState().load();
    expect(await useWorkspaces.getState().remove('a')).toBe('ok');
    expect(useWorkspaces.getState().activeId).toBe('b');
    expect(useWorkspaces.getState().list).toEqual([B]);
    expect(await useWorkspaces.getState().remove('b')).toBe('last');
    expect(api.deleteWorkspace).toHaveBeenCalledTimes(1);
  });

  it('moves a workspace and persists changed positions', async () => {
    vi.mocked(api.patchWorkspace).mockImplementation(async (id, p) => ({ ...(id === 'a' ? A : B), ...p }));
    await useWorkspaces.getState().load();
    await useWorkspaces.getState().move('b', 0);
    expect(useWorkspaces.getState().list.map((w) => w.id)).toEqual(['b', 'a']);
    expect(api.patchWorkspace).toHaveBeenCalledWith('b', { position: 0 });
    expect(api.patchWorkspace).toHaveBeenCalledWith('a', { position: 1 });
  });
});
```

- [ ] **Step 4: Run it to verify it fails, then implement `web/src/workspaces/store.ts`**

Run: `npx vitest run tests/unit/web/workspaces.test.ts` → FAIL (module missing).

```ts
import { create } from 'zustand';
import type { Workspace } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useWm } from '../wm/store.ts';
import { createSaver, type Saver } from './persist.ts';

export const ACTIVE_KEY = 'devhub.activeWorkspace';

const remember = (id: string) => {
  try {
    localStorage.setItem(ACTIVE_KEY, id);
  } catch {
    // storage may be blocked; the first workspace is used next time
  }
};
const recall = (): string | null => {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
};

let saver: Saver | null = null;

type WsStore = {
  list: Workspace[];
  activeId: string | null;
  switching: boolean;
  load(): Promise<void>;
  switchTo(id: string): Promise<void>;
  create(name: string): Promise<Workspace>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<'ok' | 'last'>;
  move(id: string, toIndex: number): Promise<void>;
  activeIndex(): number;
};

export const useWorkspaces = create<WsStore>((set, get) => ({
  list: [],
  activeId: null,
  switching: false,

  async load() {
    const list = await api.listWorkspaces();
    set({ list });
    const remembered = recall();
    const target = list.find((w) => w.id === remembered) ?? list[0];
    await get().switchTo(target.id);
  },

  async switchTo(id) {
    if (id === get().activeId) return;
    set({ switching: true });
    try {
      await flushLayout();
      const rows = await api.getWindows(id);
      useWm.getState().load(rows);
      set({ activeId: id });
      remember(id);
    } finally {
      set({ switching: false });
    }
  },

  async create(name) {
    const ws = await api.createWorkspace(name);
    set((s) => ({ list: [...s.list, ws] }));
    return ws;
  },

  async rename(id, name) {
    const ws = await api.patchWorkspace(id, { name });
    set((s) => ({ list: s.list.map((w) => (w.id === id ? ws : w)) }));
  },

  async remove(id) {
    const { list, activeId } = get();
    if (list.length <= 1) return 'last';
    if (activeId === id) {
      const other = list.find((w) => w.id !== id)!;
      await get().switchTo(other.id);
    }
    await api.deleteWorkspace(id);
    set((s) => ({ list: s.list.filter((w) => w.id !== id) }));
    return 'ok';
  },

  async move(id, toIndex) {
    const original = get().list;
    const list = [...original];
    const from = list.findIndex((w) => w.id === id);
    if (from < 0) return;
    const [ws] = list.splice(from, 1);
    list.splice(toIndex, 0, ws);
    const next = list.map((w, position) => ({ ...w, position }));
    set({ list: next });
    for (const w of next) {
      const old = original.find((x) => x.id === w.id)!;
      if (old.position !== w.position) await api.patchWorkspace(w.id, { position: w.position });
    }
  },

  activeIndex: () => get().list.findIndex((w) => w.id === get().activeId),
}));

export function initPersistence(onError: (e: unknown) => void): () => void {
  saver = createSaver((wsId, rows) => api.putWindows(wsId, rows), onError);
  const unsub = useWm.subscribe((s, prev) => {
    if (s.wins === prev.wins && s.order === prev.order) return;
    const { activeId, switching } = useWorkspaces.getState();
    if (activeId && !switching) saver?.schedule(activeId, useWm.getState().serialize());
  });
  return () => {
    unsub();
    saver = null;
  };
}

export const flushLayout = (): Promise<void> => saver?.flush() ?? Promise.resolve();
```

Run again → PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add web tests
git commit -m "feat(workspaces): debounced layout persistence and workspace store"
```

---

### Task 11: Ações + paleta

**Files:**
- Create: `web/src/actions/fuzzy.ts`, `web/src/actions/registry.ts`, `web/src/actions/CommandPalette.tsx`
- Test: `tests/unit/web/actions.test.ts`

**Interfaces:**
- Produces:
  - `fuzzyScore(query: string, text: string): number | null`
  - `Action = { id: string; title: string; group: string; keywords?: string; run: () => void | Promise<void> }`
  - `useActions`, with state `{ actions: Action[] }` and `register(list: Action[]): () => void`
  - `filterActions(actions: Action[], query: string): Action[]`
  - `usePalette`, with state `{ open: boolean }` and `setOpen(open: boolean)`, `toggle()`
  - `<CommandPalette />`

- [ ] **Step 1: Write the failing test `tests/unit/web/actions.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fuzzyScore } from '../../../web/src/actions/fuzzy.ts';
import { filterActions, useActions, type Action } from '../../../web/src/actions/registry.ts';

const act = (id: string, title: string, keywords?: string): Action => ({ id, title, group: 'g', keywords, run: vi.fn() });
beforeEach(() => useActions.setState({ actions: [] }));

describe('fuzzyScore', () => {
  it('matches subsequences, ignoring case and accents', () => {
    expect(fuzzyScore('cfg', 'Configurações')).not.toBeNull();
    expect(fuzzyScore('notificacoes', 'Abrir Notificações')).not.toBeNull();
    expect(fuzzyScore('xyz', 'Configurações')).toBeNull();
  });
  it('ranks word starts and streaks higher', () => {
    expect(fuzzyScore('conf', 'Configurações')!).toBeGreaterThan(fuzzyScore('conf', 'abcoxnxf')!);
  });
  it('returns 0 for an empty query', () => {
    expect(fuzzyScore('', 'anything')).toBe(0);
  });
});

describe('registry', () => {
  it('registers, replaces by id and unregisters', () => {
    const off = useActions.getState().register([act('a', 'Abrir Sobre'), act('b', 'Novo espaço')]);
    useActions.getState().register([act('a', 'Abrir Sobre v2')]);
    expect(useActions.getState().actions.map((a) => a.title)).toEqual(['Novo espaço', 'Abrir Sobre v2']);
    off();
    expect(useActions.getState().actions.map((a) => a.id)).toEqual([]);
  });

  it('filters by title and keywords, best first, keeping order for empty queries', () => {
    const list = [act('1', 'Ir para Geral'), act('2', 'Abrir Configurações', 'settings opções'), act('3', 'Qualidade 3D: Eco')];
    expect(filterActions(list, '').map((a) => a.id)).toEqual(['1', '2', '3']);
    expect(filterActions(list, 'config')[0].id).toBe('2');
    expect(filterActions(list, 'settings').map((a) => a.id)).toEqual(['2']);
  });
});
```

`register` removes the ids it registered when it is called again, so the second call replaces action `a`. The `off` function from the first call removes both `a` and `b`, which is why the final list is empty.

- [ ] **Step 2: Run it to verify it fails, then implement `web/src/actions/fuzzy.ts`**

Run: `npx vitest run tests/unit/web/actions.test.ts` → FAIL.

```ts
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

export function fuzzyScore(query: string, text: string): number | null {
  const q = norm(query).replace(/\s+/g, '');
  if (!q) return 0;
  const t = norm(text);
  let from = 0;
  let streak = 0;
  let score = 0;
  for (const ch of q) {
    const i = t.indexOf(ch, from);
    if (i < 0) return null;
    streak = i === from ? streak + 1 : 0;
    const wordStart = i === 0 || t[i - 1] === ' ';
    score += 1 + streak * 2 + (wordStart ? 3 : 0);
    from = i + 1;
  }
  return score - (t.length - q.length) * 0.01;
}
```

- [ ] **Step 3: Implement `web/src/actions/registry.ts`**

```ts
import { create } from 'zustand';
import { fuzzyScore } from './fuzzy.ts';

export type Action = { id: string; title: string; group: string; keywords?: string; run: () => void | Promise<void> };

type Registry = { actions: Action[]; register(list: Action[]): () => void };

export const useActions = create<Registry>((set) => ({
  actions: [],
  register(list) {
    const ids = new Set(list.map((a) => a.id));
    set((s) => ({ actions: [...s.actions.filter((a) => !ids.has(a.id)), ...list] }));
    return () => set((s) => ({ actions: s.actions.filter((a) => !ids.has(a.id)) }));
  },
}));

export function filterActions(actions: Action[], query: string): Action[] {
  return actions
    .map((a) => ({ a, score: fuzzyScore(query, `${a.title} ${a.keywords ?? ''}`) }))
    .filter((x): x is { a: Action; score: number } => x.score !== null)
    .sort((x, y) => y.score - x.score)
    .map((x) => x.a);
}
```

Run the test → PASS.

- [ ] **Step 4: Implement `web/src/actions/CommandPalette.tsx`**

```tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { filterActions, useActions } from './registry.ts';

type PaletteState = { open: boolean; setOpen(open: boolean): void; toggle(): void };
export const usePalette = create<PaletteState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
}));

export function CommandPalette() {
  const { open, setOpen } = usePalette();
  const actions = useActions((s) => s.actions);
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => filterActions(actions, query).slice(0, 12), [actions, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSel(0);
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);

  if (!open) return null;

  const run = (i: number) => {
    const a = results[i];
    if (!a) return;
    setOpen(false);
    void a.run();
  };

  return (
    <div className="pal" role="dialog" aria-label="Paleta de comandos" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="pal-box">
        <input
          ref={input}
          value={query}
          placeholder="Digite um comando, app ou espaço…"
          aria-label="Comando"
          onChange={(e) => {
            setQuery(e.target.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, results.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            if (e.key === 'Enter') run(sel);
            if (e.key === 'Escape') setOpen(false);
          }}
        />
        <ul role="listbox">
          {results.map((a, i) => (
            <li key={a.id} role="option" aria-selected={i === sel} className={i === sel ? 'sel' : ''} onMouseEnter={() => setSel(i)} onClick={() => run(i)}>
              <b>{a.title}</b>
              <span>{a.group}</span>
            </li>
          ))}
          {results.length === 0 && <li className="empty">Nenhum comando encontrado</li>}
        </ul>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Commit**

```bash
git add web tests
git commit -m "feat(actions): fuzzy action registry and command palette"
```

---

### Task 12: Stores ao vivo

**Files:**
- Create: `web/src/notify/store.ts`, `web/src/settings/store.ts`, `web/src/telemetry/store.ts`, `web/src/scene/store.ts`, `web/src/lib/live.ts`, `web/src/lib/sound.ts`, `web/src/lib/motion.ts`
- Test: `tests/unit/web/live-stores.test.ts`

**Interfaces:**
- Consumes: `api`, `connectWs` and `WsStatus` (Task 7).
- Produces:
  - `useNotify`, with state `{ items: Notification[]; toasts: Notification[] }` and actions `load()`, `add(n)`, `dismiss(id)`, `markRead(id)`, `markAllRead()`
  - `notify(kind, title, body?): Promise<void>`
  - `useSettings`, with state `{ settings: Settings; loaded: boolean }` and actions `load()`, `update(patch)`
  - `useTelemetry`, with state `{ data: Telemetry | null; status: WsStatus; everOpen: boolean }`
  - `useScene`, with state `{ status: 'loading' | 'ready' | 'fallback'; pulses: number; cameraIndex: number; booted: boolean }` and actions `pulse()`, `setCameraIndex(i)`, `setStatus(s)`, `setBooted()`
  - `startLive(): () => void`
  - `playSound(name: 'boot' | 'open' | 'close' | 'toast' | 'whoosh'): void`
  - `useReducedMotion(): boolean` and `reducedMotionNow(): boolean`

- [ ] **Step 1: Write the failing test `tests/unit/web/live-stores.test.ts`**

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { createNotification: vi.fn(), putSettings: vi.fn(), listNotifications: vi.fn(), markRead: vi.fn() },
}));

import { DEFAULT_SETTINGS } from '../../../shared/types.ts';
import { api } from '../../../web/src/lib/api.ts';
import { notify, useNotify } from '../../../web/src/notify/store.ts';
import { useSettings } from '../../../web/src/settings/store.ts';

const n = (id: string) => ({ id, kind: 'info' as const, title: id, body: '', createdAt: '2026-10-29T00:00:00Z', read: false });

beforeEach(() => {
  useNotify.setState({ items: [], toasts: [] });
  useSettings.setState({ settings: DEFAULT_SETTINGS, loaded: true });
});

describe('notify store', () => {
  it('adds once even if the same event arrives twice', () => {
    useNotify.getState().add(n('1'));
    useNotify.getState().add(n('1'));
    expect(useNotify.getState().items).toHaveLength(1);
    expect(useNotify.getState().toasts).toHaveLength(1);
  });

  it('keeps at most 4 toasts', () => {
    for (let i = 0; i < 6; i++) useNotify.getState().add(n(String(i)));
    expect(useNotify.getState().toasts.map((t) => t.id)).toEqual(['2', '3', '4', '5']);
  });

  it('notify() falls back to a local notification when the server fails', async () => {
    vi.mocked(api.createNotification).mockRejectedValue(new Error('down'));
    await notify('error', 'Falhou');
    expect(useNotify.getState().items[0]).toMatchObject({ kind: 'error', title: 'Falhou' });
  });
});

describe('settings store', () => {
  it('applies updates optimistically and rolls back on failure', async () => {
    vi.mocked(api.createNotification).mockResolvedValue(n('x'));
    vi.mocked(api.putSettings).mockRejectedValueOnce(new Error('down'));
    const pending = useSettings.getState().update({ sound: false });
    expect(useSettings.getState().settings.sound).toBe(false);
    await pending;
    expect(useSettings.getState().settings.sound).toBe(true);
  });

  it('keeps the server result on success', async () => {
    vi.mocked(api.putSettings).mockResolvedValue({ ...DEFAULT_SETTINGS, volume: 0.8 });
    await useSettings.getState().update({ volume: 0.8 });
    expect(useSettings.getState().settings.volume).toBe(0.8);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/web/live-stores.test.ts`
Expected: FAIL, the modules are missing.

- [ ] **Step 3: Implement `web/src/notify/store.ts`**

```ts
import { create } from 'zustand';
import type { Notification, NotificationKind } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';

type NotifyState = {
  items: Notification[];
  toasts: Notification[];
  load(): Promise<void>;
  add(n: Notification): void;
  dismiss(id: string): void;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
};

export const useNotify = create<NotifyState>((set, get) => ({
  items: [],
  toasts: [],
  async load() {
    set({ items: await api.listNotifications() });
  },
  add(n) {
    if (get().items.some((x) => x.id === n.id)) return;
    set((s) => ({ items: [n, ...s.items], toasts: [...s.toasts, n].slice(-4) }));
  },
  dismiss(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  async markRead(id) {
    const updated = await api.markRead(id);
    set((s) => ({ items: s.items.map((x) => (x.id === id ? updated : x)) }));
  },
  async markAllRead() {
    for (const n of get().items.filter((x) => !x.read)) await get().markRead(n.id);
  },
}));

export async function notify(kind: NotificationKind, title: string, body = ''): Promise<void> {
  try {
    useNotify.getState().add(await api.createNotification({ kind, title, body }));
  } catch {
    useNotify.getState().add({ id: crypto.randomUUID(), kind, title, body, createdAt: new Date().toISOString(), read: false });
  }
}
```

- [ ] **Step 4: Implement `web/src/settings/store.ts`**

```ts
import { create } from 'zustand';
import { DEFAULT_SETTINGS, type Settings } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';

type SettingsState = { settings: Settings; loaded: boolean; load(): Promise<void>; update(patch: Partial<Settings>): Promise<void> };

export const useSettings = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  async load() {
    set({ settings: await api.getSettings(), loaded: true });
  },
  async update(patch) {
    const before = get().settings;
    set({ settings: { ...before, ...patch } });
    try {
      set({ settings: await api.putSettings(patch) });
    } catch {
      set({ settings: before });
      await notify('error', 'Não foi possível salvar as configurações');
    }
  },
}));
```

- [ ] **Step 5: Implement `web/src/telemetry/store.ts` and `web/src/scene/store.ts`**

```ts
// web/src/telemetry/store.ts
import { create } from 'zustand';
import type { Telemetry } from '../../../shared/types.ts';
import type { WsStatus } from '../lib/ws.ts';

type TelemetryState = { data: Telemetry | null; status: WsStatus; everOpen: boolean };
export const useTelemetry = create<TelemetryState>(() => ({ data: null, status: 'connecting', everOpen: false }));
```

```ts
// web/src/scene/store.ts
import { create } from 'zustand';

type SceneState = {
  status: 'loading' | 'ready' | 'fallback';
  pulses: number;
  cameraIndex: number;
  booted: boolean;
  pulse(): void;
  setCameraIndex(i: number): void;
  setStatus(s: SceneState['status']): void;
  setBooted(): void;
};

export const useScene = create<SceneState>((set) => ({
  status: 'loading',
  pulses: 0,
  cameraIndex: -1,
  booted: false,
  pulse: () => set((s) => ({ pulses: s.pulses + 1 })),
  setCameraIndex: (cameraIndex) => set({ cameraIndex }),
  setStatus: (status) => set({ status }),
  setBooted: () => set({ booted: true }),
}));
```

`cameraIndex = -1` means the boot camera.

- [ ] **Step 6: Implement `web/src/lib/live.ts`**

```ts
import { useNotify } from '../notify/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { connectWs } from './ws.ts';

export function startLive(): () => void {
  const conn = connectWs(
    (e) => {
      if (e.type === 'telemetry') useTelemetry.setState({ data: e.data });
      else if (e.type === 'notification') useNotify.getState().add(e.data);
    },
    (status) => useTelemetry.setState((s) => ({ status, everOpen: s.everOpen || status === 'open' })),
  );
  return () => conn.close();
}
```

- [ ] **Step 7: Implement `web/src/lib/sound.ts`**

```ts
import { useSettings } from '../settings/store.ts';

export type SoundName = 'boot' | 'open' | 'close' | 'toast' | 'whoosh';
let ctx: AudioContext | null = null;

function tone(c: AudioContext, out: GainNode, freq: number, start: number, dur: number, type: OscillatorType = 'sine', freqEnd?: number) {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, c.currentTime + start);
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, c.currentTime + start + dur);
  g.gain.setValueAtTime(0.0001, c.currentTime + start);
  g.gain.exponentialRampToValueAtTime(1, c.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  osc.connect(g).connect(out);
  osc.start(c.currentTime + start);
  osc.stop(c.currentTime + start + dur + 0.02);
}

function whoosh(c: AudioContext, out: GainNode) {
  const len = Math.floor(c.sampleRate * 0.4);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 2;
  filter.frequency.setValueAtTime(300, c.currentTime);
  filter.frequency.exponentialRampToValueAtTime(3000, c.currentTime + 0.35);
  src.buffer = buf;
  src.connect(filter).connect(out);
  src.start();
}

export function playSound(name: SoundName): void {
  const { sound, volume } = useSettings.getState().settings;
  if (!sound || volume <= 0 || typeof AudioContext === 'undefined') return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const out = ctx.createGain();
    out.gain.value = volume * 0.25;
    out.connect(ctx.destination);
    if (name === 'boot') [220, 330, 440, 660].forEach((f, i) => tone(ctx!, out, f, i * 0.07, 0.9));
    if (name === 'open') tone(ctx, out, 880, 0, 0.07, 'triangle', 1320);
    if (name === 'close') tone(ctx, out, 660, 0, 0.07, 'triangle', 440);
    if (name === 'toast') { tone(ctx, out, 1046, 0, 0.12); tone(ctx, out, 1318, 0.08, 0.14); }
    if (name === 'whoosh') whoosh(ctx, out);
  } catch {
    // audio is optional
  }
}
```

- [ ] **Step 8: Implement `web/src/lib/motion.ts`**

```ts
import { useEffect, useState } from 'react';
import { useSettings } from '../settings/store.ts';

const query = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null);

export function reducedMotionNow(): boolean {
  const pref = useSettings.getState().settings.reduceMotion;
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  return query()?.matches ?? false;
}

export function useReducedMotion(): boolean {
  const pref = useSettings((s) => s.settings.reduceMotion);
  const [system, setSystem] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const mq = query();
    if (!mq) return;
    const on = () => setSystem(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return pref === 'on' || (pref === 'system' && system);
}
```

- [ ] **Step 9: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/web/live-stores.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 10: Commit**

```bash
git add web tests
git commit -m "feat(web): live stores, notifications, settings, sounds and motion preference"
```

---

### Task 13: Apps

**Files:**
- Create: `web/src/apps/icons.tsx`, `web/src/apps/registry.tsx`, `web/src/apps/Placeholder.tsx`, `web/src/apps/Settings.tsx`, `web/src/apps/Notifications.tsx`, `web/src/apps/About.tsx`
- Test: `tests/unit/web/apps.test.tsx`

**Interfaces:**
- Consumes: the stores from Task 12, `useWorkspaces` from Task 10 and `api` from Task 7.
- Produces:
  - `AppDef = { id: string; title: string; icon: IconName; stage: Stage; singleton: boolean; size: { w: number; h: number }; component: ComponentType<{ winId: string }>; teaser?: string[] }`
  - `APPS: AppDef[]`, `appById(id): AppDef | undefined`
  - `<Icon name size? />`, `IconName`

- [ ] **Step 1: Write the failing test `tests/unit/web/apps.test.tsx`**

```tsx
// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { APPS, appById } from '../../../web/src/apps/registry.tsx';

describe('apps registry', () => {
  it('has unique ids and the E1 apps', () => {
    const ids = APPS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(APPS.filter((a) => a.stage === 'E1').map((a) => a.id)).toEqual(['settings', 'notifications', 'about']);
  });

  it('renders placeholders that announce their delivery', () => {
    const files = appById('arquivos')!;
    const C = files.component;
    render(<C winId="w" />);
    expect(screen.getByText('Chega na E3')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Arquivos' })).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/web/apps.test.tsx`
Expected: FAIL, the module is missing.

- [ ] **Step 3: Implement `web/src/apps/icons.tsx`**

```tsx
const PATHS = {
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  terminal: 'M4 17l6-6-6-6M12 19h8',
  pulse: 'M3 12h4l3-8 4 16 3-8h4',
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  branch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  list: 'M4 6h10M4 12h16M4 18h7M17 4l2 2 3-3',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  spark: 'M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5',
  plus: 'M12 5v14M5 12h14',
  min: 'M5 12h14',
  max: 'M5 5h14v14H5z',
  close: 'M6 6l12 12M18 6L6 18',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
```

- [ ] **Step 4: Implement `web/src/apps/Placeholder.tsx`**

```tsx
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
```

- [ ] **Step 5: Implement `web/src/apps/Settings.tsx`**

```tsx
import { useState } from 'react';
import type { Quality } from '../../../shared/types.ts';
import { notify } from '../notify/store.ts';
import { useSettings } from '../settings/store.ts';
import { useWorkspaces } from '../workspaces/store.ts';

const QUALITY: { id: Quality; label: string; desc: string }[] = [
  { id: 'auto', label: 'Automático', desc: 'Ajusta sozinho: pausa em segundo plano e economiza quando ocioso.' },
  { id: 'full', label: 'Completo', desc: 'Reflexos, sombras, bloom e grão. Usa mais GPU.' },
  { id: 'eco', label: 'Eco', desc: 'Sem reflexo e sem sombras, 30 fps.' },
  { id: 'off', label: 'Desligado', desc: 'Fundo estático. O sistema funciona igual.' },
];

export function SettingsApp() {
  const { settings, update } = useSettings();
  const { list, rename, remove } = useWorkspaces();
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="app settings">
      <section>
        <h3>Visual 3D</h3>
        <div className="choices">
          {QUALITY.map((q) => (
            <label key={q.id} className={settings.quality === q.id ? 'choice on' : 'choice'}>
              <input type="radio" name="quality" checked={settings.quality === q.id} onChange={() => update({ quality: q.id })} />
              <b>{q.label}</b>
              <small>{q.desc}</small>
            </label>
          ))}
        </div>
      </section>

      <section>
        <h3>Som</h3>
        <label className="row">
          <span>Sons da interface</span>
          <input type="checkbox" checked={settings.sound} onChange={(e) => update({ sound: e.target.checked })} />
        </label>
        <label className="row">
          <span>Volume · {Math.round(settings.volume * 100)}%</span>
          <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => update({ volume: Number(e.target.value) })} />
        </label>
      </section>

      <section>
        <h3>Movimento e boot</h3>
        <label className="row">
          <span>Reduzir animações</span>
          <select value={settings.reduceMotion} onChange={(e) => update({ reduceMotion: e.target.value as 'system' | 'on' | 'off' })}>
            <option value="system">Seguir o Windows</option>
            <option value="on">Sempre</option>
            <option value="off">Nunca</option>
          </select>
        </label>
        <label className="row">
          <span>Boot rápido</span>
          <input type="checkbox" checked={settings.fastBoot} onChange={(e) => update({ fastBoot: e.target.checked })} />
        </label>
      </section>

      <section>
        <h3>Espaços de trabalho</h3>
        {list.map((w) => (
          <div key={w.id} className="row">
            {editing === w.id ? (
              <input
                autoFocus
                defaultValue={w.name}
                maxLength={40}
                aria-label="Nome do espaço"
                onBlur={(e) => { void rename(w.id, e.target.value.trim() || w.name); setEditing(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(null); }}
              />
            ) : (
              <span>{w.name}</span>
            )}
            <span className="row-actions">
              <button className="btn ghost" onClick={() => setEditing(w.id)}>Renomear</button>
              <button
                className="btn danger"
                onClick={async () => {
                  if (!confirm(`Apagar o espaço "${w.name}"? As janelas dele serão fechadas.`)) return;
                  if ((await remove(w.id)) === 'last') await notify('warn', 'O último espaço não pode ser apagado');
                }}
              >
                Apagar
              </button>
            </span>
          </div>
        ))}
      </section>
    </div>
  );
}
```

- [ ] **Step 6: Implement `web/src/apps/Notifications.tsx`**

```tsx
import { useState } from 'react';
import type { NotificationKind } from '../../../shared/types.ts';
import { useNotify } from '../notify/store.ts';

const FILTERS: { id: NotificationKind | 'all'; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'info', label: 'Info' },
  { id: 'warn', label: 'Avisos' },
  { id: 'error', label: 'Erros' },
];

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function NotificationsApp() {
  const { items, markRead, markAllRead } = useNotify();
  const [filter, setFilter] = useState<NotificationKind | 'all'>('all');
  const shown = items.filter((n) => filter === 'all' || n.kind === filter);

  return (
    <div className="app notifications">
      <div className="toolbar">
        {FILTERS.map((f) => (
          <button key={f.id} className={filter === f.id ? 'chip on' : 'chip'} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
        <button className="btn ghost" style={{ marginLeft: 'auto' }} onClick={() => void markAllRead()}>
          Marcar todas como lidas
        </button>
      </div>
      {shown.length === 0 && <p className="sub">Nada por aqui.</p>}
      <ul className="nlist">
        {shown.map((n) => (
          <li key={n.id} className={`n ${n.kind} ${n.read ? 'read' : ''}`} onClick={() => !n.read && void markRead(n.id)}>
            <b>{n.title}</b>
            {n.body && <span>{n.body}</span>}
            <time>{fmt(n.createdAt)}</time>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 7: Implement `web/src/apps/About.tsx`**

```tsx
import { useEffect, useState } from 'react';
import type { SystemInfo } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';

const dur = (s: number) => `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}min`;

export function AboutApp() {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.system().then(setInfo, (e: Error) => setError(e.message));
  }, []);

  return (
    <div className="app about">
      <div className="about-head">
        <svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">
          <polygon points="32,3 58,18 58,46 32,61 6,46 6,18" fill="none" stroke="var(--y)" strokeWidth="3" />
          <text x="32" y="39" textAnchor="middle" fill="var(--y)" fontFamily="Chakra Petch" fontWeight="700" fontSize="20">DH</text>
        </svg>
        <div>
          <h2>DEVHUB OS</h2>
          <p className="sub">Estação de comando local do Nicolas</p>
        </div>
      </div>
      {error && <p className="bad">Não consegui ler as informações: {error}</p>}
      {info && (
        <dl className="kv">
          <dt>Versão</dt><dd>{info.version}</dd>
          <dt>Servidor no ar há</dt><dd>{dur(info.uptime)}</dd>
          <dt>Pasta de dados</dt><dd>{info.dataDir}</dd>
          <dt>Iniciar com o Windows</dt>
          <dd className={info.autostart ? 'ok' : 'warn'}>{info.autostart ? 'Instalado' : 'Não instalado · rode npm run autostart:install'}</dd>
        </dl>
      )}
    </div>
  );
}
```

- [ ] **Step 8: Implement `web/src/apps/registry.tsx`**

```tsx
import type { ComponentType } from 'react';
import { AboutApp } from './About.tsx';
import type { IconName } from './icons.tsx';
import { NotificationsApp } from './Notifications.tsx';
import { makePlaceholder } from './Placeholder.tsx';
import { SettingsApp } from './Settings.tsx';

export type Stage = 'E1' | 'E2' | 'E3' | 'E4' | 'E5' | 'E6';
export type AppDef = {
  id: string;
  title: string;
  icon: IconName;
  stage: Stage;
  singleton: boolean;
  size: { w: number; h: number };
  component: ComponentType<{ winId: string }>;
};

const future = (id: string, title: string, icon: IconName, stage: Stage, teaser: string[]): AppDef => ({
  id, title, icon, stage, singleton: true, size: { w: 0.4, h: 0.5 }, component: makePlaceholder(title, stage, teaser),
});

export const APPS: AppDef[] = [
  { id: 'settings', title: 'Configurações', icon: 'settings', stage: 'E1', singleton: true, size: { w: 0.42, h: 0.72 }, component: SettingsApp },
  { id: 'notifications', title: 'Notificações', icon: 'bell', stage: 'E1', singleton: true, size: { w: 0.34, h: 0.7 }, component: NotificationsApp },
  { id: 'about', title: 'Sobre', icon: 'info', stage: 'E1', singleton: true, size: { w: 0.36, h: 0.5 }, component: AboutApp },
  future('projetos', 'Projetos', 'grid', 'E2', ['ligar e desligar os servidores dos projetos', 'mostrar logs ao vivo', 'rodar scripts npm e editar variáveis de ambiente']),
  future('terminal', 'Terminal', 'terminal', 'E2', ['abrir um terminal real dentro do DEVHUB', 'ter abas por projeto']),
  future('telemetria', 'Telemetria', 'pulse', 'E2', ['mostrar CPU, RAM, GPU e rede em detalhe', 'listar processos e portas', 'encerrar processos travados']),
  future('arquivos', 'Arquivos', 'folder', 'E3', ['navegar pelas pastas dos projetos', 'pré-visualizar código, imagens e markdown', 'buscar por nome e por conteúdo']),
  future('git', 'Git & Deploy', 'branch', 'E4', ['mostrar status e diff dos repositórios', 'fazer commit e push com confirmação', 'acompanhar Vercel e migrations do Supabase']),
  future('missoes', 'Missões', 'list', 'E4', ['organizar tarefas em kanban', 'ligar checklists e specs aos projetos']),
  future('perfil', 'Perfil', 'user', 'E5', ['dar XP por commits, deploys e missões', 'mostrar nível, conquistas e chefões']),
  future('claude', 'Claude', 'spark', 'E6', ['conversar com o Claude dentro do OS', 'receber comandos de voz (Jarvis)']),
];

export const appById = (id: string): AppDef | undefined => APPS.find((a) => a.id === id);
```

- [ ] **Step 9: Run the test to verify it passes**

Run: `npx vitest run tests/unit/web/apps.test.tsx`
Expected: PASS (2 tests).

- [ ] **Step 10: Commit**

```bash
git add web tests
git commit -m "feat(apps): registry with Settings, Notifications, About and roadmap placeholders"
```

---

### Task 14: Componentes do shell

**Files:**
- Create: `web/src/wm/Window.tsx`, `web/src/wm/Desktop.tsx`, `web/src/workspaces/WorkspaceTabs.tsx`, `web/src/notify/Toasts.tsx`, `web/src/shell/fx.ts`, `web/src/shell/transitions.ts`, `web/src/shell/Sweep.tsx`, `web/src/shell/ConnectionOverlay.tsx`, `web/src/shell/Dock.tsx`, `web/src/shell/Topbar.tsx`, `web/src/shell/shortcuts.ts`, `web/src/shell/Shell.tsx`
- Modify: `web/src/styles.css` (append the shell styles)
- Test: `tests/unit/web/shell.test.tsx`

**Interfaces:**
- Consumes: everything from Tasks 7–13.
- Produces:
  - `useFx`, with state `{ sweepKey: number; leaving: boolean }`
  - `switchWorkspace(id: string): Promise<void>`
  - `openApp(appId: string): void`
  - `<Shell />`, `<Desktop />`, `<Dock />`
  - `useShortcuts()`

- [ ] **Step 1: Implement `web/src/shell/fx.ts` and `web/src/shell/transitions.ts`**

```ts
// web/src/shell/fx.ts
import { create } from 'zustand';

type Fx = { sweepKey: number; leaving: boolean; sweep(): void; setLeaving(v: boolean): void };
export const useFx = create<Fx>((set) => ({
  sweepKey: 0,
  leaving: false,
  sweep: () => set((s) => ({ sweepKey: s.sweepKey + 1 })),
  setLeaving: (leaving) => set({ leaving }),
}));
```

```ts
// web/src/shell/transitions.ts
import { appById } from '../apps/registry.tsx';
import { playSound } from '../lib/sound.ts';
import { reducedMotionNow } from '../lib/motion.ts';
import { useScene } from '../scene/store.ts';
import { useWm } from '../wm/store.ts';
import { useWorkspaces } from '../workspaces/store.ts';
import { useFx } from './fx.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function switchWorkspace(id: string): Promise<void> {
  const ws = useWorkspaces.getState();
  if (id === ws.activeId || ws.switching) return;
  const reduced = reducedMotionNow();
  const fx = useFx.getState();
  if (!reduced) fx.sweep();
  playSound('whoosh');
  useScene.getState().pulse();
  fx.setLeaving(true);
  await sleep(reduced ? 0 : 260);
  try {
    await ws.switchTo(id);
  } finally {
    fx.setLeaving(false);
  }
  useScene.getState().setCameraIndex(useWorkspaces.getState().activeIndex());
}

export function openApp(appId: string): void {
  const app = appById(appId);
  if (!app) return;
  const s = useWm.getState();
  const ids = s.order.filter((id) => s.wins[id].appId === appId);
  if (ids.length === 0) {
    s.open(appId, { singleton: app.singleton, size: app.size });
    playSound('open');
    return;
  }
  const id = ids[ids.length - 1];
  if (s.wins[id].state === 'minimized') s.restore(id);
  else if (s.focused === id) s.minimize(id);
  else s.focus(id);
}
```

- [ ] **Step 2: Implement `web/src/wm/Window.tsx`**

```tsx
import { Component, useRef, type PointerEvent as RPointerEvent, type ReactNode, type RefObject } from 'react';
import { appById } from '../apps/registry.tsx';
import { Icon } from '../apps/icons.tsx';
import { playSound } from '../lib/sound.ts';
import { clampPx, MIN_H, MIN_W, toFrac, toPx, type Area, type Rect } from './geometry.ts';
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
    >
      <div className="win-title" onPointerDown={begin('move')} onPointerMove={move} onPointerUp={end} onDoubleClick={() => wm().toggleMaximize(win.id)}>
        <Icon name={app.icon} size={15} />
        <span>{app.title}</span>
        <div className="win-btns" onPointerDown={(e) => e.stopPropagation()}>
          <button aria-label="Minimizar" onClick={() => wm().minimize(win.id)}><Icon name="min" size={14} /></button>
          <button aria-label="Maximizar" onClick={() => wm().toggleMaximize(win.id)}><Icon name="max" size={12} /></button>
          <button aria-label="Fechar" className="x" onClick={() => { playSound('close'); wm().close(win.id); }}><Icon name="close" size={14} /></button>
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
```

- [ ] **Step 3: Implement `web/src/wm/Desktop.tsx`**

```tsx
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

  const p = preview ? zoneRect(preview) : null;
  return (
    <div ref={ref} className={`desktop ${leaving ? 'leaving' : ''}`} data-testid="desktop">
      <div key={activeId ?? 'none'} className="desk-layer">
        {order.map((id, z) => wins[id] && <Window key={id} win={wins[id]} z={z} area={area} areaRef={ref} onPreview={setPreview} />)}
      </div>
      {p && <div className="snap-preview" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${p.w * 100}%`, height: `${p.h * 100}%` }} />}
    </div>
  );
}
```

- [ ] **Step 4: Implement `web/src/shell/Dock.tsx`**

```tsx
import { usePalette } from '../actions/CommandPalette.tsx';
import { Icon } from '../apps/icons.tsx';
import { APPS } from '../apps/registry.tsx';
import { useWm } from '../wm/store.ts';
import { openApp } from './transitions.ts';

export function Dock() {
  const wins = useWm((s) => s.wins);
  const focused = useWm((s) => s.focused);
  const running = new Set(Object.values(wins).map((w) => w.appId));
  const focusedApp = focused ? wins[focused]?.appId : null;

  return (
    <nav className="dock" aria-label="Dock">
      {APPS.map((a) => (
        <button
          key={a.id}
          aria-label={a.title}
          className={`${running.has(a.id) ? 'running' : ''} ${focusedApp === a.id ? 'act' : ''} ${a.stage !== 'E1' ? 'future' : ''}`}
          onClick={() => openApp(a.id)}
        >
          <Icon name={a.icon} size={21} />
          {a.stage !== 'E1' && <span className="stage">{a.stage}</span>}
          <span className="tip">{a.title}{a.stage !== 'E1' ? ` · chega na ${a.stage}` : ''}</span>
        </button>
      ))}
      <hr />
      <button aria-label="Comandos" onClick={() => usePalette.getState().toggle()}>
        <Icon name="search" size={20} />
        <span className="tip">Comandos · Ctrl K</span>
      </button>
    </nav>
  );
}
```

- [ ] **Step 5: Implement `web/src/workspaces/WorkspaceTabs.tsx`**

```tsx
import { useState } from 'react';
import { Icon } from '../apps/icons.tsx';
import { notify } from '../notify/store.ts';
import { switchWorkspace } from '../shell/transitions.ts';
import { useWorkspaces } from './store.ts';

export function WorkspaceTabs() {
  const { list, activeId, create, rename, remove, move } = useWorkspaces();
  const [editing, setEditing] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const add = async () => {
    const ws = await create(`Espaço ${list.length + 1}`);
    await switchWorkspace(ws.id);
    setEditing(ws.id);
  };

  return (
    <div className="ws-tabs" role="tablist" aria-label="Espaços de trabalho">
      {list.map((w, i) =>
        editing === w.id ? (
          <input
            key={w.id}
            className="ws-edit"
            autoFocus
            defaultValue={w.name}
            maxLength={40}
            aria-label="Nome do espaço"
            onFocus={(e) => e.target.select()}
            onBlur={(e) => { void rename(w.id, e.target.value.trim() || w.name); setEditing(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(null); }}
          />
        ) : (
          <button
            key={w.id}
            role="tab"
            aria-selected={w.id === activeId}
            className={w.id === activeId ? 'act' : ''}
            draggable
            title="Clique para abrir · duplo clique renomeia · botão direito apaga"
            onClick={() => void switchWorkspace(w.id)}
            onDoubleClick={() => setEditing(w.id)}
            onContextMenu={async (e) => {
              e.preventDefault();
              if (!confirm(`Apagar o espaço "${w.name}"? As janelas dele serão fechadas.`)) return;
              if ((await remove(w.id)) === 'last') await notify('warn', 'O último espaço não pode ser apagado');
            }}
            onDragStart={() => setDragId(w.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => { if (dragId && dragId !== w.id) void move(dragId, i); setDragId(null); }}
          >
            <small>{i + 1}</small>
            {w.name}
          </button>
        ),
      )}
      <button className="ws-add" aria-label="Novo espaço" onClick={() => void add()}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  );
}
```

- [ ] **Step 6: Implement `web/src/shell/Topbar.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { usePalette } from '../actions/CommandPalette.tsx';
import { Icon } from '../apps/icons.tsx';
import { useNotify } from '../notify/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { WorkspaceTabs } from '../workspaces/WorkspaceTabs.tsx';
import { openApp } from './transitions.ts';

const gb = (b: number) => (b / 1024 ** 3).toFixed(1);

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);
  return <b>{now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b>;
}

export function Topbar() {
  const { data, status } = useTelemetry();
  const unread = useNotify((s) => s.items.filter((n) => !n.read).length);
  const live = status === 'open' && data;
  const ramPct = live ? (data.ramUsed / data.ramTotal) * 100 : 0;

  return (
    <header className="topbar">
      <div className="brand" aria-label="DEVHUB OS">
        <svg viewBox="0 0 64 64" width="26" height="26" aria-hidden="true"><polygon points="32,3 58,18 58,46 32,61 6,46 6,18" fill="none" stroke="var(--y)" strokeWidth="5" /></svg>
        <span>DEVHUB</span>
      </div>
      <WorkspaceTabs />
      <button className="search" onClick={() => usePalette.getState().setOpen(true)}>
        <Icon name="search" size={15} />
        Buscar ou executar um comando…
        <kbd>Ctrl K</kbd>
      </button>
      <div className="chips">
        <div className="chip" title="Uso de CPU">CPU <i className="mini"><i style={{ width: `${live ? data.cpu : 0}%` }} /></i><b>{live ? `${data.cpu}%` : '--'}</b></div>
        <div className="chip" title="Memória em uso">RAM <i className="mini y"><i style={{ width: `${ramPct}%` }} /></i><b>{live ? `${gb(data.ramUsed)}G` : '--'}</b></div>
        <button className="chip bell" aria-label={`Notificações (${unread} não lidas)`} onClick={() => openApp('notifications')}>
          <Icon name="bell" size={15} />
          {unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
        </button>
        <div className="chip"><Clock /></div>
      </div>
    </header>
  );
}
```

- [ ] **Step 7: Implement `web/src/notify/Toasts.tsx`, `web/src/shell/Sweep.tsx` and `web/src/shell/ConnectionOverlay.tsx`**

```tsx
// web/src/notify/Toasts.tsx
import { useEffect, useRef } from 'react';
import type { Notification } from '../../../shared/types.ts';
import { playSound } from '../lib/sound.ts';
import { useScene } from '../scene/store.ts';
import { useNotify } from './store.ts';

function Toast({ n }: { n: Notification }) {
  const remaining = useRef(4000);
  const started = useRef(Date.now());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismiss = () => useNotify.getState().dismiss(n.id);
  const start = () => {
    started.current = Date.now();
    timer.current = setTimeout(dismiss, remaining.current);
  };
  const pause = () => {
    if (timer.current) clearTimeout(timer.current);
    remaining.current -= Date.now() - started.current;
  };
  useEffect(() => {
    playSound('toast');
    useScene.getState().pulse();
    start();
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []);
  return (
    <div className={`toast ${n.kind}`} role="status" onMouseEnter={pause} onMouseLeave={start} onClick={dismiss}>
      <b>{n.title}</b>
      {n.body && <small>{n.body}</small>}
    </div>
  );
}

export function Toasts() {
  const toasts = useNotify((s) => s.toasts);
  return <div className="toasts">{toasts.map((n) => <Toast key={n.id} n={n} />)}</div>;
}
```

```tsx
// web/src/shell/Sweep.tsx
import { useFx } from './fx.ts';

export function Sweep() {
  const key = useFx((s) => s.sweepKey);
  return key > 0 ? <div key={key} className="sweep run" aria-hidden="true" /> : null;
}
```

```tsx
// web/src/shell/ConnectionOverlay.tsx
import { useTelemetry } from '../telemetry/store.ts';

export function ConnectionOverlay() {
  const { status, everOpen } = useTelemetry();
  if (!everOpen || status === 'open') return null;
  return (
    <div className="conn-lost" role="alert">
      <b>Conexão perdida</b>
      <span>Reconectando ao servidor do DEVHUB…</span>
    </div>
  );
}
```

- [ ] **Step 8: Implement `web/src/shell/shortcuts.ts`**

```ts
import { useEffect } from 'react';
import { usePalette } from '../actions/CommandPalette.tsx';
import { useActions } from '../actions/registry.ts';
import { APPS } from '../apps/registry.tsx';
import { useSettings } from '../settings/store.ts';
import { keySnap } from '../wm/snap.ts';
import { useWm } from '../wm/store.ts';
import { useWorkspaces } from '../workspaces/store.ts';
import { openApp, switchWorkspace } from './transitions.ts';

const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest('input, textarea, select');
      if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        usePalette.getState().toggle();
        return;
      }
      if (typing || usePalette.getState().open) return;
      const { list, activeId } = useWorkspaces.getState();
      if (e.ctrlKey && !e.altKey && /^[1-9]$/.test(e.key)) {
        const ws = list[Number(e.key) - 1];
        if (ws) { e.preventDefault(); void switchWorkspace(ws.id); }
        return;
      }
      if (e.ctrlKey && e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        const i = list.findIndex((w) => w.id === activeId);
        const next = list[(i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
        void switchWorkspace(next.id);
        return;
      }
      if (e.altKey && !e.ctrlKey && ARROWS.has(e.key)) {
        const wm = useWm.getState();
        const id = wm.focused;
        if (!id) return;
        e.preventDefault();
        const w = wm.wins[id];
        const current = w.state === 'maximized' ? 'max' : w.snap;
        const r = keySnap(current, e.key as 'ArrowLeft');
        if (r === 'restore') wm.restore(id);
        else if (r === 'minimize') wm.minimize(id);
        else wm.snapTo(id, r);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
}

export function useCoreActions(): void {
  const list = useWorkspaces((s) => s.list);
  useEffect(() => {
    const settings = useSettings.getState();
    const actions = [
      ...APPS.map((a) => ({ id: `app:${a.id}`, title: `Abrir ${a.title}`, group: a.stage === 'E1' ? 'app' : `app · ${a.stage}`, run: () => openApp(a.id) })),
      ...list.map((w, i) => ({ id: `ws:${w.id}`, title: `Ir para ${w.name}`, group: `espaço · Ctrl ${i + 1}`, run: () => switchWorkspace(w.id) })),
      { id: 'ws:new', title: 'Novo espaço', group: 'espaço', run: async () => { const ws = await useWorkspaces.getState().create(`Espaço ${useWorkspaces.getState().list.length + 1}`); await switchWorkspace(ws.id); } },
      { id: 'q:auto', title: 'Qualidade 3D: Automático', group: 'visual', run: () => settings.update({ quality: 'auto' }) },
      { id: 'q:full', title: 'Qualidade 3D: Completo', group: 'visual', run: () => settings.update({ quality: 'full' }) },
      { id: 'q:eco', title: 'Qualidade 3D: Eco', group: 'visual', run: () => settings.update({ quality: 'eco' }) },
      { id: 'q:off', title: 'Qualidade 3D: Desligado', group: 'visual', run: () => settings.update({ quality: 'off' }) },
      { id: 'sound', title: 'Ligar ou desligar sons', group: 'som', keywords: 'audio mudo', run: () => useSettings.getState().update({ sound: !useSettings.getState().settings.sound }) },
    ];
    return useActions.getState().register(actions);
  }, [list]);
}
```

- [ ] **Step 9: Implement `web/src/shell/Shell.tsx`**

```tsx
import { CommandPalette } from '../actions/CommandPalette.tsx';
import { Toasts } from '../notify/Toasts.tsx';
import { Desktop } from '../wm/Desktop.tsx';
import { ConnectionOverlay } from './ConnectionOverlay.tsx';
import { Dock } from './Dock.tsx';
import { useCoreActions, useShortcuts } from './shortcuts.ts';
import { Sweep } from './Sweep.tsx';
import { Topbar } from './Topbar.tsx';

export function Shell() {
  useShortcuts();
  useCoreActions();
  return (
    <div className="shell">
      <Topbar />
      <Dock />
      <Desktop />
      <Sweep />
      <Toasts />
      <CommandPalette />
      <ConnectionOverlay />
    </div>
  );
}
```

- [ ] **Step 10: Append the shell styles to `web/src/styles.css`**

```css
/* ───── shell ───── */
.shell { position: fixed; inset: 0; z-index: 3; animation: shell-in 0.8s var(--ease) both; }
@keyframes shell-in { from { opacity: 0; } }

.topbar { position: absolute; top: 12px; left: 12px; right: 12px; height: 44px; display: flex; align-items: center; gap: 12px; }
.brand { display: flex; align-items: center; gap: 8px; font: 700 16px var(--head); letter-spacing: 1px; color: var(--y); padding-right: 6px; }
.ws-tabs { display: flex; gap: 4px; align-items: center; min-width: 0; overflow-x: auto; }
.ws-tabs button[role='tab'] { display: flex; gap: 8px; align-items: baseline; padding: 8px 14px; background: var(--card); border: 1px solid var(--line); color: var(--sub); font: 600 13px var(--head); letter-spacing: 0.5px; white-space: nowrap; }
.ws-tabs button[role='tab'] small { font: 500 11px var(--mono); color: var(--mute); }
.ws-tabs button[role='tab']:hover { color: var(--txt); }
.ws-tabs button.act { color: #0b0508; background: var(--y); border-color: var(--y); }
.ws-tabs button.act small { color: rgba(11, 5, 8, 0.6); }
.ws-edit { width: 150px; padding: 7px 10px; background: #000; border: 1px solid var(--y); color: var(--txt); }
.ws-add { width: 34px; height: 34px; display: grid; place-items: center; background: var(--card); border: 1px dashed var(--line); color: var(--sub); }
.ws-add:hover { color: var(--y); border-color: var(--y); }
.search { flex: 1; max-width: 460px; margin-left: auto; display: flex; align-items: center; gap: 10px; padding: 9px 14px; background: var(--card); border: 1px solid var(--line); color: var(--sub); text-align: left; }
.search:hover { border-color: rgba(252, 238, 10, 0.4); }
.search kbd { margin-left: auto; font: 500 11px var(--mono); padding: 2px 6px; border: 1px solid var(--line); }
.chips { display: flex; gap: 6px; }
.chip { position: relative; display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: var(--card); border: 1px solid var(--line); font-size: 12px; color: var(--sub); white-space: nowrap; }
.chip b { color: var(--txt); font-weight: 500; }
.mini { display: block; width: 44px; height: 6px; background: rgba(255, 255, 255, 0.08); }
.mini i { display: block; height: 100%; background: var(--cyan); transition: width 0.6s; }
.mini.y i { background: var(--y); }
.badge { position: absolute; top: -6px; right: -6px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; background: var(--red2); color: #fff; font-size: 11px; display: grid; place-items: center; }

.dock { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; gap: 4px; padding: 8px 6px; background: var(--card); border: 1px solid var(--line); clip-path: polygon(0 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%); z-index: 5; }
.dock button { position: relative; width: 48px; height: 46px; display: grid; place-items: center; color: var(--sub); }
.dock button:hover { color: var(--txt); background: var(--card2); }
.dock button.future { color: var(--mute); }
.dock button.running::after { content: ''; position: absolute; right: 4px; top: 50%; width: 4px; height: 4px; margin-top: -2px; background: var(--cyan); border-radius: 50%; }
.dock button.act { color: var(--y); background: rgba(252, 238, 10, 0.08); }
.dock button.act::before { content: ''; position: absolute; left: -6px; top: 10px; bottom: 10px; width: 3px; background: var(--y); box-shadow: 0 0 10px var(--y); }
.dock .stage { position: absolute; right: 2px; bottom: 1px; font: 600 10px var(--head); color: var(--mute); }
.dock .tip { position: absolute; left: 60px; white-space: nowrap; background: #000; border: 1px solid var(--line); padding: 5px 10px; font-size: 12px; color: var(--txt); opacity: 0; transform: translateX(-6px); transition: 0.15s; pointer-events: none; }
.dock button:hover .tip, .dock button:focus-visible .tip { opacity: 1; transform: none; }
.dock hr { border: 0; height: 1px; background: var(--line); margin: 4px 6px; }

.desktop { position: absolute; top: 68px; left: 84px; right: 12px; bottom: 12px; transition: opacity 0.25s, filter 0.25s; }
.desktop.leaving { opacity: 0; filter: blur(6px); }
.desk-layer { position: absolute; inset: 0; }
.snap-preview { position: absolute; z-index: 999; background: rgba(252, 238, 10, 0.08); border: 1px solid rgba(252, 238, 10, 0.6); box-shadow: inset 0 0 40px rgba(252, 238, 10, 0.15); pointer-events: none; transition: all 0.15s var(--ease); }

.win { position: absolute; display: flex; flex-direction: column; background: var(--card); border: 1px solid var(--line); box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55); backdrop-filter: blur(10px); clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%); transition: left 0.2s var(--ease), top 0.2s var(--ease), width 0.2s var(--ease), height 0.2s var(--ease); animation: win-in 0.5s var(--ease) both; animation-delay: calc(var(--i, 0) * 60ms); }
.win.dragging { transition: none; }
.win::before { content: ''; position: absolute; left: 0; top: 0; width: 40px; height: 2px; background: var(--y); }
.win.focused { border-color: rgba(252, 238, 10, 0.55); }
@keyframes win-in { from { opacity: 0; transform: translateY(10px) scale(0.98); clip-path: inset(0 100% 0 0); } }
.win-title { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 6px 0 12px; color: var(--sub); font: 600 13px var(--head); letter-spacing: 0.5px; cursor: grab; user-select: none; border-bottom: 1px solid var(--line); flex: none; }
.win.focused .win-title { color: var(--y); }
.win-btns { margin-left: auto; display: flex; gap: 2px; }
.win-btns button { width: 30px; height: 26px; display: grid; place-items: center; color: var(--sub); }
.win-btns button:hover { background: rgba(255, 255, 255, 0.08); color: var(--txt); }
.win-btns button.x:hover { background: var(--red2); color: #fff; }
.win-body { flex: 1; overflow: auto; min-height: 0; }
.rz { position: absolute; z-index: 2; }
.rz-n, .rz-s { left: 8px; right: 8px; height: 6px; cursor: ns-resize; } .rz-n { top: -3px; } .rz-s { bottom: -3px; }
.rz-e, .rz-w { top: 8px; bottom: 8px; width: 6px; cursor: ew-resize; } .rz-e { right: -3px; } .rz-w { left: -3px; }
.rz-ne, .rz-nw, .rz-se, .rz-sw { width: 12px; height: 12px; }
.rz-ne { top: -3px; right: -3px; cursor: nesw-resize; } .rz-sw { bottom: -3px; left: -3px; cursor: nesw-resize; }
.rz-nw { top: -3px; left: -3px; cursor: nwse-resize; } .rz-se { bottom: -3px; right: -3px; cursor: nwse-resize; }

.app { padding: 16px 18px; }
.app h2 { font-size: 20px; margin: 8px 0 6px; }
.app h3 { font-size: 15px; color: var(--y); margin-bottom: 10px; }
.app section { margin-bottom: 20px; }
.sub { color: var(--sub); }
.pill { display: inline-block; font: 600 11px var(--head); letter-spacing: 1px; padding: 2px 8px; border: 1px solid rgba(252, 238, 10, 0.45); color: var(--y); }
.placeholder ul { margin: 12px 0 0 18px; color: var(--txt); line-height: 1.9; }
.btn { display: inline-flex; align-items: center; gap: 6px; font: 600 12px var(--head); letter-spacing: 0.5px; padding: 7px 14px; color: #0b0508; background: var(--y); clip-path: polygon(0 0, 100% 0, 100% 65%, 88% 100%, 0 100%); }
.btn:hover { filter: brightness(1.1); }
.btn.ghost { color: var(--txt); background: rgba(255, 255, 255, 0.08); }
.btn.danger { color: #fff; background: var(--red2); }
.choices { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.choice { display: flex; flex-direction: column; gap: 4px; padding: 12px; background: var(--card2); border: 1px solid var(--line); cursor: pointer; }
.choice input { position: absolute; opacity: 0; pointer-events: none; }
.choice.on { border-color: var(--y); background: rgba(252, 238, 10, 0.06); }
.choice small { color: var(--sub); font-size: 12px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 0; border-bottom: 1px solid var(--line); }
.row-actions { display: flex; gap: 6px; }
.row select, .row input[type='text'], .row input:not([type]) { background: #000; border: 1px solid var(--line); padding: 5px 8px; color: var(--txt); }
.row input[type='checkbox'] { width: 18px; height: 18px; accent-color: var(--y); }
.row input[type='range'] { accent-color: var(--y); width: 160px; }
.toolbar { display: flex; gap: 6px; align-items: center; margin-bottom: 12px; }
.toolbar .chip { cursor: pointer; }
.toolbar .chip.on { color: #0b0508; background: var(--y); border-color: var(--y); }
.nlist { list-style: none; display: flex; flex-direction: column; gap: 6px; }
.n { display: grid; gap: 2px; padding: 10px 12px; background: var(--card2); border-left: 3px solid var(--cyan); cursor: pointer; }
.n.warn { border-left-color: var(--y); } .n.error { border-left-color: var(--red); }
.n.read { opacity: 0.6; cursor: default; }
.n span { color: var(--sub); } .n time { color: var(--mute); font-size: 12px; }
.about-head { display: flex; gap: 14px; align-items: center; margin-bottom: 16px; }
.kv { display: grid; grid-template-columns: auto 1fr; gap: 10px 16px; }
.kv dt { color: var(--sub); } .kv dd { word-break: break-all; }
.crashed { text-align: center; padding-top: 40px; }

.sweep { position: fixed; inset: 0; z-index: 6; pointer-events: none; }
.sweep::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 2px; background: var(--y); box-shadow: 0 0 24px 4px rgba(252, 238, 10, 0.6); }
.sweep::after { content: ''; position: absolute; left: 0; right: 0; top: -120px; height: 120px; background: linear-gradient(transparent, rgba(252, 238, 10, 0.12)); }
.sweep.run { animation: sweep 0.75s var(--ease) forwards; }
@keyframes sweep { 0% { opacity: 1; transform: translateY(-2%); } 90% { opacity: 1; } 100% { opacity: 0; transform: translateY(100%); } }

.toasts { position: fixed; right: 16px; bottom: 16px; z-index: 40; display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
.toast { display: grid; gap: 2px; min-width: 300px; max-width: 420px; padding: 12px 16px; background: #0e0a0e; border: 1px solid var(--line); border-left: 3px solid var(--cyan); box-shadow: 0 14px 40px rgba(0, 0, 0, 0.6); cursor: pointer; animation: toast-in 0.45s var(--ease); }
.toast.warn { border-left-color: var(--y); } .toast.error { border-left-color: var(--red); }
.toast b { font: 600 14px var(--head); } .toast small { color: var(--sub); font-size: 12px; }
@keyframes toast-in { from { opacity: 0; transform: translateX(40px); } }

.pal { position: fixed; inset: 0; z-index: 30; display: flex; align-items: flex-start; justify-content: center; padding-top: 14vh; background: rgba(5, 0, 8, 0.6); backdrop-filter: blur(4px); }
.pal-box { width: min(640px, calc(100vw - 32px)); background: #0e0a0e; border: 1px solid rgba(252, 238, 10, 0.4); box-shadow: 0 30px 80px rgba(0, 0, 0, 0.7); animation: pop 0.2s var(--ease); }
@keyframes pop { from { opacity: 0; transform: translateY(-10px) scale(0.98); } }
.pal-box input { width: 100%; padding: 16px 18px; background: none; border: 0; border-bottom: 1px solid var(--line); color: var(--txt); font: 500 16px var(--mono); outline: none; }
.pal-box ul { list-style: none; max-height: 360px; overflow: auto; padding: 6px; }
.pal-box li { display: flex; justify-content: space-between; gap: 12px; padding: 10px 12px; cursor: pointer; color: var(--sub); }
.pal-box li b { color: var(--txt); font-weight: 500; }
.pal-box li.sel { background: rgba(252, 238, 10, 0.08); color: var(--y); }
.pal-box li.sel b { color: var(--y); }
.pal-box li.empty { cursor: default; }

.conn-lost { position: fixed; left: 50%; top: 70px; transform: translateX(-50%); z-index: 45; display: flex; gap: 12px; align-items: center; padding: 12px 18px; background: #1a0008; border: 1px solid var(--red2); color: var(--txt); }
.conn-lost b { color: var(--red); font-family: var(--head); }

@media (prefers-reduced-motion: reduce) {
  .win, .toast, .pal-box, .shell { animation: none; }
  .win { transition: none; }
}
```

- [ ] **Step 11: Write the test `tests/unit/web/shell.test.tsx`**

```tsx
// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { Dock } from '../../../web/src/shell/Dock.tsx';
import { Desktop } from '../../../web/src/wm/Desktop.tsx';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

beforeEach(() => resetWm());

describe('dock + desktop', () => {
  it('opens an app, minimizes it on second click and restores on third', () => {
    render(<><Dock /><Desktop /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Sobre' }));
    const win = screen.getByRole('dialog', { name: 'Sobre' });
    expect(win.dataset.state).toBe('normal');
    fireEvent.click(screen.getByRole('button', { name: 'Sobre' }));
    expect(useWm.getState().wins[useWm.getState().order[0]].state).toBe('minimized');
    fireEvent.click(screen.getByRole('button', { name: 'Sobre' }));
    expect(screen.getByRole('dialog', { name: 'Sobre' }).dataset.state).toBe('normal');
  });

  it('maximizes on title double click and closes from the button', () => {
    render(<><Dock /><Desktop /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    const title = screen.getByRole('dialog', { name: 'Configurações' }).querySelector('.win-title')!;
    fireEvent.doubleClick(title);
    expect(screen.getByRole('dialog', { name: 'Configurações' }).dataset.state).toBe('maximized');
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Fechar' })));
    expect(screen.queryByRole('dialog', { name: 'Configurações' })).toBeNull();
  });
});
```

The About app calls `api.system()` on mount. In jsdom, `fetch` to a relative URL rejects, and the app shows its error line. That is fine for this test.

- [ ] **Step 12: Run all unit tests, the typecheck and the build**

Run: `npm test`, then `npm run typecheck`, then `npm run build`
Expected: all three succeed.

- [ ] **Step 13: Commit**

```bash
git add web tests
git commit -m "feat(shell): windows, desktop, dock, topbar, tabs, toasts, palette and shortcuts"
```
