import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.ts';
import { mb } from '../projects/format.ts';
import { usePty } from '../pty/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { addTab, backgroundOf, closeTab, newTerminalTab, restartTab, setActive, termProps } from '../terminal/actions.ts';
import { TermView } from '../terminal/TermView.tsx';
import { SHELL_LABEL } from '../terminal/theme.ts';
import { setCloseGuard } from '../wm/guards.ts';
import { useWm } from '../wm/store.ts';

type Choice = (keep: boolean | null) => void;

export function TerminalApp({ winId }: { winId: string }) {
  const win = useWm((s) => s.wins[winId]);
  const sessions = usePty((s) => s.sessions);
  const procs = useTelemetry((s) => s.procs);
  const [closing, setClosing] = useState<Choice | null>(null);
  const [showBg, setShowBg] = useState(false);
  const started = useRef(false);
  const p = termProps(win);

  useEffect(() => {
    if (started.current) return; // StrictMode runs effects twice
    started.current = true;
    const now = termProps(useWm.getState().wins[winId]);
    if (now.tabs.length === 0) void newTerminalTab({ winId, cwd: now.cwd, projectPath: now.projectPath });
  }, [winId]);

  useEffect(
    () =>
      setCloseGuard(winId, async () => {
        const tabs = termProps(useWm.getState().wins[winId]).tabs;
        const all = usePty.getState().sessions;
        const live = tabs.filter((t) => all.some((s) => s.id === t.id && s.state === 'running'));
        let keep = true;
        if (live.length > 0) {
          const choice = await new Promise<boolean | null>((resolve) => setClosing(() => resolve));
          setClosing(null);
          if (choice === null) return false;
          keep = choice;
        }
        const doomed = keep ? tabs.filter((t) => !live.includes(t)) : tabs;
        await Promise.all(doomed.map((t) => api.killPty(t.id).catch(() => {})));
        return true;
      }),
    [winId],
  );

  const active = p.tabs.find((t) => t.id === p.active) ?? p.tabs[0] ?? null;
  const info = active ? sessions.find((s) => s.id === active.id) : undefined;
  const usage = active ? procs?.sessions[active.id] : undefined;
  const bg = backgroundOf(p.tabs, sessions);
  const newTab = () => void newTerminalTab({ winId, cwd: p.cwd, projectPath: p.projectPath });

  return (
    <div className="app terminal">
      <div className="ttabs" role="tablist">
        {p.tabs.map((t) => {
          const s = sessions.find((x) => x.id === t.id);
          const isActive = t.id === active?.id;
          return (
            <div key={t.id} className={`tt ${isActive ? 'act' : ''}`}>
              <button role="tab" aria-selected={isActive} onClick={() => setActive(winId, t.id)}>
                {s?.hasChildren && <i className="dot" aria-hidden="true" />}
                {s?.title ?? t.title}
                {(!s || s.state === 'exited') && <small> · encerrado</small>}
              </button>
              <button className="tx" aria-label={`Fechar aba ${t.title}`} onClick={() => void closeTab(winId, t.id)}>×</button>
            </div>
          );
        })}
        <button className="tt plus" aria-label="Nova aba" onClick={newTab}>+</button>
        {bg.length > 0 && <button className="tt bgbtn" onClick={() => setShowBg((v) => !v)}>Segundo plano ({bg.length})</button>}
        <span className="ttinfo">{info ? `${SHELL_LABEL[info.shell]}${usage ? ` · ${mb(usage.ram)} · ${usage.cpu}% CPU` : ''}` : ''}</span>
      </div>
      {showBg && (
        <ul className="bglist">
          {bg.map((s) => (
            <li key={s.id}>
              <button onClick={() => { addTab(winId, s); setShowBg(false); }}>{s.title} <small>{s.cwd}</small></button>
              <button className="btn ghost" onClick={() => void api.killPty(s.id)}>Encerrar</button>
            </li>
          ))}
        </ul>
      )}
      <div className="tbody">
        {p.tabs.length === 0 && (
          <div className="tempty">
            <p className="sub">Nenhum terminal aberto.</p>
            <button className="btn" onClick={newTab}>Novo terminal</button>
          </div>
        )}
        {p.tabs.map((t) => (
          <TermView key={t.id} meta={t} visible={t.id === active?.id} onRestart={() => void restartTab(winId, t)} />
        ))}
      </div>
      {closing && (
        <div className="tclose" role="alertdialog" aria-label="Fechar o terminal">
          <p>Há sessões rodando nesta janela. O que fazer com elas?</p>
          <div className="row-actions">
            <button className="btn" onClick={() => closing(true)}>Manter em segundo plano</button>
            <button className="btn danger" onClick={() => closing(false)}>Encerrar sessões</button>
            <button className="btn ghost" onClick={() => closing(null)}>Voltar</button>
          </div>
        </div>
      )}
    </div>
  );
}
