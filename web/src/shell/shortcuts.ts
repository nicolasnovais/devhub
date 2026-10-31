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
        e.preventDefault();
        const id = wm.focused;
        if (!id) return;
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
      ...APPS.filter((a) => a.dock !== false).map((a) => ({ id: `app:${a.id}`, title: `Abrir ${a.title}`, group: a.future ? `app · ${a.stage}` : 'app', run: () => openApp(a.id) })),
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
