import { useEffect, useState } from 'react';
import type { KeepAwakeMode, Quality, ShellId, ShellOption } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { useSettings } from '../settings/store.ts';
import { useWorkspaces } from '../workspaces/store.ts';

const QUALITY: { id: Quality; label: string; desc: string }[] = [
  { id: 'auto', label: 'Automático', desc: 'Ajusta sozinho: pausa em segundo plano e economiza quando ocioso.' },
  { id: 'full', label: 'Completo', desc: 'Reflexos, sombras, bloom e grão. Usa mais GPU.' },
  { id: 'eco', label: 'Eco', desc: 'Sem reflexo e sem sombras, 30 fps.' },
  { id: 'off', label: 'Desligado', desc: 'Fundo estático. O sistema funciona igual.' },
];

function ProjectsSettings() {
  const { settings, update } = useSettings();
  const [shells, setShells] = useState<ShellOption[]>([]);
  useEffect(() => {
    void api.shells().then(setShells, () => setShells([]));
  }, []);
  const joined = settings.projectRoots.join('\n');
  return (
    <section>
      <h3>Projetos e terminal</h3>
      <label className="field">
        <span>Pastas de projetos, uma por linha. Vazio usa Desktop\Codigos.</span>
        <textarea
          key={joined}
          rows={3}
          defaultValue={joined}
          aria-label="Pastas de projetos"
          onBlur={(e) => {
            const roots = e.target.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            if (roots.join('\n') !== joined) void update({ projectRoots: roots });
          }}
        />
      </label>
      <label className="row">
        <span>Shell padrão</span>
        <select aria-label="Shell padrão" value={settings.defaultShell ?? ''} onChange={(e) => void update({ defaultShell: (e.target.value || null) as ShellId | null })}>
          <option value="">Automático</option>
          {shells.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="row">
        <span>Manter o PC ligado</span>
        <select aria-label="Manter o PC ligado" value={settings.keepAwake} onChange={(e) => void update({ keepAwake: e.target.value as KeepAwakeMode })}>
          <option value="auto">Automático (enquanto um projeto roda)</option>
          <option value="on">Sempre</option>
          <option value="off">Nunca</option>
        </select>
      </label>
    </section>
  );
}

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

      <ProjectsSettings />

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
