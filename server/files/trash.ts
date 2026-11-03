import { execFile } from 'node:child_process';

// Fixed script. Paths arrive only through $env:DEVHUB_TRASH (one per line); nothing is concatenated into it.
// SHFileOperation flags: FOF_SILENT 0x4 | FOF_NOCONFIRMATION 0x10 | FOF_ALLOWUNDO 0x40 | FOF_NOERRORUI 0x400 = 0x454.
export const TRASH_SCRIPT = [
  "$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8",
  "Add-Type -TypeDefinition @'",
  'using System; using System.Runtime.InteropServices;',
  'public static class DhTrash {',
  '  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]',
  '  struct Op { public IntPtr hwnd; public uint wFunc; public string pFrom; public string pTo; public ushort fFlags; public bool fAnyOperationsAborted; public IntPtr hNameMappings; public string lpszProgressTitle; }',
  '  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperation(ref Op op);',
  '  public static int Recycle(string path) {',
  '    var op = new Op { wFunc = 3, pFrom = path + "\\0\\0", fFlags = 0x0454 };',
  '    int r = SHFileOperation(ref op);',
  '    return r != 0 ? r : (op.fAnyOperationsAborted ? -1 : 0);',
  '  }',
  '}',
  "'@",
  '$items = @($env:DEVHUB_TRASH -split "`n")',
  'for ($i = 0; $i -lt $items.Count; $i++) {',
  '  $p = $items[$i]',
  '  if (-not (Test-Path -LiteralPath $p)) { "ERR`t$i`tnot_found"; continue }',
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

export function createTrash(exec: TrashExec = runPowerShell): Trash {
  return async (paths) => {
    if (paths.length === 0) return [];
    let out: string;
    try {
      out = await exec(TRASH_SCRIPT, { ...process.env, DEVHUB_TRASH: paths.join('\n') });
    } catch {
      throw new Error('trash_unavailable');
    }
    return parseTrashOutput(out, paths);
  };
}
