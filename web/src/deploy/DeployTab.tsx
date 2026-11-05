import { useEffect, useState } from 'react';
import type { Deployment, DeployState } from '../../../shared/types.ts';
import { useGit } from '../git/store.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { Migrations } from './Migrations.tsx';
import { useDeploy } from './store.ts';

const STATE: Record<DeployState, string> = { QUEUED: 'na fila', INITIALIZING: 'iniciando', BUILDING: 'em build', READY: 'no ar', ERROR: 'erro', CANCELED: 'cancelado' };
const duration = (d: Deployment) => (d.readyAt ? `${Math.max(1, Math.round((d.readyAt - d.createdAt) / 60000))} min` : '—');

function Link() {
  const { path, link, projects, suggested } = useDeploy();
  const [id, setId] = useState('');
  const value = id || suggested || '';
  if (!projects.length) return <p className="sub">Nenhum projeto encontrado na Vercel.</p>;
  const save = () => {
    const p = projects.find((x) => x.id === value);
    if (!p || !path) return;
    void api.deploySetLink({ path, vercelProjectId: p.id, vercelProjectName: p.name, vercelTeamId: p.teamId, productionBranch: p.productionBranch, supabaseRef: link?.supabaseRef ?? null })
      .then(() => useDeploy.getState().load(path), (e: Error) => notify('error', 'Não foi possível vincular', e.message));
  };
  return (
    <div className="git-link">
      <label className="row"><span>Projeto na Vercel</span>
        <select aria-label="Projeto na Vercel" value={value} onChange={(e) => setId(e.target.value)}>
          <option value="">Escolha…</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <button className="btn" disabled={!value} onClick={save}>Vincular</button>
    </div>
  );
}

function Deployments() {
  const { path, info } = useDeploy();
  const [log, setLog] = useState<{ id: string; text: string } | null>(null);
  if (!info) return <p className="sub">Carregando…</p>;
  const open = (id: string) => void api.deployLog(path!, id).then((r) => setLog({ id, text: r.log }), (e: Error) => notify('error', 'Não foi possível ler o log', e.message));
  return (
    <>
      {info.error && <p className="git-danger">{info.error}{info.fetchedAt ? ` Última leitura: ${new Date(info.fetchedAt).toLocaleTimeString('pt-BR')}.` : ''}</p>}
      <ul className="git-deploys">
        {info.deployments.map((d) => (
          <li key={d.id} className={`dep dep-${d.state.toLowerCase()}`}>
            <button onClick={() => open(d.id)}>
              <b>{STATE[d.state]}</b> <span>{d.message ?? d.id}</span>
            </button>
            <small>{d.production ? 'produção' : 'preview'}</small>
            <small>{d.branch ?? '—'}</small>
            <code>{d.sha?.slice(0, 7) ?? '—'}</code>
            <small>{duration(d)}</small>
            <a href={d.url} target="_blank" rel="noreferrer">abrir</a>
          </li>
        ))}
      </ul>
      {log && <pre className="git-patch">{log.text || 'Log vazio.'}</pre>}
    </>
  );
}

export function DeployTab() {
  const path = useGit((s) => s.path);
  const { token, link, load } = useDeploy();
  useEffect(() => {
    if (path) void load(path);
  }, [path, load]);
  if (!token) return <div className="git-pane"><p className="sub">Carregando…</p></div>;
  return (
    <div className="git-pane git-deploy">
      <h4>Vercel</h4>
      {!token.configured && <p className="sub">Crie um token em vercel.com/account/tokens e cole em Configurações, seção Deploy.</p>}
      {token.configured && token.error && <p className="git-danger">Token inválido: {token.error}. Atualize em Configurações, seção Deploy.</p>}
      {token.configured && !token.error && !link?.vercelProjectId && <Link />}
      {link?.vercelProjectId && <Deployments />}
      <Migrations />
    </div>
  );
}
