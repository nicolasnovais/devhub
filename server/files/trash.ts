import { execFile } from 'node:child_process';

// Fixed script. Paths arrive only through $env:DEVHUB_TRASH (one per line); nothing is concatenated into it.
// SHFileOperation flags: FOF_SILENT 0x4 | FOF_NOCONFIRMATION 0x10 | FOF_ALLOWUNDO 0x40 | FOF_NOERRORUI 0x400 | FOF_WANTNUKEWARNING 0x4000 = 0x4454.
// FOF_WANTNUKEWARNING makes Windows ask before a permanent delete, so a failed bin move never deletes silently.
// Only fixed local drives are sent (no_bin otherwise): removable and network drives can skip the bin.
export const TRASH_SCRIPT = [
  "$ProgressPreference='SilentlyContinue'; try { [Console]::OutputEncoding=[Text.Encoding]::UTF8 } catch { }",
  "Add-Type -TypeDefinition @'",
  'using System; using System.Runtime.InteropServices;',
  'public static class DhTrash {',
  '  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]',
  '  struct Op { public IntPtr hwnd; public uint wFunc; public string pFrom; public string pTo; public ushort fFlags; public bool fAnyOperationsAborted; public IntPtr hNameMappings; public string lpszProgressTitle; }',
  '  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperation(ref Op op);',
  '  public static int Recycle(string path) {',
  '    var op = new Op { wFunc = 3, pFrom = path + "\\0\\0", fFlags = 0x4454 };',
  '    int r = SHFileOperation(ref op);',
  '    return r != 0 ? r : (op.fAnyOperationsAborted ? -1 : 0);',
  '  }',
  '}',
  "'@",
  '$items = @($env:DEVHUB_TRASH -split "`n")',
  'for ($i = 0; $i -lt $items.Count; $i++) {',
  '  $p = $items[$i]',
  '  if (-not (Test-Path -LiteralPath $p)) { "ERR`t$i`tnot_found"; continue }',
  "  $d = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($p)); if ($d.DriveType -ne 'Fixed') { \"ERR`t$i`tno_bin\"; continue }",
  '  $r = [DhTrash]::Recycle($p)',
  '  if ($r -eq 0) { "OK`t$i" } else { "ERR`t$i`tcode_$r" }',
  '}',
].join('\n');

export type TrashExec = (script: string, env: NodeJS.ProcessEnv) => Promise<string>;
export type Trash = (paths: string[]) => Promise<{ path: string; error: string | null }[]>;

const runPowerShell: TrashExec = (script, env) =>
  new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { env, windowsHide: true, timeout: 60_000, maxBuffer: 1024 * 1024 },
      (err, stdout) => (err && !stdout ? reject(err) : resolve(String(stdout))),
    );
  });

function message(code: string): string {
  if (code === 'not_found') return 'Não encontrado';
  if (code === 'no_bin') return 'Esta unidade não tem Lixeira; apague pelo Explorer';
  const m = /^code_(-?\d+)$/.exec(code);
  if (m) return m[1] === '-1' ? 'Operação cancelada' : `O Windows recusou (código ${m[1]})`;
  return code;
}

export function parseTrashOutput(out: string, paths: string[]): { path: string; error: string | null }[] {
  const res: (string | null | undefined)[] = paths.map(() => undefined);
  for (const line of out.split(/\r?\n/)) {
    const [kind, idx, code] = line.split('\t');
    const i = Number(idx);
    if (!Number.isInteger(i) || i < 0 || i >= paths.length) continue;
    if (kind === 'OK') res[i] = null;
    else if (kind === 'ERR') res[i] = message(code ?? '');
  }
  return paths.map((path, i) => ({ path, error: res[i] === undefined ? 'Sem resposta do Windows' : (res[i] as string | null) }));
}

// Absolute drive paths only; a newline or NUL would corrupt the one-per-line env var.
const VALID_PATH = /^[a-zA-Z]:\\/;
const CHUNK = 100; // 100 paths keeps DEVHUB_TRASH far below the 32,767-character env var limit.

function isValidPath(path: string): boolean {
  return VALID_PATH.test(path) && !/[\r\n\0]/.test(path);
}

export function createTrash(exec: TrashExec = runPowerShell): Trash {
  return async (paths) => {
    const result = paths.map((path) => ({ path, error: 'Caminho inválido' as string | null }));
    const validIdx = paths.flatMap((path, i) => (isValidPath(path) ? [i] : []));
    for (let start = 0; start < validIdx.length; start += CHUNK) {
      const idxs = validIdx.slice(start, start + CHUNK);
      const chunk = idxs.map((i) => paths[i]);
      let out: string;
      try {
        out = await exec(TRASH_SCRIPT, { ...process.env, DEVHUB_TRASH: chunk.join('\n') });
      } catch {
        throw new Error('trash_unavailable');
      }
      parseTrashOutput(out, chunk).forEach((r, k) => {
        result[idxs[k]] = r;
      });
    }
    return result;
  };
}
