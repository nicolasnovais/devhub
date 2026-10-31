import type { Health, HistoryRange, Notification, NotificationKind, Project, ProjectsState, PtySessionInfo, Sample, Settings, ShellId, ShellOption, SystemInfo, WindowRow, Workspace } from '../../../shared/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const data = (await res.json()) as { error?: string; message?: string };
      message = data.message ?? data.error ?? message;
    } catch {
      // body was not JSON
    }
    throw new ApiError(res.status, message);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  health: () => req<Health>('GET', '/api/health'),
  system: () => req<SystemInfo>('GET', '/api/system'),
  getSettings: () => req<Settings>('GET', '/api/settings'),
  putSettings: (patch: Partial<Settings>) => req<Settings>('PUT', '/api/settings', patch),
  listWorkspaces: () => req<Workspace[]>('GET', '/api/workspaces'),
  createWorkspace: (name: string) => req<Workspace>('POST', '/api/workspaces', { name }),
  patchWorkspace: (id: string, patch: { name?: string; position?: number }) => req<Workspace>('PATCH', `/api/workspaces/${id}`, patch),
  deleteWorkspace: (id: string) => req<void>('DELETE', `/api/workspaces/${id}`),
  getWindows: (id: string) => req<WindowRow[]>('GET', `/api/workspaces/${id}/windows`),
  putWindows: (id: string, rows: WindowRow[]) => req<void>('PUT', `/api/workspaces/${id}/windows`, rows),
  listNotifications: () => req<Notification[]>('GET', '/api/notifications'),
  createNotification: (n: { kind: NotificationKind; title: string; body: string }) => req<Notification>('POST', '/api/notifications', n),
  markRead: (id: string) => req<Notification>('PATCH', `/api/notifications/${id}`, { read: true }),
  projects: () => req<ProjectsState>('GET', '/api/projects'),
  patchProject: (path: string, patch: { hidden?: boolean; pinned?: boolean }) => req<Project>('PATCH', '/api/projects', { path, ...patch }),
  addExtra: (path: string) => req<Project>('POST', '/api/projects/extra', { path }),
  removeExtra: (path: string) => req<void>('DELETE', '/api/projects/extra', { path }),
  rescan: () => req<ProjectsState>('POST', '/api/projects/rescan'),
  setProjectWorkspace: (path: string, workspaceId: string) => req<void>('PUT', '/api/projects/workspace', { path, workspaceId }),
  openExternal: (path: string, target: 'vscode' | 'explorer') => req<void>('POST', '/api/projects/open-external', { path, target }),
  shells: () => req<ShellOption[]>('GET', '/api/pty/shells'),
  createPty: (o: { cwd?: string; projectPath?: string; script?: string; shell?: ShellId }) => req<PtySessionInfo>('POST', '/api/pty', o),
  killPty: (id: string) => req<void>('DELETE', `/api/pty/${id}`),
  history: (range: HistoryRange) => req<Sample[]>('GET', `/api/telemetry/history?range=${range}`),
};
