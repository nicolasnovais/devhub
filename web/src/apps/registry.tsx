import type { ComponentType } from 'react';
import { AboutApp } from './About.tsx';
import { FilesApp } from './Files.tsx';
import { GitApp } from './Git.tsx';
import type { IconName } from './icons.tsx';
import { MissionsApp } from './Missions.tsx';
import { NotificationsApp } from './Notifications.tsx';
import { ClaudeApp } from './Claude.tsx';
import { makePlaceholder } from './Placeholder.tsx';
import { ProfileApp } from './Profile.tsx';
import { ProjectPanelApp } from './ProjectPanel.tsx';
import { ProjectsApp } from './Projects.tsx';
import { SearchApp } from './Search.tsx';
import { SettingsApp } from './Settings.tsx';
import { TelemetryApp } from './Telemetry.tsx';
import { TerminalApp } from './Terminal.tsx';

export type Stage = 'E1' | 'E2' | 'E3' | 'E4' | 'E5' | 'E6';
export type AppDef = {
  id: string;
  title: string;
  icon: IconName;
  stage: Stage;
  singleton: boolean;
  size: { w: number; h: number };
  component: ComponentType<{ winId: string }>;
  teaser?: string[];
  /** Placeholder for a later delivery. */
  future?: boolean;
  /** False hides the app from the dock and the "Abrir …" palette actions. */
  dock?: boolean;
};

const future = (id: string, title: string, icon: IconName, stage: Stage, teaser: string[]): AppDef => ({
  id, title, icon, stage, singleton: true, future: true, size: { w: 0.4, h: 0.5 }, component: makePlaceholder(title, stage, teaser),
});

export const APPS: AppDef[] = [
  { id: 'settings', title: 'Configurações', icon: 'settings', stage: 'E1', singleton: true, size: { w: 0.42, h: 0.72 }, component: SettingsApp },
  { id: 'notifications', title: 'Notificações', icon: 'bell', stage: 'E1', singleton: true, size: { w: 0.34, h: 0.7 }, component: NotificationsApp },
  { id: 'about', title: 'Sobre', icon: 'info', stage: 'E1', singleton: true, size: { w: 0.36, h: 0.5 }, component: AboutApp },
  { id: 'projetos', title: 'Projetos', icon: 'grid', stage: 'E2', singleton: true, size: { w: 0.5, h: 0.7 }, component: ProjectsApp },
  { id: 'projectPanel', title: 'Projeto', icon: 'info', stage: 'E2', singleton: false, dock: false, size: { w: 0.32, h: 0.9 }, component: ProjectPanelApp },
  { id: 'terminal', title: 'Terminal', icon: 'terminal', stage: 'E2', singleton: true, size: { w: 0.55, h: 0.62 }, component: TerminalApp },
  { id: 'telemetria', title: 'Telemetria', icon: 'pulse', stage: 'E2', singleton: true, size: { w: 0.5, h: 0.78 }, component: TelemetryApp },
  { id: 'arquivos', title: 'Arquivos', icon: 'folder', stage: 'E3', singleton: true, size: { w: 0.62, h: 0.78 }, component: FilesApp },
  { id: 'busca', title: 'Busca', icon: 'search', stage: 'E3', singleton: true, size: { w: 0.5, h: 0.72 }, component: SearchApp },
  { id: 'git', title: 'Git & Deploy', icon: 'branch', stage: 'E4', singleton: true, size: { w: 0.72, h: 0.82 }, component: GitApp },
  { id: 'missoes', title: 'Missões', icon: 'list', stage: 'E4', singleton: true, size: { w: 0.78, h: 0.82 }, component: MissionsApp },
  { id: 'perfil', title: 'Perfil', icon: 'user', stage: 'E5', singleton: true, size: { w: 0.62, h: 0.84 }, component: ProfileApp },
  { id: 'claude', title: 'Claude', icon: 'spark', stage: 'E6', singleton: true, size: { w: 0.7, h: 0.82 }, component: ClaudeApp },
];

export const appById = (id: string): AppDef | undefined => APPS.find((a) => a.id === id);
