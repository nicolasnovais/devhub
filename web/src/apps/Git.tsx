import { useEffect, useMemo } from 'react';
import type { Project } from '../../../shared/types.ts';
import { DeployTab } from '../deploy/DeployTab.tsx';
import { Branches } from '../git/Branches.tsx';
import { Changes } from '../git/Changes.tsx';
import { History } from '../git/History.tsx';
import { useGit, type GitTab } from '../git/store.ts';
import { SyncBar } from '../git/SyncBar.tsx';
import { useProjects } from '../projects/store.ts';

const TABS: [GitTab, string][] = [['changes', 'Alterações'], ['history', 'Histórico'], ['branches', 'Branches'], ['deploy', 'Deploy']];
const pending = (p: Project) => (p.git ? p.git.changed + p.git.untracked + p.git.ahead + p.git.behind : 0);

export function GitApp(_: { winId: string }) {
  const projects = useProjects((s) => s.projects);
  const { path, tab, setTab, select, refresh } = useGit();
  const repos = useMemo(
    () => projects.filter((p) => p.hasGit && !p.hidden && !p.missing).sort((a, b) => Number(pending(b) > 0) - Number(pending(a) > 0) || a.name.localeCompare(b.name)),
    [projects],
  );
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 5000);
    return () => clearInterval(t);
  }, [refresh]);
  return (
    <div className="app git">
      <aside className="git-repos" aria-label="Repositórios">
        {repos.map((p) => (
          <button key={p.path} data-testid="git-repo" className={`git-repo ${p.path === path ? 'on' : ''}`} onClick={() => void select(p.path)}>
            <span>{p.name}</span>
            {pending(p) > 0 && <small>{p.git!.changed + p.git!.untracked} ↑{p.git!.ahead} ↓{p.git!.behind}</small>}
          </button>
        ))}
      </aside>
      {!path ? (
        <div className="git-empty"><h3>Escolha um repositório</h3></div>
      ) : (
        <main className="git-main">
          <SyncBar />
          <div role="tablist" className="git-tabs">
            {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          {tab === 'changes' && <Changes />}
          {tab === 'history' && <History />}
          {tab === 'branches' && <Branches />}
          {tab === 'deploy' && <DeployTab />}
        </main>
      )}
    </div>
  );
}
