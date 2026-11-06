import type { SkillView } from '../../../shared/types.ts';

export function SkillsTab({ skills }: { skills: SkillView[] }) {
  return (
    <ul className="skill-list">
      {skills.map((s) => (
        <li key={s.id} className="skill">
          <b>{s.name}</b>
          <span className="sub">{s.points} pontos{s.nextAt === null ? ' · ramo completo' : ` · faltam ${s.nextAt - s.points}`}</span>
          <ol className="skill-nodes">
            {s.tiers.map((name, i) => <li key={name} className={i < s.tier ? 'on' : ''}>{name}</li>)}
          </ol>
        </li>
      ))}
    </ul>
  );
}
