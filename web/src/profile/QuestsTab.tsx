import type { QuestView } from '../../../shared/types.ts';

const ends = (q: QuestView) => (q.period === 'day' ? 'Termina hoje' : `Termina em ${q.endsOn.split('-').reverse().join('/')}`);

function List({ title, list }: { title: string; list: QuestView[] }) {
  return (
    <section>
      <h3>{title}</h3>
      <ul className="quest-list">
        {list.map((q) => (
          <li key={q.id} className={q.completedAt ? 'quest on' : 'quest'}>
            <b>{q.title}</b>
            <span className={q.completedAt ? 'ok' : 'sub'}>+{q.xp} XP</span>
            <div className="xp-bar" role="progressbar" aria-label={q.title} aria-valuemin={0} aria-valuemax={q.target} aria-valuenow={q.progress}>
              <i style={{ width: `${(q.progress / q.target) * 100}%` }} />
            </div>
            <span className="sub">{q.progress}/{q.target}</span>
            <span className="sub">{q.completedAt ? 'Concluída' : ends(q)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function QuestsTab({ quests }: { quests: QuestView[] }) {
  if (quests.length === 0) return <p className="sub">As quests de hoje aparecem depois da próxima sincronização.</p>;
  return (
    <>
      <List title="Diárias" list={quests.filter((q) => q.period === 'day')} />
      <List title="Semanais" list={quests.filter((q) => q.period === 'week')} />
    </>
  );
}
