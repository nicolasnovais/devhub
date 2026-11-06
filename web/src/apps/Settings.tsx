import { useEffect, useState } from 'react';
import type { KeepAwakeMode, Quality, ShellId, ShellOption } from '../../../shared/types.ts';
import { TokenSettings } from '../deploy/TokenSettings.tsx';
import { useFiles } from '../files/store.ts';
import { VoiceKey } from '../jarvis/VoiceKey.tsx';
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

function ProfileSettings() {
  const { settings, update } = useSettings();
  const joined = settings.gamificationEmails.join('\n');
  return (
    <section>
      <h3>Perfil</h3>
      <label className="field">
        <span>Outros emails de autor dos seus commits, um por linha.</span>
        <textarea
          key={joined}
          rows={3}
          defaultValue={joined}
          onBlur={(e) => {
            const emails = e.target.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            if (emails.length > 10) {
              void notify('error', 'Muitos emails', 'Use no máximo 10 emails.');
              return;
            }
            if (emails.some((m) => m.length < 3 || m.length > 254)) {
              // No update: the text stays in the box so the user can fix it.
              void notify('error', 'Email inválido', 'Cada email precisa ter de 3 a 254 caracteres.');
              return;
            }
            if (emails.join('\n') !== joined) void update({ gamificationEmails: emails });
          }}
        />
      </label>
    </section>
  );
}

function FilesSettings() {
  const { settings, update } = useSettings();
  const info = useFiles((s) => s.info);
  useEffect(() => {
    void useFiles.getState().load().catch(() => {});
  }, [settings.fileRoots.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const joined = settings.fileRoots.join('\n');
  return (
    <section>
      <h3>Arquivos e busca</h3>
      <label className="field">
        <span>Pastas extras que Arquivos e Busca alcançam, uma por linha (além dos projetos).</span>
        <textarea
          key={joined}
          rows={3}
          defaultValue={joined}
          aria-label="Pastas extras"
          onBlur={(e) => {
            const roots = e.target.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            if (roots.join('\n') !== joined) void update({ fileRoots: roots });
          }}
        />
      </label>
      <label className="row">
        <span>Mostrar arquivos ocultos</span>
        <input type="checkbox" aria-label="Mostrar arquivos ocultos" checked={settings.showHidden} onChange={(e) => void update({ showHidden: e.target.checked })} />
      </label>
      <label className="row">
        <span>Tamanho da fonte do editor</span>
        <select aria-label="Tamanho da fonte do editor" value={settings.editorFontSize} onChange={(e) => void update({ editorFontSize: Number(e.target.value) })}>
          {[13, 14, 15, 16, 18, 20].map((n) => <option key={n} value={n}>{n}px</option>)}
        </select>
      </label>
      <label className="row">
        <span>Quebrar linhas longas</span>
        <input type="checkbox" aria-label="Quebrar linhas longas" checked={settings.editorWrap} onChange={(e) => void update({ editorWrap: e.target.checked })} />
      </label>
      <label className="row">
        <span>Largura do tab (quando o arquivo não indica)</span>
        <select aria-label="Largura do tab" value={settings.editorTabSize} onChange={(e) => void update({ editorTabSize: Number(e.target.value) as 2 | 4 | 8 })}>
          {[2, 4, 8].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      {info?.rgError && <p className="bad">Busca indisponível: {info.rgError}</p>}
      <ul className="index-list">
        {(info?.index ?? []).map((s) => {
          const name = s.root.split('\\').pop() ?? s.root;
          return (
            <li key={s.root}>
              <span title={s.root}>{name}</span>
              <span>{s.state === 'ready' ? `${s.count} arquivos` : s.state === 'building' ? 'montando…' : `erro: ${s.error}`}</span>
              <button className="btn ghost" aria-label={`Reconstruir índice de ${name}`} onClick={() => void api.rebuildIndex(s.root).catch(() => {})}>Reconstruir</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function SettingsApp(_props: { winId?: string }) {
  const { settings, update } = useSettings();
  const { list, rename, remove } = useWorkspaces();
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="app settings">
      <section>
        <h3>Voz</h3>
        <label className="row"><input type="checkbox" checked={settings.voiceEnabled} onChange={(e) => update({ voiceEnabled: e.target.checked })} /> Ligar o Jarvis (segure F8 para falar)</label>
        <label className="row"><input type="checkbox" checked={settings.voiceSpeak} disabled={!settings.voiceEnabled} onChange={(e) => update({ voiceSpeak: e.target.checked })} /> Ler respostas em voz alta</label>
        <p className="sub">O áudio vai para os servidores do Google enquanto o microfone está aberto.</p>
        <VoiceKey />
      </section>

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
      <FilesSettings />
      <ProfileSettings />
      <TokenSettings />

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
