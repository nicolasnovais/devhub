import { execFile } from 'node:child_process';

export function isAutostartInstalled(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('schtasks', ['/Query', '/TN', 'DEVHUB'], { windowsHide: true }, (err) => resolve(!err));
  });
}
