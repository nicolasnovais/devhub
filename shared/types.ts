export type Workspace = { id: string; name: string; position: number };

export type WinState = 'normal' | 'minimized' | 'maximized' | 'snapped';
export type SnapZone = 'left' | 'right' | 'tl' | 'tr' | 'bl' | 'br';

export type WindowRow = {
  id: string;
  appId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  state: WinState;
  snap: SnapZone | null;
  props: Record<string, unknown>;
};

export type NotificationKind = 'info' | 'warn' | 'error';
export type Notification = {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
};

export type Disk = { mount: string; used: number; total: number };

export type Telemetry = {
  cpu: number;
  ramUsed: number;
  ramTotal: number;
  ts: number;
  /** Busy percentage per logical core. */
  cores: number[];
  /** Bytes per second; null while the PowerShell host is unavailable. */
  netRx: number | null;
  netTx: number | null;
  disks: Disk[] | null;
  /** Celsius; null when Windows does not expose it. */
  tempC: number | null;
  /** Machine uptime in seconds. */
  uptime: number;
};

export const emptyTelemetry = (p: Partial<Telemetry> = {}): Telemetry => ({
  cpu: 0, ramUsed: 0, ramTotal: 1, ts: 0, cores: [], netRx: null, netTx: null, disks: null, tempC: null, uptime: 0, ...p,
});

export type Sample = { ts: number; cpu: number; ramUsed: number; ramTotal: number; netRx: number; netTx: number };
export type HistoryRange = '5m' | '1h' | '24h';

export type ShellId = 'powershell' | 'pwsh' | 'gitbash';
export type ShellOption = { id: ShellId; label: string };
export type KeepAwakeMode = 'auto' | 'on' | 'off';

export type Stack = 'nextjs' | 'react' | 'vite' | 'node-api' | 'node' | 'python' | 'dotnet' | 'git' | 'folder';

export type GitInfo = {
  /** Null when HEAD is detached. */
  branch: string | null;
  upstream: boolean;
  ahead: number;
  behind: number;
  changed: number;
  untracked: number;
  /** Epoch ms of the last commit; null in a repository without commits. */
  lastCommit: number | null;
};

export type Project = {
  path: string;
  name: string;
  stack: Stack;
  tags: string[];
  hasGit: boolean;
  isProject: boolean;
  scripts: Record<string, string>;
  readme: string;
  hidden: boolean;
  pinned: boolean;
  extra: boolean;
  missing: boolean;
  workspaceId: string | null;
  git: GitInfo | null;
  gitError: string | null;
};

export type RootStatus = { path: string; ok: boolean };
export type ProjectsState = { roots: RootStatus[]; projects: Project[] };

export type FileRootKind = 'project' | 'root' | 'extra';
/** A folder the explorer and search may reach. `indexed` is false when another root already covers it. */
export type FileRoot = { path: string; name: string; kind: FileRootKind; missing: boolean; indexed: boolean };
export type GitMark = 'M' | 'U' | 'A' | 'D';
export type FileEntry = {
  name: string;
  path: string;
  dir: boolean;
  size: number;
  mtime: number;
  hidden: boolean;
  /** Ignored by git (or node_modules / .git). Shown dimmed. */
  ignored: boolean;
  git: GitMark | null;
  /** Folder with a changed file somewhere inside. */
  dirty: boolean;
};
export type Eol = 'lf' | 'crlf';
export type FileStat = { mtime: number; size: number };
/** `content` always uses \n. The server converts back to `eol` on save. */
export type FileText = { path: string; content: string; mtime: number; size: number; bom: boolean; eol: Eol; readOnly: boolean; reason: string | null };
export type BatchResult = { done: { from: string; to: string | null }[]; failed: { path: string; error: string }[] };
export type NameHit = { path: string; root: string; rel: string; name: string; score: number };
export type NamesResult = { hits: NameHit[]; partial: boolean };
export type SearchQuery = { query: string; regex: boolean; caseSensitive: boolean; wholeWord: boolean; scope?: string; include?: string[]; exclude?: string[] };
/** `line` and `col` are 1-based. `ranges` are [start, end) offsets in `text`, in UTF-16 units. */
export type SearchMatch = { type: 'match'; path: string; line: number; col: number; text: string; ranges: [number, number][] };
export type SearchLine =
  | SearchMatch
  | { type: 'done'; matches: number; files: number; ms: number; truncated: boolean }
  | { type: 'error'; message: string };
export type IndexState = { root: string; state: 'building' | 'ready' | 'error'; count: number; error: string | null };
export type FilesInfo = { roots: FileRoot[]; index: IndexState[]; rgError: string | null };
export type FileDraft = { path: string; content: string; baseMtime: number; baseSize: number; updatedAt: number };
export type DraftMeta = Omit<FileDraft, 'content'>;
export type RecentFile = { path: string; openedAt: number };
export type FilesChanged = { root: string; paths: string[]; full?: true };
/** Messages the browser sends on the events socket. */
export type WsClientMessage = { type: 'files:watching'; dirs: string[]; files: string[] };

