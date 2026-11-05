import { useEffect, useRef, useState } from 'react';
import type { GitCommit, GitCommitDetail } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useGit } from './store.ts';

const PAGE = 50;

export function History() {
  const path = useGit((s) => s.path)!;
  const revision = useGit((s) => s.revision);
  const [commits, setCommits] = useState<GitCommit[] | null>(null);
  const [more, setMore] = useState(false);
  const [detail, setDetail] = useState<GitCommitDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped on every repo change and every commit click, so a stale response is dropped.
  const epoch = useRef(0);
  const showToken = useRef(0);
  const shownPath = useRef<string | null>(null);
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  useEffect(() => {
    const mine = ++epoch.current;
    showToken.current++;
    if (shownPath.current !== path) {
      // A reload of the same repo keeps the list and the open commit on screen.
      shownPath.current = path;
      setCommits(null);
      setDetail(null);
    }
    setError(null);
    void api.gitLog(path, 0).then((c) => {
      if (epoch.current !== mine) return;
      setCommits(c);
      setMore(c.length === PAGE);
    }, (e) => {
      if (epoch.current !== mine) return;
      setCommits((cur) => cur ?? []);
      fail(e);
    });
    return () => { epoch.current++; };
  }, [path, revision]);
  const focusCommit = useGit((s) => s.focusCommit);
  useEffect(() => {
    if (!focusCommit) return;
    useGit.setState({ focusCommit: null });
    void api.gitShow(path, focusCommit).then(setDetail, fail);
  }, [focusCommit, path]);
  if (error && !commits?.length) return <div className="git-pane"><p className="git-error" role="alert"><strong>Não foi possível ler o histórico.</strong> <span>{error}</span></p></div>;
  if (!commits) return <div className="git-pane"><p className="sub">Carregando…</p></div>;
  if (!commits.length) return <div className="git-pane"><p className="sub">Nenhum commit ainda.</p></div>;
  const loadMore = () => {
    const mine = epoch.current;
    void api.gitLog(path, commits.length).then((next) => {
      if (epoch.current !== mine) return;
      setCommits((cur) => [...(cur ?? []), ...next]);
      setMore(next.length === PAGE);
    }, (e) => epoch.current === mine && fail(e));
  };
  const show = (hash: string) => {
    const mine = epoch.current;
    const token = ++showToken.current;
    void api.gitShow(path, hash).then((d) => {
      if (epoch.current === mine && showToken.current === token) setDetail(d);
    }, (e) => epoch.current === mine && showToken.current === token && fail(e));
  };
  return (
    <div className="git-pane git-history">
      {error && <p className="git-error" role="alert"><strong>Não foi possível ler o histórico.</strong> <span>{error}</span></p>}
      <ul>
        {commits.map((c) => (
          <li key={c.hash}>
            <button className="git-commit-row-btn" onClick={() => show(c.hash)}>
              <code>{c.short}</code> <span>{c.subject}</span> <small>{c.author} · {new Date(c.date).toLocaleDateString('pt-BR')}</small>
            </button>
          </li>
        ))}
        {more && <li><button className="btn ghost" onClick={loadMore}>Carregar mais</button></li>}
      </ul>
      {detail && <pre className="git-patch">{detail.patch}{detail.truncated ? '\n… cortado em 1 MB' : ''}</pre>}
    </div>
  );
}
