import { useEffect, useState, type KeyboardEvent } from 'react';
import { useDocs } from '../files/docs.ts';
import { FileTab } from '../files/FileTab.tsx';
import { FilterPanel } from '../files/FilterPanel.tsx';
import { langLabel } from '../files/kinds.ts';
import { filesProps, type FilesProps, type FilesTab } from '../files/open.ts';
import { baseName, isUnder, keyOf, relTo } from '../files/paths.ts';
import { Sidebar } from '../files/Sidebar.tsx';
import { useFiles } from '../files/store.ts';
import { Tree } from '../files/Tree.tsx';
import { useSettings } from '../settings/store.ts';
import { setCloseGuard } from '../wm/guards.ts';
import { useWm } from '../wm/store.ts';

export function FilesApp({ winId }: { winId: string }) {
  const props = filesProps(useWm((s) => s.wins[winId]));
  const info = useFiles((s) => s.info);
  const docs = useDocs((s) => s.docs);
  const showHidden = useSettings((s) => s.settings.showHidden);
  const [selected, setSelected] = useState<string[]>([]);
  const [cursor, setCursor] = useState<{ line: number; col: number } | null>(null);
  const [filter, setFilter] = useState('');
  const [filterMode, setFilterMode] = useState<'name' | 'content'>('name');
  const setP = (p: Partial<FilesProps>) => useWm.getState().setProps(winId, p);

  useEffect(() => {
    if (!useFiles.getState().info) void useFiles.getState().load().catch(() => {});
  }, []);

  const tabPaths = props.tabs.map((t) => t.path);
  useEffect(() => {
    useFiles.getState().watch(winId, props.root ? [props.root, ...props.expanded] : props.expanded, tabPaths);
  }, [winId, props.root, props.expanded.join('|'), tabPaths.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => useFiles.getState().unwatch(winId), [winId]);

  useEffect(
    () =>
      setCloseGuard(winId, () => {
        const p = filesProps(useWm.getState().wins[winId]);
        const n = p.tabs.filter((t) => useDocs.getState().docs[keyOf(t.path)]?.dirty).length;
        return n === 0 || confirm(`Há alterações não salvas em ${n} arquivo(s). Fechar mesmo assim? Os rascunhos continuam guardados e voltam quando você reabrir o arquivo.`);
      }),
    [winId],
  );

  const active = props.tabs.find((t) => props.active && keyOf(t.path) === keyOf(props.active)) ?? null;
  const activeDoc = active ? docs[keyOf(active.path)] : undefined;

  const closeTab = async (path: string) => {
    const d = useDocs.getState().docs[keyOf(path)];
    if (d?.dirty && !confirm(`Descartar as alterações em ${baseName(path)}?`)) return;
    if (d?.dirty) await useDocs.getState().discard(path);
    const stillUsed = useWm.getState().order.some((id) => id !== winId && filesProps(useWm.getState().wins[id]).tabs.some((t) => keyOf(t.path) === keyOf(path)));
    if (!stillUsed) await useDocs.getState().close(path);
    const p = filesProps(useWm.getState().wins[winId]);
    const i = p.tabs.findIndex((t) => keyOf(t.path) === keyOf(path));
    const tabs = p.tabs.filter((t) => keyOf(t.path) !== keyOf(path));
    const next = p.active && keyOf(p.active) === keyOf(path) ? (tabs[Math.min(i, tabs.length - 1)]?.path ?? null) : p.active;
    setP({ tabs, active: next });
  };
  const saveAll = () => void useDocs.getState().saveAll(props.tabs.map((t) => t.path));
  const setMode = (mode: FilesTab['mode']) => {
    if (!active) return;
    setP({ tabs: props.tabs.map((t) => (keyOf(t.path) === keyOf(active.path) ? { ...t, mode } : t)) });
  };

  const onKey = (e: KeyboardEvent) => {
    if (!e.ctrlKey) return;
    const k = e.key.toLowerCase();
    if (k === 'w' && active) { e.preventDefault(); void closeTab(active.path); }
    else if (e.key === 'Tab' && props.tabs.length > 1 && active) {
      e.preventDefault();
      const i = props.tabs.indexOf(active);
      const next = props.tabs[(i + (e.shiftKey ? -1 : 1) + props.tabs.length) % props.tabs.length];
      setP({ active: next.path });
    } else if (k === 's' && e.shiftKey) { e.preventDefault(); saveAll(); }
  };

  const index = props.root ? info?.index.find((s) => isUnder(props.root!, s.root)) : undefined;

  return (
    <div className="files" onKeyDown={onKey}>
      <Sidebar root={props.root} active={props.active} onRoot={(root) => { setSelected([]); setP({ root, cwd: root, expanded: [root] }); }} />
      <div className="files-tree-col">
        {props.root ? (
          <>
            <div className="files-root" title={props.root}>{baseName(props.root)}</div>
            <div className="files-filter">
              <input
                aria-label="Filtrar arquivos"
                placeholder={filterMode === 'name' ? 'Filtrar por nome…' : 'Buscar conteúdo nesta pasta…'}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setFilter(''); }}
              />
              <button className={`tgl ${filterMode === 'content' ? 'on' : ''}`} aria-pressed={filterMode === 'content'} aria-label="Buscar no conteúdo" title="Buscar no conteúdo" onClick={() => setFilterMode(filterMode === 'name' ? 'content' : 'name')}>conteúdo</button>
            </div>
            {filter.trim() ? (
              <FilterPanel root={props.root} query={filter} mode={filterMode} />
            ) : (
              <Tree
                root={props.root}
                expanded={props.expanded}
                selected={selected}
                showHidden={showHidden}
                onExpanded={(expanded) => setP({ expanded })}
                onSelect={setSelected}
                onOpen={(path) => {
                  const known = props.tabs.some((t) => keyOf(t.path) === keyOf(path));
                  setP({ tabs: known ? props.tabs : [...props.tabs, { path, mode: 'preview' }], active: path });
                }}
              />
            )}
          </>
        ) : (
          <p className="files-msg">Escolha uma pasta na barra lateral.</p>
        )}
      </div>
      <div className="files-main">
        <div className="files-tabs" data-testid="files-tabs" role="tablist">
          {props.tabs.map((t) => {
            const d = docs[keyOf(t.path)];
            const on = active && keyOf(active.path) === keyOf(t.path);
            return (
              <div key={keyOf(t.path)} role="tab" aria-selected={!!on} className={`ftab ${on ? 'on' : ''} ${d?.disk === 'deleted' ? 'gone' : ''}`} title={t.path} onClick={() => setP({ active: t.path })}>
                <span>{baseName(t.path)}</span>
                {d?.dirty && <b className="dot" aria-label="não salvo">●</b>}
                <button aria-label={`Fechar ${baseName(t.path)}`} onClick={(e) => { e.stopPropagation(); void closeTab(t.path); }}>×</button>
              </div>
            );
          })}
        </div>
        <div className="files-body">
          {active ? (
            <FileTab key={keyOf(active.path)} tab={active} onMode={setMode} onCursor={(line, col) => setCursor({ line, col })} onSaveAll={saveAll} />
          ) : (
            <p className="files-msg">Nenhum arquivo aberto. Clique num arquivo na árvore ou use Ctrl+K.</p>
          )}
        </div>
        <div className="files-status">
          <span>{active && props.root ? relTo(props.root, active.path) : ''}</span>
          {active && cursor && <span>Ln {cursor.line}, Col {cursor.col}</span>}
          {activeDoc?.state === 'ready' && <span>UTF-8{activeDoc.bom ? ' com BOM' : ''}</span>}
          {activeDoc?.state === 'ready' && <span>{activeDoc.eol.toUpperCase()}</span>}
          {active && <span>{langLabel(active.path)}</span>}
          <span className="grow" />
          {info?.rgError ? <span className="bad">busca indisponível</span> : index && <span>índice: {index.state === 'ready' ? `${index.count} arquivos` : index.state === 'building' ? 'montando…' : 'erro'}</span>}
        </div>
      </div>
    </div>
  );
}
