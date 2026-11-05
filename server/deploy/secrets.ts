import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';

export type Cipher = { protect(plain: string): Promise<string>; unprotect(b64: string): Promise<string> };
export type TokenStore = { get(): Promise<string | null>; set(token: string): Promise<void>; clear(): Promise<void>; configured(): boolean };

// Fixed scripts. Input is base64 on stdin, so the secret is never on a command line and encoding is not a concern.
const HEAD = "$ProgressPreference='SilentlyContinue'; Add-Type -AssemblyName System.Security; $in=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());";
const PROTECT = `${HEAD} [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($in,$null,'CurrentUser'))`;
const UNPROTECT = `${HEAD} [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($in,$null,'CurrentUser'))`;

function run(script: string, stdin: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => child.kill(), 20_000);
    child.stdout.on('data', (b: Buffer) => (out += b.toString('ascii')));
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && out.trim()) resolve(out.trim());
      else reject(new Error('DPAPI indisponível'));
    });
    child.stdin.end(stdin);
  });
}

export const dpapi: Cipher = {
  protect: (plain) => run(PROTECT, Buffer.from(plain, 'utf8').toString('base64')),
  unprotect: async (b64) => Buffer.from(await run(UNPROTECT, b64), 'base64').toString('utf8'),
};

export function createTokenStore(o: { file: string; cipher?: Cipher }): TokenStore {
  const cipher = o.cipher ?? dpapi;
  let cached: string | null = null;
  return {
    configured: () => existsSync(o.file),
    async get() {
      if (cached) return cached;
      if (!existsSync(o.file)) return null;
      cached = await cipher.unprotect(await readFile(o.file, 'utf8'));
      return cached;
    },
    async set(token) {
      await writeFile(o.file, await cipher.protect(token));
      cached = token;
    },
    async clear() {
      rmSync(o.file, { force: true });
      cached = null;
    },
  };
}

export const redact = (text: string, token: string | null): string => (token ? text.split(token).join('***') : text);