export type PtyState = 'running' | 'exited';
export type PtySessionInfo = {
  id: string;
  projectPath: string | null;
  cwd: string;
  shell: ShellId;
  title: string;
  script: string | null;
  state: PtyState;
  exitCode: number | null;
  hasChildren: boolean;
  clients: number;
  createdAt: number;
};
export type PtyClientMsg = { t: 'in'; d: string } | { t: 'resize'; cols: number; rows: number };
export type PtyServerMsg = { t: 'exit'; code: number } | { t: 'replay-end' };

export type ProcInfo = { pid: number; name: string; cpu: number; ram: number; ports: number[] };
export type SessionProcs = { projectPath: string | null; cpu: number; ram: number; procs: ProcInfo[] };
export type ProcsSnapshot = { available: boolean; sessions: Record<string, SessionProcs> };

export type KeepAwakeState = {
  mode: KeepAwakeMode;
  active: boolean;
  reason: 'manual' | 'procs' | 'grace' | null;
  procs: number;
  error: string | null;
};

export type WsEvent =
  | { type: 'telemetry'; data: Telemetry }
  | { type: 'notification'; data: Notification }
  | { type: 'projects'; data: ProjectsState }
  | { type: 'pty:list'; data: PtySessionInfo[] }
  | { type: 'procs'; data: ProcsSnapshot }
  | { type: 'keepawake'; data: KeepAwakeState }
  | { type: 'files:changed'; data: FilesChanged }
  | { type: 'files:index'; data: IndexState }
  | { type: 'file:saved'; data: { path: string; projectPath: string | null } }
  | { type: 'file:created'; data: { path: string; kind: 'file' | 'dir'; projectPath: string | null } }
  | { type: 'git:progress'; data: { path: string; op: 'push' | 'pull' | 'fetch'; line: string } }
  | { type: 'deploy:updated'; data: { path: string } }
  | { type: 'missions:updated'; data: Record<string, never> }
  | { type: 'gamification:updated'; data: Record<string, never> }
  | { type: 'claude:event'; data: ClaudeEvent };

export type Quality = 'auto' | 'full' | 'eco' | 'off';
export type Settings = {
  quality: Quality;
  sound: boolean;
  volume: number;
  reduceMotion: 'system' | 'on' | 'off';
  fastBoot: boolean;
  probedQuality: 'full' | 'eco' | null;
  projectRoots: string[];
  defaultShell: ShellId | null;
  keepAwake: KeepAwakeMode;
  fileRoots: string[];
  showHidden: boolean;
  editorFontSize: number;
  editorWrap: boolean;
  editorTabSize: 2 | 4 | 8;
  gamificationEmails: string[];
  voiceEnabled: boolean;
  voiceSpeak: boolean;
  voiceId: string;
};

export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto',
  sound: true,
  volume: 0.3,
  reduceMotion: 'system',
  fastBoot: false,
  probedQuality: null,
  projectRoots: [],
  defaultShell: null,
  keepAwake: 'auto',
  fileRoots: [],
  showHidden: false,
  editorFontSize: 14,
  editorWrap: false,
  editorTabSize: 2,
  gamificationEmails: [],
  voiceEnabled: false,
  voiceSpeak: true,
  voiceId: 'onwK4e9ZLuTAKqWW03F9',
};

export type Health = { ok: boolean; db: boolean; version: string; uptime: number; dbError?: string; dbPath?: string };
export type SystemInfo = { version: string; uptime: number; dataDir: string; autostart: boolean };

export type GitFileStatus = 'M' | 'A' | 'D' | 'R' | 'C' | 'T' | 'U' | '?';
export type GitFile = { path: string; oldPath: string | null; status: GitFileStatus };
export type GitOperation = 'merge' | 'rebase' | 'cherry-pick' | 'revert';
export type GitStatus = {
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  hasOrigin: boolean;
  hasCommits: boolean;
  operation: GitOperation | null;
  staged: GitFile[];
  unstaged: GitFile[];
  untracked: GitFile[];
  conflicted: GitFile[];
};
export type GitHunk = { index: number; header: string };
export type GitDiff = {
  file: string;
  staged: boolean;
  binary: boolean;
  tooLarge: boolean;
  /** True when hunks cannot be staged one by one (binary, rename, new file, too large). */
  wholeOnly: boolean;
  oldText: string;
  newText: string;
  hunks: GitHunk[];
  diffHash: string;
};
export type GitCommit = { hash: string; short: string; subject: string; author: string; date: number };
export type GitCommitDetail = { commit: GitCommit; patch: string; truncated: boolean };
export type GitBranch = { name: string; remote: boolean; current: boolean; upstream: string | null; date: number };
export type PushLevel = 'normal' | 'preview' | 'production';
export type PushGuard = { level: PushLevel; projectName: string; productionBranch: string };
/** `commits` stops at 200; `total` counts them all. `head` is the full sha the preview was made for. */
export type PushPreview = { remote: string; branch: string; target: string; head: string; setUpstream: boolean; commits: GitCommit[]; total: number; guard: PushGuard };
export type GitOutput = { output: string };

