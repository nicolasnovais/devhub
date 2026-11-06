import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { GamificationProfile, XpEvent } from '../../../shared/types.ts';
import { BossesTab } from '../profile/BossesTab.tsx';
import { Heatmap } from '../profile/Heatmap.tsx';
import { QuestsTab } from '../profile/QuestsTab.tsx';
import { SkillsTab } from '../profile/SkillsTab.tsx';
import { useProfile } from '../profile/store.ts';

const KIND: Record<XpEvent['kind'], string> = { commit: 'Commit', mission: 'Missão', deploy: 'Deploy', quest: 'Quest', boss: 'Chefe' };
const TABS = ['Resumo', 'Quests', 'Chefes', 'Skills', 'Conquistas'] as const;
type Tab = (typeof TABS)[number];
const folder = (p: string | null) => (p ? p.split(/[\\/]/).filter(Boolean).pop() ?? p : '');
const days = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'}`;
const when = (t: number) => new Date(t).toLocaleString('pt-BR');

function Summary({ profile }: { profile: GamificationProfile }) {
  return (
    <>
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
    </>
  );
}

function Achievements({ profile }: { profile: GamificationProfile }) {
  return (
    <ul className="ach-list">
      {profile.achievements.map((a) => (
        <li key={a.id} className={a.unlockedAt ? 'ach on' : 'ach'}>
          <b>{a.name}</b>
          <span className={a.unlockedAt ? 'ok' : 'sub'}>{a.unlockedAt ? `Desbloqueada em ${new Date(a.unlockedAt).toLocaleDateString('pt-BR')}` : `${a.progress}/${a.target}`}</span>
          <span className="sub">{a.description}</span>
        </li>
      ))}
    </ul>
  );
}

export function ProfileApp(_: { winId: string }) {
  const { profile, error, syncing, sync } = useProfile();
  const [tab, setTab] = useState<Tab>('Resumo');
  const buttons = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  useEffect(() => { void useProfile.getState().load(); }, []);
  const pct = profile ? Math.min(100, Math.max(0, ((profile.xp - profile.levelStartXp) / Math.max(1, profile.nextLevelXp - profile.levelStartXp)) * 100)) : 0;
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length];
    setTab(next);
    buttons.current[next]?.focus();
  };
  const sincronizar = <button className="btn" disabled={syncing} aria-busy={syncing} onClick={() => void sync()}>{syncing ? 'Sincronizando…' : 'Sincronizar'}</button>;
  return (
    <div className="app profile">
      {error && <p className="profile-error" role="alert">{error}</p>}
      {profile ? (
        <>
          <header className="profile-head">
            <div className="profile-title">
              <h2>{profile.rank}</h2>
              {sincronizar}
            </div>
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
          <div className="profile-tabs" role="tablist" aria-label="Seções do Perfil" onKeyDown={onKey}>
            {TABS.map((t) => (
              <button key={t} ref={(el) => { buttons.current[t] = el; }} role="tab" aria-selected={t === tab} tabIndex={t === tab ? 0 : -1} onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>
          <div className="profile-panel" role="tabpanel" aria-label={tab}>
            {tab === 'Resumo' && <Summary profile={profile} />}
            {tab === 'Quests' && <QuestsTab quests={profile.quests} />}
            {tab === 'Chefes' && <BossesTab bosses={profile.bosses} />}
            {tab === 'Skills' && <SkillsTab skills={profile.skills} />}
            {tab === 'Conquistas' && <Achievements profile={profile} />}
          </div>
          {profile.scanErrors.length > 0 && (
            <ul className="scan-errors">
              {profile.scanErrors.map((s, i) => <li key={i}>{s.project}: {s.message}</li>)}
            </ul>
          )}
        </>
      ) : sincronizar}
    </div>
  );
}
