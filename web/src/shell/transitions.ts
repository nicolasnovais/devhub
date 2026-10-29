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
