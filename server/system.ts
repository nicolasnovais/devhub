import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const startupShortcut = () => join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'DEVHUB.lnk');

export function isAutostartInstalled(): Promise<boolean> {
  if (existsSync(startupShortcut())) return Promise.resolve(true);
  return new Promise((resolve) => {
    execFile('schtasks', ['/Query', '/TN', 'DEVHUB'], { windowsHide: true }, (err) => resolve(!err));
  });
}
