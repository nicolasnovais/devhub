import { describe, expect, it } from 'vitest';
import { detectShells, pickShell, scriptLine, shellOptions } from '../../../../server/pty/shells.ts';

const env = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' };

describe('detectShells', () => {
  it('keeps only the executables that exist, in a fixed order', () => {
    const all = detectShells(env, () => true);
    expect(all.map((s) => s.id)).toEqual(['pwsh', 'powershell', 'gitbash']);
    expect(all[1].file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(all[2]).toMatchObject({ file: 'C:\\Program Files\\Git\\bin\\bash.exe', args: ['--login', '-i'] });
    expect(detectShells(env, (p) => !p.includes('pwsh')).map((s) => s.id)).toEqual(['powershell', 'gitbash']);
  });
});

describe('pickShell', () => {
  const a = detectShells(env, (p) => !p.includes('pwsh'));
  it('honours the request, then the preference, then the first one', () => {
    expect(pickShell(a, 'gitbash', null)?.id).toBe('gitbash');
    expect(pickShell(a, 'pwsh', null)).toBeNull();
    expect(pickShell(a, undefined, 'gitbash')?.id).toBe('gitbash');
    expect(pickShell(a, undefined, 'pwsh')?.id).toBe('powershell');
    expect(pickShell([], undefined, null)).toBeNull();
    expect(shellOptions(a)).toEqual([{ id: 'powershell', label: 'Windows PowerShell' }, { id: 'gitbash', label: 'Git Bash' }]);
  });
});

describe('scriptLine', () => {
  it('ends the session with the script exit code', () => {
    expect(scriptLine('powershell', 'dev')).toBe('npm run dev; exit $LASTEXITCODE\r');
    expect(scriptLine('gitbash', 'test:e2e')).toBe('npm run test:e2e; exit $?\r');
  });
});
