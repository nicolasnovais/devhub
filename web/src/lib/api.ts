import type { ClaudeChat, ClaudeChatDetail, ClaudeDecision, GamificationProfile, Mission, MissionColumn, MissionCreate, MissionPatch, TodoList, BatchResult, DeployLink, DeploymentsInfo, GitBranch, GitCommit, GitCommitDetail, GitDiff, GitOutput, GitStatus, MigrationsInfo, PushPreview, TokenInfo, VercelProject, Eol, FileDraft, FileEntry, FilesInfo, FileStat, FileText, Health, HistoryRange, NamesResult, Notification, NotificationKind, Project, ProjectsState, PtySessionInfo, RecentFile, Sample, Settings, ShellId, ShellOption, SystemInfo, WindowRow, Workspace } from '../../../shared/types.ts';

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

/** What the push dialog showed; the server refuses the push when it no longer holds. */
export type PushExpected = { expectedBranch: string; expectedTarget: string; expectedHead: string };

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
  gitStatus: (path: string) => req<GitStatus>('GET', `/api/git/status?path=${enc(path)}`),
  gitDiff: (path: string, file: string, staged: boolean) => req<GitDiff>('GET', `/api/git/diff?path=${enc(path)}&file=${enc(file)}&staged=${staged}`),
  gitStage: (path: string, files: string[]) => req<void>('POST', '/api/git/stage', { path, files }),
  gitUnstage: (path: string, files: string[]) => req<void>('POST', '/api/git/unstage', { path, files }),
  gitStageHunk: (path: string, file: string, hunk: number, diffHash: string) => req<void>('POST', '/api/git/stage-hunk', { path, file, hunk, diffHash }),
  gitUnstageHunk: (path: string, file: string, hunk: number, diffHash: string) => req<void>('POST', '/api/git/unstage-hunk', { path, file, hunk, diffHash }),
  gitCommit: (path: string, message: string) => req<GitOutput>('POST', '/api/git/commit', { path, message }),
  gitPushPreview: (path: string) => req<PushPreview>('GET', `/api/git/push-preview?path=${enc(path)}`),
  gitPush: (path: string, confirmName: string | undefined, expected: PushExpected) => req<GitOutput>('POST', '/api/git/push', { path, ...(confirmName === undefined ? {} : { confirmName }), ...expected }),
  gitPull: (path: string) => req<GitOutput>('POST', '/api/git/pull', { path }),
  gitFetch: (path: string) => req<GitOutput>('POST', '/api/git/fetch', { path }),
  gitLog: (path: string, skip: number) => req<GitCommit[]>('GET', `/api/git/log?path=${enc(path)}&skip=${skip}`),
  gitShow: (path: string, hash: string) => req<GitCommitDetail>('GET', `/api/git/show?path=${enc(path)}&hash=${hash}`),
  gitBranches: (path: string) => req<GitBranch[]>('GET', `/api/git/branches?path=${enc(path)}`),
  gitCreateBranch: (path: string, name: string, from?: string) => req<void>('POST', '/api/git/branch', { path, name, ...(from ? { from } : {}) }),
  gitSwitch: (path: string, name: string) => req<void>('POST', '/api/git/switch', { path, name }),
  deployToken: () => req<TokenInfo>('GET', '/api/deploy/token'),
  deploySetToken: (token: string) => req<TokenInfo>('PUT', '/api/deploy/token', { token }),
  deployClearToken: () => req<void>('DELETE', '/api/deploy/token'),
  deployProjects: (path: string) => req<{ projects: VercelProject[]; suggested: string | null }>('GET', `/api/deploy/projects?path=${enc(path)}`),
  deployLink: (path: string) => req<DeployLink>('GET', `/api/deploy/link?path=${enc(path)}`),
  deploySetLink: (l: Omit<DeployLink, 'projectPath'> & { path: string }) => req<DeployLink>('PUT', '/api/deploy/link', l),
  deployments: (path: string) => req<DeploymentsInfo>('GET', `/api/deploy/deployments?path=${enc(path)}`),
  deployLog: (path: string, id: string) => req<{ log: string }>('GET', `/api/deploy/deployments/${enc(id)}/log?path=${enc(path)}`),
  migrations: (path: string) => req<MigrationsInfo>('GET', `/api/deploy/migrations?path=${enc(path)}`),
  markMigration: (path: string, file?: string) => req<void>('PUT', '/api/deploy/migrations/mark', { path, ...(file ? { file } : {}) }),
  unmarkMigration: (path: string, file: string) => req<void>('DELETE', '/api/deploy/migrations/mark', { path, file }),
  gamificationProfile: () => req<GamificationProfile>('GET', '/api/gamification/profile'),
  gamificationSync: () => req<GamificationProfile>('POST', '/api/gamification/sync'),
  voiceKey: () => req<{ configured: boolean }>('GET', '/api/voice/key'),
  voiceSetKey: (key: string) => req<{ configured: boolean }>('PUT', '/api/voice/key', { key }),
  voiceClearKey: () => req<void>('DELETE', '/api/voice/key'),
  voiceSpeak: async (text: string, signal?: AbortSignal): Promise<Blob> => {
    const res = await fetch('/api/voice/speak', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal });
    if (res.ok) return res.blob();
    const d = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(res.status, d?.message ?? res.statusText, d);
  },
  claudeChats: () => req<ClaudeChat[]>('GET', '/api/claude/chats'),
  claudeChat: (id: string) => req<ClaudeChatDetail>('GET', `/api/claude/chats/${id}`),
  claudeCreate: (projectPath: string) => req<ClaudeChat>('POST', '/api/claude/chats', { projectPath }),
  claudeSend: (id: string, text: string) => req<{ ok: true }>('POST', `/api/claude/chats/${id}/messages`, { text }),
  claudeDecide: (id: string, requestId: string, decision: ClaudeDecision) => req<{ ok: true }>('POST', `/api/claude/chats/${id}/approval`, { requestId, decision }),
  claudeStop: (id: string) => req<{ stopped: boolean }>('POST', `/api/claude/chats/${id}/stop`),
  claudeRemove: (id: string) => req<{ ok: true }>('DELETE', `/api/claude/chats/${id}`),
  missions: (archived: boolean) => req<Mission[]>('GET', `/api/missions?archived=${archived ? 1 : 0}`),
  createMission: (m: MissionCreate) => req<Mission>('POST', '/api/missions', m),
  patchMission: (id: number, p: MissionPatch) => req<Mission>('PATCH', `/api/missions/${id}`, p),
  moveMission: (id: number, column: MissionColumn, beforeId: number | null) => req<Mission>('POST', `/api/missions/${id}/move`, { column, beforeId }),
  archiveMission: (id: number, archived: boolean) => req<Mission>('POST', `/api/missions/${id}/archive`, { archived }),
  deleteMission: (id: number) => req<void>('DELETE', `/api/missions/${id}`),
  setSubtasks: (id: number, subtasks: { text: string; done: boolean }[]) => req<Mission>('PUT', `/api/missions/${id}/subtasks`, { subtasks }),
  missionCommits: (id: number) => req<GitCommit[]>('GET', `/api/missions/${id}/commits`),
  missionTodos: (project: string) => req<TodoList>('GET', `/api/missions/todos?project=${enc(project)}`),
  convertTodo: (project: string, file: string, hash: string) => req<Mission>('POST', '/api/missions/todos/convert', { project, file, hash }),
  dismissTodo: (project: string, hash: string) => req<void>('POST', '/api/missions/todos/dismiss', { project, hash }),
};
