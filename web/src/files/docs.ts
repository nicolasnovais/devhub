import { create } from 'zustand';
import type { Eol, FilesChanged, FileStat, FileText } from '../../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { notify } from '../notify/store.ts';
import { baseName, isUnder, keyOf } from './paths.ts';

export type Doc = {
  path: string;
  state: 'loading' | 'ready' | 'binary' | 'error';
  error: string | null;
  text: string;
  /** Text as it is on disk at `base`. `dirty` is `text !== saved`. */
  saved: string;
  /** Bumped whenever `text` is replaced from outside the editor (reload, restore). */
  version: number;
  base: FileStat;
  eol: Eol;
  bom: boolean;
  readOnly: boolean;
  reason: string | null;
  dirty: boolean;
  restored: boolean;
  disk: 'same' | 'changed' | 'deleted';
  diskText: string | null;
  reveal: { line: number; col: number } | null;
};

export const DRAFT_DELAY_MS = 1000;

type DocsStore = {
  docs: Record<string, Doc>;
  open(path: string): Promise<void>;
  close(path: string): Promise<void>;
  edit(path: string, text: string): void;
  save(path: string): Promise<boolean>;
  saveAll(paths: string[]): Promise<void>;
  reload(path: string): Promise<void>;
  keepMine(path: string): Promise<void>;
  discard(path: string): Promise<void>;
  onDisk(c: FilesChanged): Promise<void>;
  retarget(from: string, to: string): void;
  reveal(path: string, pos: { line: number; col: number } | null): void;
};

