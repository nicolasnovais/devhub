import { useState } from 'react';
import type { Quality } from '../../../shared/types.ts';
import { notify } from '../notify/store.ts';
import { useSettings } from '../settings/store.ts';
import { useWorkspaces } from '../workspaces/store.ts';

const QUALITY: { id: Quality; label: string; desc: string }[] = [
  { id: 'auto', label: 'Automático', desc: 'Ajusta sozinho: pausa em segundo plano e economiza quando ocioso.' },
  { id: 'full', label: 'Completo', desc: 'Reflexos, sombras, bloom e grão. Usa mais GPU.' },
  { id: 'eco', label: 'Eco', desc: 'Sem reflexo e sem sombras, 30 fps.' },
  { id: 'off', label: 'Desligado', desc: 'Fundo estático. O sistema funciona igual.' },
];

export function SettingsApp() {
  const { settings, update } = useSettings();
  const { list, rename, remove } = useWorkspaces();
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="app settings">
      <section>
        <h3>Visual 3D</h3>
        <div className="choices">
          {QUALITY.map((q) => (
            <label key={q.id} className={settings.quality === q.id ? 'choice on' : 'choice'}>
              <input type="radio" name="quality" checked={settings.quality === q.id} onChange={() => update({ quality: q.id })} />
              <b>{q.label}</b>
              <small>{q.desc}</small>
            </label>
          ))}
        </div>
      </section>

      <section>
        <h3>Som</h3>
        <label className="row">
          <span>Sons da interface</span>
          <input type="checkbox" checked={settings.sound} onChange={(e) => update({ sound: e.target.checked })} />
        </label>
        <label className="row">
          <span>Volume · {Math.round(settings.volume * 100)}%</span>
          <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => update({ volume: Number(e.target.value) })} />
        </label>
      </section>

      <section>
        <h3>Movimento e boot</h3>
        <label className="row">
          <span>Reduzir animações</span>
          <select value={settings.reduceMotion} onChange={(e) => update({ reduceMotion: e.target.value as 'system' | 'on' | 'off' })}>
            <option value="system">Seguir o Windows</option>
            <option value="on">Sempre</option>
            <option value="off">Nunca</option>
          </select>
        </label>
        <label className="row">
          <span>Boot rápido</span>
          <input type="checkbox" checked={settings.fastBoot} onChange={(e) => update({ fastBoot: e.target.checked })} />
        </label>
      </section>

      <section>
        <h3>Espaços de trabalho</h3>
        {list.map((w) => (
          <div key={w.id} className="row">
            {editing === w.id ? (
              <input
                autoFocus
                defaultValue={w.name}
                maxLength={40}
                aria-label="Nome do espaço"
                onBlur={(e) => { void rename(w.id, e.target.value.trim() || w.name); setEditing(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(null); }}
              />
            ) : (
              <span>{w.name}</span>
            )}
            <span className="row-actions">
              <button className="btn ghost" onClick={() => setEditing(w.id)}>Renomear</button>
              <button
                className="btn danger"
                onClick={async () => {
                  if (!confirm(`Apagar o espaço "${w.name}"? As janelas dele serão fechadas.`)) return;
                  if ((await remove(w.id)) === 'last') await notify('warn', 'O último espaço não pode ser apagado');
                }}
              >
                Apagar
              </button>
            </span>
          </div>
        ))}
      </section>
    </div>
  );
}
