import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ClaudeApproval, ClaudeMessage, ClaudeTool } from '../../../shared/types.ts';
import { useClaude } from '../claude/store.ts';
import { renderMarkdown } from '../files/previews/Markdown.tsx';
import { useProjects } from '../projects/store.ts';

const folder = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
const RESULT: Record<ClaudeTool['result'], string> = { auto: 'leitura', approved: 'aprovado', denied: 'negado' };

/** An image loads by itself, so text planted in a project could send data out through its URL. Only the alt text stays. */
export function withoutImages(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  for (const img of doc.querySelectorAll('img')) img.replaceWith(doc.createTextNode(img.getAttribute('alt') ?? ''));
  return doc.body.firstElementChild!.innerHTML;
}

function Text({ md, dir }: { md: string; dir: string }) {
  const html = useMemo(() => withoutImages(renderMarkdown(md, dir)), [md, dir]);
  return <div className="claude-md" dangerouslySetInnerHTML={{ __html: html }} />;
}

function Message({ m, dir }: { m: ClaudeMessage; dir: string }) {
  if (m.kind === 'tool') {
    const t = JSON.parse(m.body) as ClaudeTool;
    return <p className={`claude-tool ${t.result}`}><b>{t.tool}</b> <span>{t.summary}</span> <i>{RESULT[t.result]}</i></p>;
  }
  if (m.kind === 'error') return <p className="claude-error" role="alert">{m.body}</p>;
  if (m.kind === 'user') return <p className="claude-user">{m.body}</p>;
  return <Text md={m.body} dir={dir} />;
}

function Approval({ a }: { a: ClaudeApproval }) {
  const { decide } = useClaude.getState();
  return (
    <section className="claude-approval" aria-label="Aprovação pendente">
      <h4>O Claude quer usar {a.tool}</h4>
      <pre>{a.detail}</pre>
      <div>
        <button className="btn" onClick={() => void decide('once')}>Aprovar</button>
        {a.allowChat && <button className="btn ghost" onClick={() => void decide('chat')}>Aprovar nesta conversa</button>}
        <button className="btn danger" onClick={() => void decide('deny')}>Negar</button>
      </div>
    </section>
  );
}

function Conversation() {
  const detail = useClaude((s) => s.detail)!;
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const { send, stop } = useClaude.getState();
  const busy = detail.chat.state !== 'idle';
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [detail.messages.length, detail.partial, detail.approval]);
  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setText('');
    if (!(await send(t))) setText(t);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    void submit();
  };
  return (
    <div className="claude-chat">
      <header><b>{detail.chat.title}</b> <span className="sub">{folder(detail.chat.projectPath)}</span></header>
      <div className="claude-log" role="log">
        {detail.messages.map((m) => <Message key={m.id} m={m} dir={detail.chat.projectPath} />)}
        {detail.partial && <Text md={detail.partial} dir={detail.chat.projectPath} />}
        {detail.approval && <Approval a={detail.approval} />}
        {busy && !detail.approval && !detail.partial && <p className="sub">Trabalhando…</p>}
        <div ref={end} />
      </div>
      <div className="claude-compose">
        <textarea aria-label="Mensagem para o Claude" rows={2} value={text} placeholder="Peça algo ao Claude. Enter envia, Shift+Enter quebra a linha." onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
        {busy ? <button className="btn danger" onClick={() => void stop()}>Parar</button> : <button className="btn" disabled={!text.trim()} onClick={() => void submit()}>Enviar</button>}
      </div>
    </div>
  );
}

export function ClaudeApp(_: { winId: string }) {
  const { chats, detail, error } = useClaude();
  const { open, create, remove, load } = useClaude.getState();
  const projects = useProjects((s) => s.projects);
  const visible = projects.filter((p) => !p.hidden && !p.missing);
  const [path, setPath] = useState('');
  const chosen = visible.some((p) => p.path === path) ? path : visible[0]?.path ?? '';
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="app claude">
      <aside className="claude-side">
        <select aria-label="Projeto da nova conversa" value={chosen} onChange={(e) => setPath(e.target.value)}>
          {visible.map((p) => <option key={p.path} value={p.path}>{p.name}</option>)}
        </select>
        <button className="btn" disabled={!chosen} onClick={() => void create(chosen)}>Nova conversa</button>
        <ul>
          {chats.map((c) => (
            <li key={c.id} className={c.id === detail?.chat.id ? 'on' : ''}>
              <button onClick={() => void open(c.id)}>
                <b>{c.title}</b>
                <span className="sub">{folder(c.projectPath)}{c.state === 'waiting' ? ' · aprovação' : c.state === 'running' ? ' · trabalhando' : ''}</span>
              </button>
              <button className="claude-del" aria-label={`Apagar ${c.title}`} disabled={c.state !== 'idle'} onClick={() => void remove(c.id)}>×</button>
            </li>
          ))}
        </ul>
      </aside>
      <main className="claude-main">
        {error && <p className="claude-error" role="alert">{error}</p>}
        {detail ? <Conversation /> : <p className="sub">Escolha um projeto e comece uma conversa. O Claude pede aprovação antes de alterar arquivos ou rodar comandos.</p>}
      </main>
    </div>
  );
}
