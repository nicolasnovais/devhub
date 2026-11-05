import { useWm } from '../wm/store.ts';
import { useGit } from './store.ts';

export function openGit(path?: string): void {
  useWm.getState().open('git', { singleton: true, size: { w: 0.72, h: 0.82 }, props: {} });
  if (path) void useGit.getState().select(path);
}

export function openGitCommit(path: string, hash: string): void {
  openGit(path);
  useGit.setState({ tab: 'history', focusCommit: hash });
}
