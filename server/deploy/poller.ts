import type { Deployment, DeploymentsInfo, DeployLink, NotificationKind } from '../../shared/types.ts';
import { pathKey } from '../paths.ts';
import { VercelError, type VercelClient } from './vercel.ts';

const IDLE = 60_000;
const ACTIVE = 10_000;
const MAX = 600_000;
const running = (d: Deployment) => d.state === 'QUEUED' || d.state === 'INITIALIZING' || d.state === 'BUILDING';

export type Poller = { tick(): Promise<number>; info(path: string): DeploymentsInfo; start(): () => void; reset(): void };

export function createPoller(d: {
  links(): DeployLink[];
  client(): Promise<VercelClient | null>;
  projectName(path: string): string;
  notify(kind: NotificationKind, title: string, body: string): void;
  emit(path: string): void;
}): Poller {
  const cache = new Map<string, DeploymentsInfo>();
  const finished = new Set<string>();
  let authStopped = false;
  let failures = 0;

  const absorb = (link: DeployLink, list: Deployment[]) => {
    const key = pathKey(link.projectPath);
    const first = !cache.get(key)?.fetchedAt;
    const before = JSON.stringify(cache.get(key)?.deployments ?? null);
    cache.set(key, { deployments: list, fetchedAt: Date.now(), error: null });
    if (JSON.stringify(list) !== before) d.emit(link.projectPath);
    for (const x of list) {
      if (running(x) || finished.has(x.id)) continue;
      finished.add(x.id);
      if (first || !x.production) continue; // the first read after a restart only learns history
      const name = d.projectName(link.projectPath);
      if (x.state === 'ERROR') d.notify('error', `Deploy de ${name} falhou`, x.message ?? x.id);
      else if (x.state === 'READY') d.notify('info', `Deploy de ${name} no ar`, x.message ?? x.url);
    }
  };

  const tick = async (): Promise<number> => {
    if (authStopped) return IDLE;
    const client = await d.client().catch(() => null);
    if (!client) return IDLE;
    let failed = false;
    for (const link of d.links()) {
      if (!link.vercelProjectId) continue;
      try {
        absorb(link, await client.deployments(link.vercelProjectId, link.vercelTeamId));
      } catch (e) {
        if (e instanceof VercelError && (e.status === 401 || e.status === 403)) {
          authStopped = true;
          d.notify('warn', 'Token da Vercel inválido', 'Atualize o token em Configurações, seção Deploy.');
          return IDLE;
        }
        failed = true;
        const key = pathKey(link.projectPath);
        const old = cache.get(key) ?? { deployments: [], fetchedAt: null, error: null };
        cache.set(key, { ...old, error: e instanceof Error ? e.message : String(e) });
      }
    }
    if (failed) {
      failures++;
      return Math.min(IDLE * 2 ** failures, MAX);
    }
    failures = 0;
    const active = [...cache.values()].some((c) => c.deployments.some(running));
    return active ? ACTIVE : IDLE;
  };

  return {
    tick,
    info: (path) => cache.get(pathKey(path)) ?? { deployments: [], fetchedAt: null, error: null },
    reset() {
      authStopped = false;
      failures = 0;
    },
    start() {
      let timer: NodeJS.Timeout;
      let stopped = false;
      const loop = async () => {
        const delay = await tick().catch(() => IDLE);
        if (!stopped) timer = setTimeout(() => void loop(), delay);
      };
      void loop();
      return () => {
        stopped = true;
        clearTimeout(timer);
      };
    },
  };
}
