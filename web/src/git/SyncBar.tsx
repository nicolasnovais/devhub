import { useGit } from './store.ts';

export function SyncBar() {
  const status = useGit((s) => s.status);
  return (
    <div className="git-pane">
      <span data-testid="git-branch">{status?.branch ?? 'HEAD destacado'}</span>
    </div>
  );
}
