import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GitInfo, ProjectsState, WsEvent } from '../../../../shared/types.ts';
import { createBus } from '../../../../server/bus.ts';
import type { GitReader } from '../../../../server/projects/git.ts';
import { createProjectRegistry, type Watch } from '../../../../server/projects/registry.ts';
import type { Scanned } from '../../../../server/projects/scan.ts';
import type { ProjectPref } from '../../../../server/repo.ts';

const sc = (name: string, p: Partial<Scanned> = {}): Scanned => ({
  path: `C:\\Code\\${name}`, name, stack: 'node', tags: [], hasGit: false, isProject: true, scripts: {}, readme: '', missing: false, extra: false, ...p,
});
const GIT: GitInfo = { branch: 'main', upstream: true, ahead: 1, behind: 0, changed: 0, untracked: 0, lastCommit: 1 };

function setup(o: { scanned: Scanned[]; prefs?: ProjectPref[]; links?: Record<string, string>; git?: Partial<GitReader> }) {
  const bus = createBus();
  const events: ProjectsState[] = [];
  bus.on((e: WsEvent) => { if (e.type === 'projects') events.push(e.data); });
  const cache = new Map<string, GitInfo>();
  const git: GitReader = {
    read: vi.fn(async (p: string) => { cache.set(p.toLowerCase(), GIT); return GIT; }),
    invalidate: vi.fn(),
    cached: (p: string) => cache.get(p.toLowerCase()),
    ...o.git,
  };
  const watchers = new Map<string, (f: string | null) => void>();
  const watch: Watch = (path, fn) => { watchers.set(path, fn); return { close: () => watchers.delete(path) }; };
  const scan = vi.fn(async () => ({ roots: [{ path: 'C:\\Code', ok: true }], projects: o.scanned }));
  const reg = createProjectRegistry({
    bus, git, scan, watch, getRoots: () => ['C:\\Code'], getPrefs: () => o.prefs ?? [], getLinks: () => o.links ?? {}, debounceMs: 0, emitDelayMs: 0,
  });
  return { reg, events, git, watchers, scan };
}

const flush = () => new Promise((r) => setTimeout(r, 5));
afterEach(() => vi.useRealTimers());

describe('project registry', () => {
  it('publishes the merged list: pinned first, then by name; non-projects hidden', async () => {
    const { reg, events } = setup({
      scanned: [sc('zeta'), sc('alpha'), sc('Claude_Economia', { isProject: false, stack: 'folder' }), sc('beta')],
      prefs: [{ key: 'c:\\code\\zeta', path: 'C:\\Code\\zeta', hidden: null, pinned: true, extra: false }, { key: 'c:\\code\\beta', path: 'C:\\Code\\beta', hidden: true, pinned: false, extra: false }],
      links: { 'c:\\code\\alpha': 'ws-1' },
    });
    const s = await reg.refresh();
    expect(s.projects.map((p) => [p.name, p.hidden, p.pinned])).toEqual([
      ['zeta', false, true], ['alpha', false, false], ['beta', true, false], ['Claude_Economia', true, false],
    ]);
    expect(reg.get('c:\\CODE\\alpha')?.workspaceId).toBe('ws-1');
    expect(events).toHaveLength(1);
    expect(reg.allowedDirs()).toEqual(['C:\\Code', 'C:\\Code\\zeta', 'C:\\Code\\alpha', 'C:\\Code\\Claude_Economia', 'C:\\Code\\beta']);
  });

  it('reads git for repositories and republishes', async () => {
    const { reg, events, git } = setup({ scanned: [sc('vp', { hasGit: true }), sc('plain')] });
    await reg.refresh();
    await flush();
    expect(git.read).toHaveBeenCalledTimes(1);
    expect(events.at(-1)!.projects.find((p) => p.name === 'vp')!.git).toEqual(GIT);
    expect(events.at(-1)!.projects.find((p) => p.name === 'plain')!.git).toBeNull();
  });

  it('records git errors', async () => {
    const { reg, events } = setup({ scanned: [sc('vp', { hasGit: true })], git: { read: async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); } } });
    await reg.refresh();
    await flush();
    expect(events.at(-1)!.projects[0].gitError).toBe('git não encontrado');
  });

  it('rescans when a root changes and rereads git when HEAD or index changes', async () => {
    const { reg, git, watchers, scan } = setup({ scanned: [sc('vp', { hasGit: true })] });
    await reg.start();
    expect(scan).toHaveBeenCalledTimes(1);
    watchers.get('C:\\Code')!('novo');
    await flush();
    expect(scan).toHaveBeenCalledTimes(2);
    const gitWatch = watchers.get('C:\\Code\\vp\\.git')!;
    gitWatch('objects');
    gitWatch('HEAD');
    await flush();
    expect(git.invalidate).toHaveBeenCalledTimes(1);
    reg.stop();
    expect(watchers.size).toBe(0);
  });

  it('logs instead of leaking a rejection when a watcher-triggered rescan fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const { reg, watchers, scan } = setup({ scanned: [sc('vp')] });
      await reg.start();
      scan.mockRejectedValueOnce(new Error('boom'));
      watchers.get('C:\\Code')!('novo');
      await flush();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(unhandled).not.toHaveBeenCalled();
      reg.stop();
    } finally {
      process.off('unhandledRejection', unhandled);
      spy.mockRestore();
    }
  });

  it('remerge applies new prefs without scanning', async () => {
    let prefs: ProjectPref[] = [];
    const bus = createBus();
    const scan = vi.fn(async () => ({ roots: [], projects: [sc('a')] }));
    const reg = createProjectRegistry({
      bus, scan, getRoots: () => [], getPrefs: () => prefs, getLinks: () => ({}), watch: () => ({ close() {} }), debounceMs: 0, emitDelayMs: 0,
      git: { read: vi.fn(), invalidate: vi.fn(), cached: () => undefined },
    });
    await reg.refresh();
    prefs = [{ key: 'c:\\code\\a', path: 'C:\\Code\\a', hidden: null, pinned: true, extra: false }];
    expect(reg.remerge().projects[0].pinned).toBe(true);
    expect(scan).toHaveBeenCalledTimes(1);
  });
});