const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Positions asked for before the document exists: openFile runs before the tab mounts. */
const pendingReveals = new Map<string, { line: number; col: number }>();
const warnedFull = new Set<string>();
const blank = (path: string): Doc => ({
  path, state: 'loading', error: null, text: '', saved: '', version: 0, base: { mtime: 0, size: 0 }, eol: 'lf', bom: false,
  readOnly: false, reason: null, dirty: false, restored: false, disk: 'same', diskText: null, reveal: null,
});
const fromText = (prev: Doc, t: FileText): Doc => ({
  ...prev, state: 'ready', error: null, text: t.content, saved: t.content, version: prev.version + 1, base: { mtime: t.mtime, size: t.size },
  eol: t.eol, bom: t.bom, readOnly: t.readOnly, reason: t.reason, dirty: false, restored: false, disk: 'same', diskText: null,
});
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useDocs = create<DocsStore>((set, get) => {
  const patch = (path: string, p: Partial<Doc> | ((d: Doc) => Partial<Doc>)) =>
    set((s) => {
      const k = keyOf(path);
      const d = s.docs[k];
      if (!d) return s;
      return { docs: { ...s.docs, [k]: { ...d, ...(typeof p === 'function' ? p(d) : p) } } };
    });
  const put = (doc: Doc) => set((s) => ({ docs: { ...s.docs, [keyOf(doc.path)]: doc } }));
  const cancelDraft = (path: string) => {
    clearTimeout(timers.get(keyOf(path)));
    timers.delete(keyOf(path));
  };
  const scheduleDraft = (path: string) => {
    cancelDraft(path);
    timers.set(keyOf(path), setTimeout(() => {
      timers.delete(keyOf(path));
      const cur = get().docs[keyOf(path)];
      if (!cur?.dirty) return;
      api.putDraft({ path: cur.path, content: cur.text, baseMtime: cur.base.mtime, baseSize: cur.base.size }).catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 409 && !warnedFull.has(keyOf(path))) {
          warnedFull.add(keyOf(path));
          void notify('warn', 'Rascunho não guardado', 'Limite de 20 rascunhos atingido. Salve ou descarte outros arquivos.');
        }
      });
    }, DRAFT_DELAY_MS));
  };

  return {
    docs: {},

    async open(path) {
      const k = keyOf(path);
      const existing = get().docs[k];
      if (existing && existing.state !== 'error') {
        // Documents outlive their window, and the server reports nothing while no window watches them.
        if (existing.state === 'ready') void get().onDisk({ root: '', paths: [existing.path] });
        return;
      }
      const reveal = pendingReveals.get(k) ?? existing?.reveal ?? null;
      pendingReveals.delete(k);
      put({ ...blank(path), reveal });
      try {
        const t = await api.readFile(path);
        let draft = null;
        try {
          draft = await api.getDraft(path);
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 404)) {
            patch(path, { state: 'error', error: 'Não foi possível verificar o rascunho deste arquivo. Feche e abra de novo.' });
            return;
          }
        }
        const doc = fromText(get().docs[keyOf(path)] ?? blank(path), t);
        if (draft && !t.readOnly) {
          const stale = draft.baseMtime !== t.mtime || draft.baseSize !== t.size;
          put({ ...doc, text: draft.content, base: { mtime: draft.baseMtime, size: draft.baseSize }, saved: stale ? '\u0000' : t.content, dirty: true, restored: true, disk: stale ? 'changed' : 'same', diskText: stale ? t.content : null });
        } else put(doc);
      } catch (e) {
        // A draft outlives its file: the edits come back, and saving recreates the file.
        const orphan = e instanceof ApiError && e.status === 404 ? await api.getDraft(path).catch(() => null) : null;
        if (orphan) {
          const d = get().docs[k] ?? blank(path);
          put({ ...d, state: 'ready', error: null, text: orphan.content, saved: '\u0000', version: d.version + 1, base: { mtime: orphan.baseMtime, size: orphan.baseSize }, dirty: true, restored: true, disk: 'deleted' });
        } else if (e instanceof ApiError && e.status === 415) patch(path, { state: 'binary' });
        else patch(path, { state: 'error', error: errText(e) });
      }
    },

    async close(path) {
      cancelDraft(path);
      set((s) => {
        const docs = { ...s.docs };
        delete docs[keyOf(path)];
        return { docs };
      });
    },

    edit(path, text) {
      const d = get().docs[keyOf(path)];
      if (!d || d.readOnly) return;
      patch(path, { text, dirty: text !== d.saved });
      cancelDraft(path);
      if (text === d.saved) {
        void api.deleteDraft(path).catch(() => {});
        return;
      }
      scheduleDraft(path);
    },

    async save(path) {
      const d = get().docs[keyOf(path)];
      if (!d || d.readOnly || d.state !== 'ready') return false;
      cancelDraft(path);
      const text = d.text;
      try {
        const st = await api.writeFile({ path: d.path, content: text, baseMtime: d.base.mtime, baseSize: d.base.size, eol: d.eol, bom: d.bom });
        patch(path, (cur) => ({ base: st, saved: text, dirty: cur.text !== text, disk: 'same', diskText: null, restored: false }));
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          let gone = false;
          const cur = await api.readFile(d.path).catch((re: unknown) => {
            gone = re instanceof ApiError && re.status === 404;
            return null;
          });
          patch(path, { disk: gone ? 'deleted' : 'changed', diskText: cur?.content ?? null });
          if (get().docs[keyOf(path)]?.dirty) scheduleDraft(path);
          await notify('warn', 'O arquivo mudou no disco', `${baseName(d.path)} foi alterado por outro programa. Escolha o que fazer na faixa do editor.`);
        } else {
          if (get().docs[keyOf(path)]?.dirty) scheduleDraft(path);
          await notify('error', `Não foi possível salvar ${baseName(d.path)}`, errText(e));
        }
        return false;
      }
    },

    async saveAll(paths) {
      for (const p of paths) if (get().docs[keyOf(p)]?.dirty) await get().save(p);
    },

    async reload(path) {
      cancelDraft(path);
      try {
        const t = await api.readFile(path);
        set((s) => {
          const k = keyOf(path);
          const d = s.docs[k];
          return d ? { docs: { ...s.docs, [k]: fromText(d, t) } } : s;
        });
        await api.deleteDraft(path).catch(() => {});
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) patch(path, { disk: 'deleted' });
        else patch(path, { state: 'error', error: errText(e) });
      }
    },

    async keepMine(path) {
      try {
        const t = await api.readFile(path);
        patch(path, (d) => ({ base: { mtime: t.mtime, size: t.size }, saved: t.content, dirty: d.text !== t.content, disk: 'same', diskText: null }));
      } catch {
        patch(path, { disk: 'same', diskText: null }); // deleted on disk: saving recreates it
      }
    },

    async discard(path) {
      await get().reload(path);
      if (get().docs[keyOf(path)]?.disk !== 'deleted') return;
      // reload keeps the draft of a missing file, but here the user chose to drop it.
      await api.deleteDraft(path).catch(() => {});
      patch(path, { state: 'error', error: 'Arquivo apagado no disco.', text: '', saved: '', dirty: false, restored: false, disk: 'same' });
    },

    async onDisk(c) {
      const targets = Object.values(get().docs).filter((d) => d.state === 'ready' && (c.full ? isUnder(d.path, c.root) : c.paths.some((p) => keyOf(p) === keyOf(d.path))));
      for (const d of targets) {
        try {
          const t = await api.readFile(d.path);
          const cur = get().docs[keyOf(d.path)];
          if (!cur) continue;
          if (t.mtime === cur.base.mtime && t.size === cur.base.size) {
            if (cur.disk === 'deleted') patch(d.path, { disk: 'same' });
            continue;
          }
          if (!cur.dirty) set((s) => ({ docs: { ...s.docs, [keyOf(d.path)]: { ...fromText(cur, t), reveal: cur.reveal } } }));
          else patch(d.path, { disk: 'changed', diskText: t.content });
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) patch(d.path, { disk: 'deleted' });
        }
      }
    },

    retarget(from, to) {
      const moved: string[] = [];
      set((s) => {
        const docs: Record<string, Doc> = {};
        for (const [k, d] of Object.entries(s.docs)) {
          if (!isUnder(d.path, from)) {
            docs[k] = d;
            continue;
          }
          const path = `${to}${d.path.slice(from.replace(/[\\/]+$/, '').length)}`;
          docs[keyOf(path)] = { ...d, path };
          if (timers.has(k)) {
            clearTimeout(timers.get(k));
            timers.delete(k);
            moved.push(path);
          }
        }
        return { docs };
      });
      for (const p of moved) scheduleDraft(p);
    },

    reveal(path, pos) {
      const k = keyOf(path);
      if (get().docs[k]) patch(path, { reveal: pos });
      else if (pos) pendingReveals.set(k, pos);
      else pendingReveals.delete(k);
    },
  };
});

export const docOf = (path: string): Doc | undefined => useDocs.getState().docs[keyOf(path)];
