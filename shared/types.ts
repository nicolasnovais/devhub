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
  | { type: 'keepawake'; data: KeepAwakeState };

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
};

export type Health = { ok: boolean; db: boolean; version: string; uptime: number; dbError?: string; dbPath?: string };
export type SystemInfo = { version: string; uptime: number; dataDir: string; autostart: boolean };
