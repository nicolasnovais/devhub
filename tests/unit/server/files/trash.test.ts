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
});
