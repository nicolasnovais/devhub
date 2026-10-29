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

export type Telemetry = { cpu: number; ramUsed: number; ramTotal: number; ts: number };

export type WsEvent =
  | { type: 'telemetry'; data: Telemetry }
  | { type: 'notification'; data: Notification };

export type Quality = 'auto' | 'full' | 'eco' | 'off';
export type Settings = {
  quality: Quality;
  sound: boolean;
  volume: number;
  reduceMotion: 'system' | 'on' | 'off';
  fastBoot: boolean;
  probedQuality: 'full' | 'eco' | null;
};

export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto',
  sound: true,
  volume: 0.3,
  reduceMotion: 'system',
  fastBoot: false,
  probedQuality: null,
};

export type Health = { ok: boolean; db: boolean; version: string; uptime: number; dbError?: string; dbPath?: string };
export type SystemInfo = { version: string; uptime: number; dataDir: string; autostart: boolean };
