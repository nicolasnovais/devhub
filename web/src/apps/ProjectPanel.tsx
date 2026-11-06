import { useEffect } from 'react';
import { openFolder } from '../files/open.ts';
import { openGit } from '../git/open.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { openMissions } from '../missions/open.ts';
import { useMissions } from '../missions/store.ts';
import { gitBits, projectPorts, scriptRunning, STACK_LABEL } from '../projects/format.ts';
import { samePath, useProjects } from '../projects/store.ts';
import { usePty } from '../pty/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { openClaude } from '../claude/open.ts';
import { newTerminalTab, runScript } from '../terminal/actions.ts';
import { requestClose } from '../wm/guards.ts';
import { useWm } from '../wm/store.ts';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const attempt = (fn: () => Promise<unknown>, fail: string) => () => void fn().catch((e) => notify('error', fail, errMsg(e)));

function PanelMissions({ path }: { path: string }) {
  const missions = useMissions((s) => s.missions);
  useEffect(() => { void useMissions.getState().load(); }, []);
  const open = missions.filter((m) => samePath(m.projectPath, path) && m.column !== 'done');
  return (
    <section data-testid="panel-missions">
      <h3>Missões · {open.length} abertas</h3>
      {open.filter((m) => m.column === 'doing').slice(0, 3).map((m) => <p key={m.id} className="sub">M-{m.id} · {m.title}</p>)}
      <button className="btn ghost" onClick={() => openMissions(path)}>Abrir Missões</button>
    </section>
  );
}

export function ProjectPanelApp({ winId }: { winId: string }) {
  const path = useWm((s) => s.wins[winId]?.props.path as string | undefined);
  const loaded = useProjects((s) => s.loaded);
  const p = useProjects((s) => s.projects.find((x) => samePath(x.path, path)));
  const sessions = usePty((s) => s.sessions);
  const procs = useTelemetry((s) => s.procs);

  if (!loaded) return <div className="app panel"><p className="sub">Carregando…</p></div>;
  if (!p) {
    return (
      <div className="app panel">
        <h3>Projeto não encontrado</h3>
        <p className="path">{path ?? '—'}</p>
        <p className="sub">A pasta saiu da raiz de projetos ou foi apagada.</p>
        <button className="btn ghost" onClick={() => void requestClose(winId)}>Fechar</button>
      </div>
    );
  }
  if (p.missing) {
    return (
      <div className="app panel">
        <h3>Pasta não encontrada</h3>
        <p className="path">{p.path}</p>
        <p className="sub">A pasta foi movida ou apagada.</p>
        {p.extra && <button className="btn danger" onClick={attempt(() => api.removeExtra(p.path), 'Não foi possível remover')}>Remover projeto</button>}
      </div>
    );
  }

  const ports = projectPorts(p, procs);
  const scripts = Object.keys(p.scripts);
  return (
    <div className="app panel">
      <div className="ph">
        <h2>{p.name}</h2>
        <span className="tag c">{STACK_LABEL[p.stack]}</span>
        {p.tags.map((t) => <span key={t} className="tag">{t}</span>)}
        <button className={`star ${p.pinned ? 'on' : ''}`} aria-pressed={p.pinned} aria-label={p.pinned ? 'Desafixar' : 'Fixar'} onClick={attempt(() => api.patchProject(p.path, { pinned: !p.pinned }), 'Não foi possível salvar')}>★</button>
      </div>
      <p className="path">{p.path}</p>

      <section>
        <h3>Git · só leitura</h3>
        <div className="gitline">
          {gitBits(p).map((b, i) => <span key={i} className={`gchip ${b.warn ? 'warn' : ''}`}>{b.text}</span>)}
        </div>
      </section>

      <PanelMissions path={p.path} />

      {scripts.length > 0 && (
        <section>
          <h3>Scripts</h3>
          <div className="scripts">
            {scripts.map((name) => {
              const running = scriptRunning(p, name, sessions);
              return (
                <button key={name} className={`sb ${running ? 'run' : ''}`} data-testid="script" data-script={name} onClick={() => void runScript(p, name)}>
                  <span>▶ {name}</span>
                  <em>{running ? 'rodando ●' : p.scripts[name]}</em>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section>
        <h3>Portas ativas</h3>
        {ports.length === 0 ? (
          <p className="sub">Nenhuma porta aberta pelos terminais deste projeto.</p>
        ) : (
          ports.map((pt) => (
            <div key={pt.port} className="port">
              <span>:{pt.port} · {pt.name}</span>
              <a href={`http://localhost:${pt.port}`} target="_blank" rel="noreferrer">abrir ↗</a>
            </div>
          ))
        )}
      </section>

      {p.readme && (
        <section>
          <h3>README</h3>
          <p className="readme">{p.readme}</p>
        </section>
      )}

      <div className="acts">
        <button className="btn" onClick={attempt(() => api.openExternal(p.path, 'vscode'), 'Não foi possível abrir o VSCode')}>VSCode</button>
        <button className="btn ghost" onClick={() => openFolder(p.path, { root: p.path })}>Arquivos</button>
        {p.hasGit && <button className="btn ghost" onClick={() => openGit(p.path)}>Git</button>}
        <button className="btn ghost" onClick={attempt(() => api.openExternal(p.path, 'explorer'), 'Não foi possível abrir a pasta')}>Pasta</button>
        <button className="btn ghost" onClick={() => void newTerminalTab({ cwd: p.path, projectPath: p.path })}>+ Terminal</button>
        <button className="btn ghost" onClick={() => void openClaude(p.path)}>Abrir Claude aqui</button>
      </div>
    </div>
  );
}
