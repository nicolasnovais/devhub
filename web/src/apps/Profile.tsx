import { useEffect } from 'react';
import type { XpEvent } from '../../../shared/types.ts';
import { Heatmap } from '../profile/Heatmap.tsx';
import { useProfile } from '../profile/store.ts';

const KIND: Record<XpEvent['kind'], string> = { commit: 'Commit', mission: 'Missão', deploy: 'Deploy' };
const folder = (p: string | null) => (p ? p.split(/[\\/]/).filter(Boolean).pop() ?? p : '');
const days = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'}`;
const when = (t: number) => new Date(t).toLocaleString('pt-BR');

export function ProfileApp(_: { winId: string }) {
  const { profile, error, syncing, sync } = useProfile();
  useEffect(() => { void useProfile.getState().load(); }, []);
  const pct = profile ? Math.min(100, Math.max(0, ((profile.xp - profile.levelStartXp) / Math.max(1, profile.nextLevelXp - profile.levelStartXp)) * 100)) : 0;
  return (
    <div className="app profile">
      {error && <p className="profile-error" role="alert">{error}</p>}
      {profile && (
        <>
          <header className="profile-head">
            <h2>{profile.rank}</h2>
            <p>Nível {profile.level} · <b>{profile.xp} XP</b> total</p>
            <div
              className="xp-bar"
              role="progressbar"
              aria-label="Progresso para o próximo nível"
              aria-valuemin={profile.levelStartXp}
              aria-valuemax={profile.nextLevelXp}
              aria-valuenow={Math.min(Math.max(profile.xp, profile.levelStartXp), profile.nextLevelXp)}
            >
              <i style={{ width: `${pct}%` }} />
            </div>
            <small>{profile.xp} / {profile.nextLevelXp} XP para o próximo nível</small>
          </header>
          <p className="profile-streak">Sequência: {days(profile.streak)} · Recorde: {days(profile.bestStreak)}</p>
          <Heatmap days={profile.heatmap} />
          <section>
            <h3>Eventos recentes</h3>
            {profile.recent.length === 0 ? (
              <p className="sub">Nenhum evento ainda. Faça um commit ou conclua uma missão.</p>
            ) : (
              <ul className="xp-list">
                {profile.recent.map((e) => (
                  <li key={e.id}>
                    <span className="xp-kind">{KIND[e.kind]}</span>
                    <span className="xp-label">{e.label}</span>
                    <span className="sub">{folder(e.projectPath)}</span>
                    <span className="sub">{when(e.occurredAt)}</span>
                    <span className={e.amount === 0 ? 'warn' : 'ok'}>{e.amount === 0 ? 'teto diário' : `+${e.amount} XP`}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3>Conquistas</h3>
            <ul className="ach-list">
              {profile.achievements.map((a) => (
                <li key={a.id} className={a.unlockedAt ? 'ach on' : 'ach'}>
                  <b>{a.name}</b>
                  <span className={a.unlockedAt ? 'ok' : 'sub'}>{a.unlockedAt ? `Desbloqueada em ${new Date(a.unlockedAt).toLocaleDateString('pt-BR')}` : `${a.progress}/${a.target}`}</span>
                  <span className="sub">{a.description}</span>
                </li>
              ))}
            </ul>
          </section>
          {profile.scanErrors.length > 0 && (
            <ul className="scan-errors">
              {profile.scanErrors.map((s, i) => <li key={i}>{s.project}: {s.message}</li>)}
            </ul>
          )}
        </>
      )}
      <button className="btn" disabled={syncing} aria-busy={syncing} onClick={() => void sync()}>{syncing ? 'Sincronizando…' : 'Sincronizar'}</button>
    </div>
  );
}
