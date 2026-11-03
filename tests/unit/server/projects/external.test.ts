import { describe, expect, it, vi } from 'vitest';
import { createOpener, vscodeExe } from '../../../../server/projects/external.ts';

describe('vscodeExe', () => {
  it('prefers the per-user install and falls back to Program Files', () => {
    const env = { LOCALAPPDATA: 'C:\\U\\AppData\\Local', ProgramFiles: 'C:\\PF' };
    expect(vscodeExe(env, (p) => p.startsWith('C:\\U'))).toBe('C:\\U\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe');
    expect(vscodeExe(env, (p) => p.startsWith('C:\\PF'))).toBe('C:\\PF\\Microsoft VS Code\\Code.exe');
    expect(vscodeExe(env, () => false)).toBeNull();
  });
});

describe('createOpener', () => {
  it('launches Explorer or VSCode with the path as a single argument', async () => {
    const launch = vi.fn();
    const open = createOpener(launch, () => 'C:\\Code.exe');
    expect(await open('explorer', 'C:\\P & calc')).toBe('ok');
    expect(await open('vscode', 'C:\\P')).toBe('ok');
    expect(launch.mock.calls).toEqual([['explorer.exe', ['C:\\P & calc']], ['C:\\Code.exe', ['C:\\P']]]);
    expect(await createOpener(launch, () => null)('vscode', 'C:\\P')).toBe('not_found');
  });
  it('opens Explorer with the item selected when asked', async () => {
    const launch = vi.fn();
    const open = createOpener(launch, () => null);
    expect(await open('explorer', 'C:\\Code\\app\\a.ts', { select: true })).toBe('ok');
    expect(launch).toHaveBeenCalledWith('explorer.exe', ['/select,"C:\\Code\\app\\a.ts"'], { verbatim: true });
  });
});
