import { useState } from 'react';
import type { MigrationRow, MigrationState } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { useDeploy } from './store.ts';

const fail = (e: Error) => notify('error', 'Não foi possível atualizar a migration', e.message);
const LABEL: Record<MigrationState, string> = { applied: 'aplicada', pending: 'pendente', changed: 'alterada depois de aplicada' };

function Row({ r, projectPath, sqlEditor }: { r: MigrationRow; projectPath: string; sqlEditor: string | null }) {
  const reload = useDeploy((s) => s.reloadMigrations);
  const [sql, setSql] = useState<string | null>(null);
  const view = () => void api.readFile(r.path).then((f) => setSql(f.content), (e: Error) => notify('error', 'Não foi possível ler a migration', e.message));
  const mark = () => {
    if (!confirm(`Marcar ${r.file} como aplicada? O DEVHUB não roda SQL: faça isso depois de aplicar no SQL Editor.`)) return;
    void api.markMigration(projectPath, r.file).then(reload).catch(fail);
  };
  return (
    <li className={`mig mig-${r.state}`}>
      <span>{r.file}</span>
      <small className="mig-state">{LABEL[r.state]}</small>
      {r.outOfOrder && <small className="warn">fora de ordem</small>}
      <button className="btn ghost" aria-label={`Ver ${r.file}`} onClick={view}>Ver</button>
      {sqlEditor && <a className="btn ghost" href={sqlEditor} target="_blank" rel="noreferrer">SQL Editor</a>}
      {r.state === 'applied'
        ? <button className="btn ghost" aria-label={`Desmarcar ${r.file}`} onClick={() => void api.unmarkMigration(projectPath, r.file).then(reload).catch(fail)}>Desmarcar</button>
        : <button className="btn" aria-label={`Marcar ${r.file} como aplicada`} onClick={mark}>Marcar</button>}
      {sql !== null && (
        <div className="mig-sql">
          <button className="btn ghost" aria-label={`Copiar ${r.file}`} onClick={() => void navigator.clipboard.writeText(sql)}>Copiar</button>
          <pre>{sql}</pre>
        </div>
      )}
    </li>
  );
}

export function Migrations() {
  const { path, migrations, link, reloadMigrations } = useDeploy();
  if (!path || !migrations?.present) return null;
  const ref = migrations.supabaseRef ?? link?.supabaseRef ?? null;
  const sqlEditor = ref ? `https://supabase.com/dashboard/project/${ref}/sql/new` : null;
  const none = migrations.rows.every((r) => r.state === 'pending');
  const markAll = () => {
    if (confirm('Marcar todas as migrations como aplicadas? Use só para registrar o estado atual do banco.')) void api.markMigration(path).then(reloadMigrations).catch(fail);
  };
  const saveRef = (value: string) => {
    const v = value.trim() || null;
    if (v === (link?.supabaseRef ?? null) || !link) return;
    void api.deploySetLink({ path, vercelProjectId: link.vercelProjectId, vercelProjectName: link.vercelProjectName, vercelTeamId: link.vercelTeamId, productionBranch: link.productionBranch, supabaseRef: v })
      .then((l) => useDeploy.setState({ link: l }), (e: Error) => notify('error', 'Ref inválido', e.message))
      .then(reloadMigrations);
  };
  return (
    <section className="git-mig">
      <h4>Migrations do Supabase</h4>
      <label className="field"><span>Ref do projeto no Supabase</span>
        <input key={ref ?? ''} aria-label="Ref do Supabase" defaultValue={ref ?? ''} onBlur={(e) => saveRef(e.target.value)} />
      </label>
      {none && migrations.rows.length > 0 && <button className="btn ghost" onClick={markAll}>Marcar todas como aplicadas</button>}
      <ul>{migrations.rows.map((r) => <Row key={r.file} r={r} projectPath={path} sqlEditor={sqlEditor} />)}</ul>
    </section>
  );
}
