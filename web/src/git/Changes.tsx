import { lazy, Suspense } from 'react';
import type { GitFile } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { CommitBox, GitError } from './CommitBox.tsx';
import { useGit } from './store.ts';

const DiffPane = lazy(() => import('./DiffPane.tsx'));

function FileRow({ f, staged }: { f: GitFile; staged: boolean }) {
  const { path, selected, pick, run, busy } = useGit();
  const on = selected?.file === f.path && selected.staged === staged;
  const act = staged ? 'Unstage' : 'Stage';
  return (
    <li className={on ? 'on' : ''}>
      <button className={`git-file st-${f.status === '?' ? 'u' : f.status.toLowerCase()}`} onClick={() => void pick(f.path, staged)}>
        <b>{f.status === '?' ? 'U' : f.status}</b> <span>{f.path}</span>
      </button>
      <button className="btn ghost" aria-label={`${act} ${f.path}`} disabled={!!busy} onClick={() => void run(act, () => (staged ? api.gitUnstage(path!, [f.path]) : api.gitStage(path!, [f.path])))}>{staged ? '−' : '+'}</button>
    </li>
  );
}

function Diff() {
  const { path, diff, selected, run, busy } = useGit();
  if (!selected) return <p className="sub">Escolha um arquivo para ver o diff.</p>;
  if (!diff) return <p className="sub">Carregando…</p>;
  const { file, staged, diffHash } = diff;
  return (
    <div className="git-diff">
      <h4 className="path">{file}</h4>
      {diff.binary && <p className="sub">Arquivo binário: só stage inteiro.</p>}
      {diff.tooLarge && <p className="sub">Diff acima de 1 MB: só stage inteiro.</p>}
      {!diff.wholeOnly && (
        <ul className="git-hunks">
          {diff.hunks.map((h) => (
            <li key={h.index}>
              <code>{h.header}</code>
              <button
                className="btn ghost" disabled={!!busy} aria-label={`${staged ? 'Unstage' : 'Stage'} trecho ${h.index + 1}`}
                onClick={() => void run('Trecho', () => (staged ? api.gitUnstageHunk(path!, file, h.index, diffHash) : api.gitStageHunk(path!, file, h.index, diffHash)))}
              >{staged ? 'Unstage' : 'Stage'}</button>
            </li>
          ))}
        </ul>
      )}
      {!diff.binary && !diff.tooLarge && <Suspense fallback={<p className="sub">Carregando…</p>}><DiffPane oldText={diff.oldText} newText={diff.newText} file={file} /></Suspense>}
    </div>
  );
}

export function Changes() {
  const { path, status, run, busy } = useGit();
  if (!status) return <div className="git-pane"><GitError /></div>;
  const unstaged = [...status.unstaged, ...status.untracked];
  return (
    <div className="git-pane git-changes">
      <div className="git-lists">
        <GitError />
        {status.conflicted.length > 0 && <ul className="git-conflicts">{status.conflicted.map((f) => <li key={f.path}>{f.path}</li>)}</ul>}
        <section data-testid="git-staged">
          <h4>Staged ({status.staged.length})</h4>
          <ul>{status.staged.map((f) => <FileRow key={f.path} f={f} staged />)}</ul>
        </section>
        <section data-testid="git-unstaged">
          <h4>Não staged ({unstaged.length})</h4>
          {unstaged.length > 0 && <button className="btn ghost" disabled={!!busy} onClick={() => void run('Stage', () => api.gitStage(path!, unstaged.map((f) => f.path)))}>Stage tudo</button>}
          <ul>{unstaged.map((f) => <FileRow key={f.path} f={f} staged={false} />)}</ul>
        </section>
        <CommitBox />
      </div>
      <Diff />
    </div>
  );
}
