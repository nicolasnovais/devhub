import { useEffect, useRef, useState } from 'react';
import type { Health } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { reducedMotionNow } from '../lib/motion.ts';
import { playSound } from '../lib/sound.ts';
import { waitFor } from '../lib/waitFor.ts';
import { useNotify } from '../notify/store.ts';
import { useScene } from '../scene/store.ts';
import { useSettings } from '../settings/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { useWorkspaces } from '../workspaces/store.ts';
import { runChecks, type Check, type CheckStatus } from './checks.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buildChecks(): Check[] {
  let health: Health | null = null;
  return [
    { id: 'server', label: 'servidor', run: async () => { health = await api.health(); } },
    { id: 'db', label: 'banco de dados', run: async () => { if (!health?.db) throw new Error(`banco indisponível: ${health?.dbPath ?? 'data/devhub.db'} — ${health?.dbError ?? 'erro desconhecido'}`); } },
    { id: 'settings', label: 'configurações', run: () => useSettings.getState().load() },
    { id: 'ws', label: 'canal ao vivo', run: () => waitFor(() => useTelemetry.getState().status === 'open', 6000) },
    { id: 'telemetry', label: 'telemetria', run: () => waitFor(() => useTelemetry.getState().data !== null, 6000) },
    { id: 'scene', label: 'núcleo 3D', run: () => waitFor(() => useScene.getState().status !== 'loading' || document.hidden, 9000) },
    { id: 'workspaces', label: 'espaços de trabalho', run: async () => { await Promise.all([useWorkspaces.getState().load(), useNotify.getState().load()]); } },
  ];
}

export function Boot({ onDone }: { onDone: () => void }) {
  const [status, setStatus] = useState<CheckStatus[]>([]);
  const [phase, setPhase] = useState<'checking' | 'failed' | 'welcome' | 'opening'>('checking');
  const [attempt, setAttempt] = useState(0);
  const skip = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') skip.current = true; };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const pace = () => (skip.current || reducedMotionNow() ? 0 : useSettings.getState().settings.fastBoot ? 60 : 280);
    void (async () => {
      setPhase('checking');
      const ok = await runChecks(buildChecks(), (s) => !cancelled && setStatus(s), { pace, isCancelled: () => cancelled });
      if (cancelled) return;
      if (!ok) return setPhase('failed');
      setPhase('welcome');
      playSound('boot');
      const fast = skip.current || reducedMotionNow() || useSettings.getState().settings.fastBoot;
      await sleep(fast ? 150 : 700);
      if (cancelled) return;
      setPhase('opening');
      useScene.getState().setCameraIndex(useWorkspaces.getState().activeIndex());
      useScene.getState().setBooted();
      await sleep(1150);
      if (!cancelled) onDone();
    })();
    return () => { cancelled = true; };
  }, [attempt, onDone]);

  const done = status.filter((s) => s.state === 'ok').length;
  const pct = status.length ? Math.round((done / status.length) * 100) : 0;
  const current = status.find((s) => s.state === 'running' || s.state === 'fail');

  return (
    <div className={`boot ${phase === 'opening' ? 'open' : ''}`} data-testid="boot">
      <div className="half t" />
      <div className="half b" />
      <div className="seam" />
      <div className="boot-ui">
        <div className="boot-logo">
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <polygon className="hex" points="32,3 58,18 58,46 32,61 6,46 6,18" fill="none" stroke="var(--y)" strokeWidth="3" />
            <text className="dh" x="32" y="39" textAnchor="middle" fill="var(--y)" fontFamily="Chakra Petch" fontWeight="700" fontSize="20">DH</text>
          </svg>
          <div>
            <h1>DEVHUB OS</h1>
            <p>estação de comando · v0.1</p>
          </div>
        </div>
        <ul className="boot-lines" aria-live="polite">
          {status.filter((s) => s.state !== 'pending').map((s) => (
            <li key={s.id} className={s.state}>
              <span>› {s.label}</span>
              <span className="dots" />
              <b>{s.state === 'ok' ? 'ok' : s.state === 'fail' ? 'falha' : '…'}</b>
              {s.error && <em>{s.error}</em>}
            </li>
          ))}
        </ul>
        <div className="boot-bar"><i style={{ width: `${pct}%` }} /></div>
        <div className="boot-foot">
          <span>{phase === 'failed' ? 'boot interrompido' : current ? `${current.label}…` : 'pronto'}</span>
          <span>{pct}%</span>
        </div>
        {phase === 'failed' && (
          <button className="btn" onClick={() => setAttempt((a) => a + 1)}>Tentar de novo</button>
        )}
        <p className={`welcome ${phase === 'welcome' || phase === 'opening' ? 'on' : ''}`}>
          Bem-vindo de volta, <b>Nicolas</b>.
        </p>
        <p className="boot-hint">Esc acelera o boot</p>
      </div>
    </div>
  );
}
