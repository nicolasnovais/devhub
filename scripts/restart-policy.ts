export const MAX_RESTARTS = 5;
export const WINDOW_MS = 60_000;

export function shouldRestart(history: number[], now: number): boolean {
  return history.filter((t) => now - t < WINDOW_MS).length < MAX_RESTARTS;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const logFileName = (d: Date): string => `devhub-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.log`;

export function expiredLogs(files: string[], now: Date, keepDays = 7): string[] {
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - keepDays).getTime();
  return files.filter((f) => {
    const m = /^devhub-(\d{4})-(\d{2})-(\d{2})\.log$/.exec(f);
    return m !== null && new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() < cutoff;
  });
}

export function findBrowser(candidates: string[], exists: (p: string) => boolean): string | null {
  return candidates.find(exists) ?? null;
}
