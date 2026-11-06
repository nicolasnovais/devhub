import type { BossView } from '../../../shared/types.ts';
import { openMissions } from '../missions/open.ts';
import { useMissions } from '../missions/store.ts';

export function HpBar({ hp, maxHp, label }: { hp: number; maxHp: number; label: string }) {
  return (
    <div className="hp-row">
      <div className="hp-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={maxHp} aria-valuenow={hp}>
        <i style={{ width: `${(hp / maxHp) * 100}%` }} />
      </div>
      <span className="sub">{hp}/{maxHp} HP</span>
    </div>
  );
}

const open = (id: number) => {
  openMissions();
  useMissions.setState({ selected: id });
};

export function BossesTab({ bosses }: { bosses: BossView[] }) {
  if (bosses.length === 0) return <p className="sub">Nenhum chefe ativo. Crie uma missão de dificuldade boss para começar uma luta.</p>;
  return (
    <ul className="boss-list">
      {bosses.map((b) => (
        <li key={b.missionId}>
          <button className="boss" onClick={() => open(b.missionId)}>
            <b>{b.title}</b>
            {b.vulnerable && <span className="warn">Vulnerável</span>}
            <HpBar hp={b.hp} maxHp={b.maxHp} label={`HP de ${b.title}`} />
            {b.vulnerable && <span className="sub">Conclua a missão para derrotar o chefe e ganhar o bônus.</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
