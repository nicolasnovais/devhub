import { useEffect, useState } from 'react';
import type { PushPreview } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { newTerminalTab } from '../terminal/actions.ts';
import { GitError, locked } from './CommitBox.tsx';
import { PushDialog } from './PushDialog.tsx';
import { useGit } from './store.ts';

const OP_LABEL = { merge: 'merge', rebase: 'rebase', 'cherry-pick': 'cherry-pick', revert: 'revert' } as const;

export function SyncBar() {
  const { path, status, busy, progress, error, run, refresh } = useGit();
  // The preview belongs to the repo it was made for.
  const [pending, setPending] = useState<{ path: string; preview: PushPreview } | null>(null);
  // What the dialog listed is out of date once either of these moves.
  useEffect(() => setPending(null), [path, status?.branch, status?.ahead]);
  if (!path || !status) return <><div className="git-sync"><span data-testid="git-branch">…</span></div><GitError /></>;
  const preview = pending?.path === path ? pending.preview : null;
  const blocked = locked(status) || !!busy;
  const openTerminal = () => void newTerminalTab({ cwd: path, projectPath: path });
  const askPush = async () => {
    let p = null as PushPreview | null;
    await run('Push', async () => {
      p = await api.gitPushPreview(path);
    });
    // Opened only now: the refresh at the end of run must not count as a change under the dialog.
    if (p && useGit.getState().path === path) setPending({ path, preview: p });
  };
  const send = (name: string | undefined) => {
    if (!pending || pending.path !== path) return;
    const { branch, target, head } = pending.preview;
    setPending(null);
    void run('Push', () => api.gitPush(path, name, { expectedBranch: branch, expectedTarget: target, expectedHead: head }));
  };
  return (
    <>
      <div className="git-sync">
        <span data-testid="git-branch" className="git-branch">{status.branch ?? 'HEAD destacado'}</span>
        {status.upstream && <small>{status.upstream} ↑{status.ahead} ↓{status.behind}</small>}
        <span className="git-progress">{busy && !progress ? `${busy}…` : progress}</span>
        <button className="btn ghost" disabled={!!busy} onClick={() => void refresh()}>Atualizar</button>
        {status.hasOrigin && <button className="btn ghost" disabled={!!busy} onClick={() => void run('Fetch', () => api.gitFetch(path))}>Fetch</button>}
        {status.hasOrigin && <button className="btn ghost" disabled={blocked} onClick={() => void run('Pull', () => api.gitPull(path))}>Pull</button>}
        {status.hasOrigin && <button className="btn" disabled={blocked || !status.branch} onClick={() => void askPush()}>Push</button>}
      </div>
      <GitError />
      {status.operation && (
        <div className="git-band" role="alert">
          Há um {OP_LABEL[status.operation]} em andamento. Termine no terminal: commit, pull, push e troca de branch ficam bloqueados.
          <button className="btn ghost" onClick={openTerminal}>Abrir terminal</button>
        </div>
      )}
      {!status.operation && error?.title === 'Pull' && <button className="btn ghost" onClick={openTerminal}>Abrir terminal</button>}
      {preview && <PushDialog preview={preview} onCancel={() => setPending(null)} onSend={send} />}
    </>
  );
}
