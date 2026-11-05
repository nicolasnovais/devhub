import { api } from '../lib/api.ts';
import { useGit } from './store.ts';

export const locked = (s: { operation: unknown; branch: string | null; hasCommits: boolean } | null): boolean =>
  !s || s.operation !== null || (s.branch === null && s.hasCommits);

export function GitError() {
  const { error, dismiss } = useGit();
  if (!error) return null;
  return (
    <div className="git-error" role="alert">
      <strong>{error.title}: {error.message}</strong>
      {error.output && <pre>{error.output}</pre>}
      <button className="btn ghost" onClick={dismiss}>Fechar</button>
    </div>
  );
}

export function CommitBox() {
  const { path, status, busy, run, drafts, setDraft } = useGit();
  const message = (path && drafts[path.toLowerCase()]) || '';
  const title = message.split('\n')[0];
  const ready = !!message.trim() && !!status?.staged.length && !locked(status) && !busy;
  const commit = async () => {
    if (!ready || !path) return;
    if (await run('Commit', () => api.gitCommit(path, message))) setDraft(path, '');
  };
  return (
    <div className="git-commit">
      <textarea
        aria-label="Mensagem do commit" rows={3} placeholder="Mensagem do commit" value={message}
        onChange={(e) => path && setDraft(path, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.ctrlKey) void commit();
        }}
      />
      <div className="git-commit-row">
        <small className={title.length > 72 ? 'warn' : ''}>{title.length}{title.length > 72 ? ' caracteres: título acima de 72' : ''}</small>
        <button className="btn" disabled={!ready} onClick={() => void commit()}>Commit</button>
      </div>
    </div>
  );
}
