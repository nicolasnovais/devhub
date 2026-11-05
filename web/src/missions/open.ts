import { useWm } from '../wm/store.ts';
import { useMissions } from './store.ts';

export function openMissions(project?: string): void {
  useWm.getState().open('missoes', { singleton: true, size: { w: 0.78, h: 0.82 }, props: {} });
  if (project) useMissions.getState().set({ project, showArchived: false });
}
