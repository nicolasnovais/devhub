import { useMemo, useState } from 'react';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function Node({ name, value, depth }: { name: string | null; value: Json; depth: number }) {
  const [open, setOpen] = useState(depth < 1);
  const label = name === null ? null : <span className="jk">{JSON.stringify(name)}: </span>;
  if (value === null || typeof value !== 'object') {
    const cls = value === null ? 'jn' : typeof value === 'string' ? 'js' : typeof value === 'number' ? 'jnum' : 'jb';
    return <div className="jrow" style={{ paddingLeft: depth * 16 }}>{label}<span className={cls}>{JSON.stringify(value)}</span></div>;
  }
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value);
  const count = Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`;
  return (
    <>
      <div className="jrow toggle" style={{ paddingLeft: depth * 16 }} onClick={() => setOpen(!open)}>
        <span className="chev">{open ? '▾' : '▸'}</span>{label}<span className="jc">{count}</span>
      </div>
      {open && entries.slice(0, 2000).map(([k, v]) => <Node key={k} name={Array.isArray(value) ? null : k} value={v} depth={depth + 1} />)}
    </>
  );
}

export function JsonTree({ text }: { text: string }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true as const, value: JSON.parse(text) as Json };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }, [text]);
  if (!parsed.ok) return <div className="band bad" role="alert"><span>JSON inválido: {parsed.error}. Use "Fonte" para editar.</span></div>;
  return <div className="json"><Node name={null} value={parsed.value} depth={0} /></div>;
}
