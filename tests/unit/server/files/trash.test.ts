import { describe, expect, it, vi } from 'vitest';
import { createTrash, parseTrashOutput, TRASH_SCRIPT } from '../../../../server/files/trash.ts';

describe('trash', () => {
  it('parses OK and ERR lines by index and fills gaps as errors', () => {
    const paths = ['C:\\a', 'C:\\b', 'C:\\c'];
    expect(parseTrashOutput('OK\t0\r\nERR\t1\tnot_found\r\n', paths)).toEqual([
      { path: 'C:\\a', error: null },
      { path: 'C:\\b', error: 'Não encontrado' },
      { path: 'C:\\c', error: 'Sem resposta do Windows' },
    ]);
    expect(parseTrashOutput('ERR\t0\tcode_5\n', ['C:\\a'])[0].error).toBe('O Windows recusou (código 5)');
  });

  it('passes paths only through DEVHUB_TRASH, one per line', async () => {
    const exec = vi.fn(async () => 'OK\t0\nOK\t1\n');
    const trash = createTrash(exec);
    expect(await trash(['C:\\a b\\x.txt', 'C:\\y'])).toEqual([{ path: 'C:\\a b\\x.txt', error: null }, { path: 'C:\\y', error: null }]);
    const [script, env] = exec.mock.calls[0] as unknown as [string, NodeJS.ProcessEnv];
    expect(script).toBe(TRASH_SCRIPT);
    expect(script).not.toContain('x.txt');
    expect(env.DEVHUB_TRASH).toBe('C:\\a b\\x.txt\nC:\\y');
  });

  it('reports trash_unavailable when PowerShell fails to start', async () => {
    const trash = createTrash(async () => { throw Object.assign(new Error('spawn'), { code: 'ENOENT' }); });
    await expect(trash(['C:\\a'])).rejects.toThrow('trash_unavailable');
  });

  it('never permanently deletes: flags add FOF_WANTNUKEWARNING and refuse non-fixed drives', () => {
    expect(TRASH_SCRIPT).toContain('0x4454');
    expect(TRASH_SCRIPT).not.toContain('0x0454');
    expect(TRASH_SCRIPT).toContain('no_bin');
    expect(TRASH_SCRIPT).toContain("DriveType -ne 'Fixed'");
  });

  it('maps no_bin to a pt-BR message', () => {
    expect(parseTrashOutput('ERR\t0\tno_bin\n', ['D:\\a'])[0].error).toBe('Esta unidade não tem Lixeira; apague pelo Explorer');
  });

  it('rejects invalid paths without sending them to PowerShell and keeps input order', async () => {
    const exec = vi.fn(async (_s: string, env: NodeJS.ProcessEnv) => {
      const n = env.DEVHUB_TRASH!.split('\n').length;
      return Array.from({ length: n }, (_, i) => `OK\t${i}\n`).join('');
    });
    const trash = createTrash(exec);
    const r = await trash(['C:\\ok1', 'relative\\x', 'C:\\bad\nC:\\evil', 'C:\\ok2', 'C:\\nul\0x', '/posix/path']);
    expect(r).toEqual([
      { path: 'C:\\ok1', error: null },
      { path: 'relative\\x', error: 'Caminho inválido' },
      { path: 'C:\\bad\nC:\\evil', error: 'Caminho inválido' },
      { path: 'C:\\ok2', error: null },
      { path: 'C:\\nul\0x', error: 'Caminho inválido' },
      { path: '/posix/path', error: 'Caminho inválido' },
    ]);
    expect(exec).toHaveBeenCalledTimes(1);
    const env = exec.mock.calls[0][1] as NodeJS.ProcessEnv;
    expect(env.DEVHUB_TRASH).toBe('C:\\ok1\nC:\\ok2');
  });

  it('sends at most 100 paths per PowerShell call', async () => {
    const exec = vi.fn(async (_s: string, env: NodeJS.ProcessEnv) => {
      const n = env.DEVHUB_TRASH!.split('\n').length;
      return Array.from({ length: n }, (_, i) => `OK\t${i}\n`).join('');
    });
    const paths = Array.from({ length: 250 }, (_, i) => `C:\\f${i}`);
    const r = await createTrash(exec)(paths);
    expect(exec).toHaveBeenCalledTimes(3);
    expect(r).toHaveLength(250);
    expect(r.every((x) => x.error === null)).toBe(true);
    expect(r.map((x) => x.path)).toEqual(paths);
  });
});
