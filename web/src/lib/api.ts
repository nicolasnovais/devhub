import type { BatchResult, Eol, FileDraft, FileEntry, FilesInfo, FileStat, FileText, Health, HistoryRange, NamesResult, Notification, NotificationKind, Project, ProjectsState, PtySessionInfo, RecentFile, Sample, Settings, ShellId, ShellOption, SystemInfo, WindowRow, Workspace } from '../../../shared/types.ts';

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(status: number, message: string, data: unknown = null) {
    super(message);
    this.status = status;
    this.data = data;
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
    let data: unknown = null;
    try {
      data = await res.json();
      const d = data as { error?: string; message?: string };
      message = d.message ?? d.error ?? message;
    } catch {
      // body was not JSON
    }
    throw new ApiError(res.status, message, data);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const enc = encodeURIComponent;
export const rawUrl = (path: string): string => `/api/files/raw?path=${enc(path)}`;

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
  filesInfo: () => req<FilesInfo>('GET', '/api/files/roots'),
  listDir: (path: string) => req<FileEntry[]>('GET', `/api/files/list?path=${enc(path)}`),
  readFile: (path: string) => req<FileText>('GET', `/api/files/read?path=${enc(path)}`),
  writeFile: (b: { path: string; content: string; baseMtime: number; baseSize: number; eol: Eol; bom: boolean }) => req<FileStat>('PUT', '/api/files/write', b),
  createFile: (path: string, kind: 'file' | 'dir') => req<{ path: string }>('POST', '/api/files/create', { path, kind }),
  renameFile: (path: string, name: string) => req<{ path: string }>('POST', '/api/files/rename', { path, name }),
  moveFiles: (paths: string[], dest: string) => req<BatchResult>('POST', '/api/files/move', { paths, dest }),
  copyFiles: (paths: string[], dest: string) => req<BatchResult>('POST', '/api/files/copy', { paths, dest }),
  trashFiles: (paths: string[]) => req<BatchResult>('POST', '/api/files/trash', { paths }),
  openFileExternal: (path: string, target: 'vscode' | 'explorer') => req<void>('POST', '/api/files/open-external', { path, target }),
  names: (q: string, o: { root?: string; under?: string; limit?: number } = {}) => {
    const p = new URLSearchParams({ q });
    if (o.root) p.set('root', o.root);
    if (o.under) p.set('under', o.under);
    if (o.limit) p.set('limit', String(o.limit));
    return req<NamesResult>('GET', `/api/files/names?${p}`);
  },
  rebuildIndex: (root: string) => req<void>('POST', '/api/files/rebuild', { root }),
  recentFiles: () => req<RecentFile[]>('GET', '/api/files/recent'),
  getDraft: (path: string) => req<FileDraft>('GET', `/api/files/drafts?path=${enc(path)}`),
  putDraft: (d: { path: string; content: string; baseMtime: number; baseSize: number }) => req<void>('PUT', '/api/files/drafts', d),
  deleteDraft: (path: string) => req<void>('DELETE', '/api/files/drafts', { path }),
};
