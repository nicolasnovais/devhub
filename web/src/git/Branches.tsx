import { useCallback, useEffect, useState } from 'react';
import type { GitBranch } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { GitError } from './CommitBox.tsx';
import { useGit } from './store.ts';

export function Branches() {
  const { path, status, run, busy } = useGit();
  const [list, setList] = useState<GitBranch[]>([]);
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const load = useCallback(() => {
    if (path) void api.gitBranches(path).then(setList, () => setList([]));
  }, [path]);
  useEffect(load, [load]);
  const blocked = !!busy || (status ? status.operation !== null : false);
  const change = async (label: string, fn: () => Promise<unknown>) => {
    const ok = await run(label, fn);
    load();
    return ok;
  };
  const row = (b: GitBranch) => (
    <li key={b.name} className={b.current ? 'on' : ''}>
      <span>{b.name}</span>
      {b.upstream && <small>{b.upstream}</small>}
      {!b.current && <button className="btn ghost" disabled={blocked} aria-label={`Trocar para ${b.name}`} onClick={() => void change('Trocar branch', () => api.gitSwitch(path!, b.name))}>Trocar</button>}
    </li>
  );
  return (
    <div className="git-pane git-branches">
      <GitError />
      <div className="git-new-branch">
        <input aria-label="Nova branch" placeholder="Nova branch" value={name} onChange={(e) => setName(e.target.value)} />
        <select aria-label="A partir de" value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">HEAD atual</option>
          {list.map((b) => <option key={b.name} value={b.name}>{b.name} ({b.remote ? 'remota' : 'local'})</option>)}
        </select>
        <button className="btn" disabled={!name.trim() || blocked} onClick={() => void change('Criar branch', () => api.gitCreateBranch(path!, name.trim(), from || undefined)).then((ok) => ok && setName(''))}>Criar</button>
      </div>
      <h4>Locais</h4>
      <ul>{list.filter((b) => !b.remote).map(row)}</ul>
      <h4>Remotas</h4>
      <ul>{list.filter((b) => b.remote).map(row)}</ul>
    </div>
  );
}
