import { useEffect, useState } from 'react';
import type { GitCommit, GitCommitDetail } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useGit } from './store.ts';

const PAGE = 50;

export function History() {
  const path = useGit((s) => s.path)!;
  const [commits, setCommits] = useState<GitCommit[] | null>(null);
  const [more, setMore] = useState(false);
  const [detail, setDetail] = useState<GitCommitDetail | null>(null);
  useEffect(() => {
    let live = true;
    setCommits(null);
    setDetail(null);
    void api.gitLog(path, 0).then((c) => {
      if (!live) return;
      setCommits(c);
      setMore(c.length === PAGE);
    }, () => live && setCommits([]));
    return () => { live = false; };
  }, [path]);
  if (!commits) return <div className="git-pane"><p className="sub">Carregando…</p></div>;
  if (!commits.length) return <div className="git-pane"><p className="sub">Nenhum commit ainda.</p></div>;
  const loadMore = async () => {
    const next = await api.gitLog(path, commits.length);
    setCommits([...commits, ...next]);
    setMore(next.length === PAGE);
  };
  return (
    <div className="git-pane git-history">
      <ul>
        {commits.map((c) => (
          <li key={c.hash}>
            <button className="git-commit-row-btn" onClick={() => void api.gitShow(path, c.hash).then(setDetail)}>
              <code>{c.short}</code> <span>{c.subject}</span> <small>{c.author} · {new Date(c.date).toLocaleDateString('pt-BR')}</small>
            </button>
          </li>
        ))}
        {more && <li><button className="btn ghost" onClick={() => void loadMore()}>Carregar mais</button></li>}
      </ul>
      {detail && <pre className="git-patch">{detail.patch}{detail.truncated ? '\n… cortado em 1 MB' : ''}</pre>}
    </div>
  );
}