export type DeployLink = {
  projectPath: string;
  vercelProjectId: string | null;
  vercelProjectName: string | null;
  vercelTeamId: string | null;
  productionBranch: string | null;
  supabaseRef: string | null;
};
export type VercelProject = { id: string; name: string; teamId: string | null; repo: string | null; productionBranch: string | null };
export type DeployState = 'QUEUED' | 'INITIALIZING' | 'BUILDING' | 'READY' | 'ERROR' | 'CANCELED';
export type Deployment = {
  id: string;
  url: string;
  state: DeployState;
  production: boolean;
  branch: string | null;
  sha: string | null;
  message: string | null;
  createdAt: number;
  readyAt: number | null;
};
export type DeploymentsInfo = { deployments: Deployment[]; fetchedAt: number | null; error: string | null };
/** `invalid` is true only when Vercel refused the token (401 or 403). */
export type TokenInfo = { configured: boolean; user: string | null; error: string | null; invalid: boolean };
export type MigrationState = 'applied' | 'pending' | 'changed';
export type MigrationRow = { file: string; path: string; state: MigrationState; outOfOrder: boolean; appliedAt: string | null };
export type MigrationsInfo = { present: boolean; supabaseRef: string | null; rows: MigrationRow[] };

export type MissionColumn = 'backlog' | 'todo' | 'doing' | 'done';
export type MissionPriority = 'low' | 'medium' | 'high' | 'critical';
export type MissionDifficulty = 'easy' | 'medium' | 'hard' | 'boss';
export type MissionSubtask = { id: number; text: string; done: boolean };
export type Mission = {
  id: number;
  title: string;
  description: string;
  column: MissionColumn;
  position: number;
  priority: MissionPriority;
  difficulty: MissionDifficulty;
  dueDate: string | null;
  projectPath: string | null;
  docPath: string | null;
  sourceHash: string | null;
  createdAt: number;
  updatedAt: number;
  doneAt: number | null;
  archivedAt: number | null;
  subtasks: MissionSubtask[];
};
export type MissionFields = { title: string; description: string; priority: MissionPriority; difficulty: MissionDifficulty; dueDate: string | null; projectPath: string | null; docPath: string | null };
export type MissionCreate = Partial<MissionFields> & { title: string; column?: MissionColumn; sourceHash?: string };
export type MissionPatch = Partial<MissionFields>;
export type TodoItem = { hash: string; file: string; line: number; col: number; text: string };
export type TodoList = { todos: TodoItem[]; truncated: boolean };

export type XpEvent = { id: number; kind: 'commit' | 'mission' | 'deploy' | 'quest' | 'boss'; tag: string | null; label: string; projectPath: string | null; occurredAt: number; amount: number };
export type HeatmapDay = { day: string; commit: number; mission: number; deploy: number; total: number };
export type AchievementView = { id: string; name: string; description: string; progress: number; target: number; unlockedAt: number | null };
export type QuestView = { id: string; period: 'day' | 'week'; title: string; progress: number; target: number; xp: number; endsOn: string; completedAt: number | null };
export type BossView = { missionId: number; title: string; projectPath: string | null; hp: number; maxHp: number; vulnerable: boolean };
export type SkillView = { id: string; name: string; points: number; tier: number; tierName: string | null; nextAt: number | null; tiers: string[] };
export type GamificationProfile = {
  xp: number; level: number; rank: string; rankIndex: number; quests: QuestView[]; bosses: BossView[]; skills: SkillView[]; levelStartXp: number; nextLevelXp: number;
  streak: number; bestStreak: number; heatmap: HeatmapDay[]; recent: XpEvent[]; achievements: AchievementView[];
  startedAt: number | null; lastScanAt: number | null; emailsConfigured: number;
  scanErrors: { project: string; message: string }[];
};

export type ClaudeState = 'idle' | 'running' | 'waiting';
export type ClaudeChat = { id: string; title: string; projectPath: string; createdAt: number; updatedAt: number; state: ClaudeState };
export type ClaudeMessage = { id: number; kind: 'user' | 'assistant' | 'tool' | 'error'; body: string; at: number };
/** The JSON held in the body of a `tool` message. */
export type ClaudeTool = { tool: string; summary: string; result: 'auto' | 'approved' | 'denied' };
export type ClaudeApproval = { requestId: string; tool: string; summary: string; detail: string; allowChat: boolean };
export type ClaudeDecision = 'once' | 'chat' | 'deny';
export type ClaudeChatDetail = { chat: ClaudeChat; messages: ClaudeMessage[]; approval: ClaudeApproval | null; partial: string };
export type ClaudeEvent =
  | { chatId: string; type: 'delta'; text: string }
  | { chatId: string; type: 'message'; message: ClaudeMessage }
  | { chatId: string; type: 'approval'; approval: ClaudeApproval | null }
  | { chatId: string; type: 'state'; state: ClaudeState };
