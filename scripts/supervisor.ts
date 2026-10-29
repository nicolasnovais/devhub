import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { join, resolve } from 'node:path';
import { expiredLogs, findBrowser, logFileName, shouldRestart } from './restart-policy.ts';

const root = resolve(import.meta.dirname, '..');
const dataDir = process.env.DEVHUB_DATA ?? join(root, 'data');
const logsDir = join(dataDir, 'logs');
const noBrowser = process.argv.includes('--no-browser');
mkdirSync(logsDir, { recursive: true });

let logDay = '';
const log = (line: string) => {
  const name = logFileName(new Date());
  if (name !== logDay) {
    logDay = name;
    for (const f of expiredLogs(readdirSync(logsDir), new Date())) rmSync(join(logsDir, f), { force: true });
  }
  const safe = line.replace(/([?&]t=)[0-9a-f]+/gi, '$1***');
  appendFileSync(join(logsDir, name), `[${new Date().toISOString()}] ${safe}\n`);
};

const readConfig = (): { token: string; port: number } | null => {
  try {
    return JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8'));
  } catch {
    return null;
  }
};

const portOpen = (port: number) =>
  new Promise<boolean>((done) => {
    const s = connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); done(true); });
    s.once('error', () => done(false));
  });

/** True only when the listener answers like DEVHUB: GET /api/health without cookie is 401 {error:'unauthorized'}. */
async function isDevhub(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(3000) });
    if (res.status !== 401) return false;
    const body = (await res.json()) as { error?: string };
    return body.error === 'unauthorized';
  } catch {
    return false;
  }
}

async function waitPort(port: number, timeoutMs = 20_000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await portOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function openBrowser(): void {
  const cfg = readConfig();
  if (noBrowser || !cfg) return;
  const local = process.env.LOCALAPPDATA ?? '';
  const exe = findBrowser(
    [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      join(local, 'Google/Chrome/Application/chrome.exe'),
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ],
    existsSync,
  );
  if (!exe) return log('nenhum Chrome/Edge encontrado; abra o link manualmente');
  spawn(exe, [`--app=http://127.0.0.1:${cfg.port}/auth?t=${cfg.token}`, '--start-maximized'], { detached: true, stdio: 'ignore' }).on('error', (e) => log(`falha ao abrir o navegador: ${e.message}`)).unref();
  log(`navegador aberto: ${exe}`);
}

const history: number[] = [];
let opened = false;

function start(): void {
  const child = spawn(process.execPath, [join(root, 'server', 'index.ts')], { cwd: root, windowsHide: true, env: process.env });
  child.on('error', (e) => log(`ERRO ao iniciar o servidor: ${e.message}`));
  child.stdout.on('data', (d) => log(String(d).trimEnd()));
  child.stderr.on('data', (d) => log(`ERRO ${String(d).trimEnd()}`));
  child.on('exit', (code) => {
    log(`servidor saiu (código ${code})`);
    const now = Date.now();
    if (shouldRestart(history, now)) {
      history.push(now);
      setTimeout(start, 1000);
    } else {
      log('reinícios demais em 1 minuto; supervisor parou');
      process.exit(1);
    }
  });
  if (!opened) {
    opened = true;
    const port = Number(process.env.DEVHUB_PORT ?? readConfig()?.port ?? 7777);
    void waitPort(port).then((up) => (up ? openBrowser() : log('servidor não abriu a porta em 20s')));
  }
}

const port = Number(process.env.DEVHUB_PORT ?? readConfig()?.port ?? 7777);
if (await portOpen(port)) {
  if (await isDevhub(port)) {
    log('servidor já estava rodando; só abrindo o navegador');
    openBrowser();
  } else {
    log(`porta ${port} ocupada por outro programa (não é o DEVHUB); não abri o navegador`);
  }
} else {
  log('supervisor iniciado');
  start();
}
