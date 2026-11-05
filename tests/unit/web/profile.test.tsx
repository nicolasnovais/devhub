// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GamificationProfile, HeatmapDay } from '../../../shared/types.ts';

const api = vi.hoisted(() => ({ gamificationProfile: vi.fn(), gamificationSync: vi.fn(), shells: vi.fn(async () => []), deployToken: vi.fn(async () => ({})) }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/notify/store.ts', async (orig) => ({ ...(await orig<object>()), notify }));
const openApp = vi.hoisted(() => vi.fn());
vi.mock('../../../web/src/shell/transitions.ts', async (orig) => ({ ...(await orig<object>()), openApp }));

import { ProfileApp } from '../../../web/src/apps/Profile.tsx';
import { SettingsApp } from '../../../web/src/apps/Settings.tsx';
import { handleEvent } from '../../../web/src/lib/live.ts';
import { LevelChip } from '../../../web/src/profile/LevelChip.tsx';
import { useProfile } from '../../../web/src/profile/store.ts';
import { useSettings } from '../../../web/src/settings/store.ts';

const days = (n: number): HeatmapDay[] =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(2026, 0, 1 + i));
    return { day: d.toISOString().slice(0, 10), commit: i === 3 ? 2 : 0, mission: 0, deploy: 0, total: i === 3 ? 2 : 0 };
  });

const mk = (o: Partial<GamificationProfile> = {}): GamificationProfile => ({
  xp: 130, level: 3, rank: 'Aprendiz', levelStartXp: 100, nextLevelXp: 200, streak: 4, bestStreak: 9,
  heatmap: days(365),
  recent: [
    { id: 1, kind: 'commit', tag: null, label: 'feat: login', projectPath: 'C:\\code\\alpha', occurredAt: 1_700_000_000_000, amount: 10 },
    { id: 2, kind: 'deploy', tag: null, label: 'deploy prod', projectPath: null, occurredAt: 1_700_000_100_000, amount: 0 },
  ],
  achievements: [
    { id: 'a', name: 'Cem Commits', description: 'Faça 100 commits', progress: 37, target: 100, unlockedAt: null },
    { id: 'b', name: 'Primeiro Commit', description: 'Um commit', progress: 1, target: 1, unlockedAt: Date.UTC(2026, 1, 3, 12) },
  ],
  startedAt: 1, lastScanAt: 2, emailsConfigured: 0, scanErrors: [], ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  useProfile.setState({ profile: null, error: null, syncing: false });
  api.gamificationProfile.mockResolvedValue(mk());
});
afterEach(cleanup);

describe('Perfil', () => {
  it('shows rank, level and the XP bar', async () => {
    render(<ProfileApp winId="w" />);
    expect(await screen.findByRole('heading', { name: 'Aprendiz' })).toBeTruthy();
    expect(screen.getByText(/Nível 3/)).toBeTruthy();
    expect(screen.getByText(/130 XP/)).toBeTruthy();
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuemin')).toBe('100');
    expect(bar.getAttribute('aria-valuemax')).toBe('200');
    expect(bar.getAttribute('aria-valuenow')).toBe('130');
  });

  it('shows streak and record', async () => {
    render(<ProfileApp winId="w" />);
    expect(await screen.findByText(/Sequência: 4/)).toBeTruthy();
    expect(screen.getByText(/Recorde: 9/)).toBeTruthy();
  });

  it('renders recent events and the daily cap', async () => {
    render(<ProfileApp winId="w" />);
    expect(await screen.findByText('feat: login')).toBeTruthy();
    expect(screen.getByText('+10 XP')).toBeTruthy();
    expect(screen.getByText('teto diário')).toBeTruthy();
    expect(screen.getByText('alpha')).toBeTruthy();
  });

  it('shows achievement progress and unlock date', async () => {
    render(<ProfileApp winId="w" />);
    expect(await screen.findByText('37/100')).toBeTruthy();
    expect(screen.getByText(/Desbloqueada em/)).toBeTruthy();
  });

  it('shows an empty message with no events', async () => {
    api.gamificationProfile.mockResolvedValue(mk({ recent: [] }));
    render(<ProfileApp winId="w" />);
    expect(await screen.findByText('Nenhum evento ainda. Faça um commit ou conclua uma missão.')).toBeTruthy();
  });

  it('shows the error and no profile on load failure', async () => {
    api.gamificationProfile.mockRejectedValue(new Error('falhou'));
    render(<ProfileApp winId="w" />);
    expect((await screen.findByRole('alert')).textContent).toContain('falhou');
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('syncs and lists scan errors', async () => {
    api.gamificationSync.mockResolvedValue(mk({ scanErrors: [{ project: 'beta', message: 'sem git' }] }));
    render(<ProfileApp winId="w" />);
    await screen.findByRole('progressbar');
    fireEvent.click(screen.getByRole('button', { name: 'Sincronizar' }));
    expect(await screen.findByText('beta: sem git')).toBeTruthy();
    expect(api.gamificationSync).toHaveBeenCalledTimes(1);
  });
});

describe('Heatmap', () => {
  it('has 365 cells, one tab stop, arrow keys and a live summary', async () => {
    render(<ProfileApp winId="w" />);
    await screen.findByRole('progressbar');
    const cells = screen.getAllByRole('img');
    expect(cells).toHaveLength(365);
    expect(cells.filter((c) => c.getAttribute('tabindex') === '0')).toHaveLength(1);
    expect(cells[364].getAttribute('tabindex')).toBe('0');
    expect(cells[3].getAttribute('aria-label')).toBe('04/01/2026: 2 eventos, 2 commits, 0 missões, 0 deploys');
    cells[364].focus();
    fireEvent.keyDown(cells[364], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(cells[363]);
    fireEvent.keyDown(cells[363], { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(cells[356]);
    fireEvent.mouseEnter(cells[3]);
    expect(document.querySelector('.heatmap-summary')?.textContent).toBe('04/01/2026: 2 eventos, 2 commits, 0 missões, 0 deploys');
  });
});

describe('LevelChip', () => {
  it('shows level and rank and opens Perfil', async () => {
    render(<LevelChip />);
    const b = await screen.findByRole('button', { name: 'Perfil: nível 3, Aprendiz' });
    fireEvent.click(b);
    expect(openApp).toHaveBeenCalledWith('perfil');
  });
  it('renders nothing when the profile failed to load', async () => {
    api.gamificationProfile.mockRejectedValue(new Error('x'));
    const { container } = render(<LevelChip />);
    await waitFor(() => expect(useProfile.getState().error).toBe('x'));
    expect(container.textContent).toBe('');
  });
});

describe('live', () => {
  it('reloads the profile on gamification:updated', async () => {
    handleEvent({ type: 'gamification:updated', data: {} });
    await waitFor(() => expect(useProfile.getState().profile?.xp).toBe(130));
    expect(api.gamificationProfile).toHaveBeenCalledTimes(1);
  });
});

describe('Settings emails', () => {
  const update = vi.fn();
  beforeEach(() => {
    update.mockReset();
    useSettings.setState({ settings: { ...useSettings.getState().settings, gamificationEmails: ['a@x.com'] }, update } as never);
  });
  it('saves one email per line, trimmed', () => {
    render(<SettingsApp />);
    const box = screen.getByLabelText('Emails de autor');
    fireEvent.change(box, { target: { value: 'a@x.com\n  b@x.com \n\n' } });
    fireEvent.blur(box);
    expect(update).toHaveBeenCalledWith({ gamificationEmails: ['a@x.com', 'b@x.com'] });
  });
  it('rejects more than 10', () => {
    render(<SettingsApp />);
    const box = screen.getByLabelText('Emails de autor');
    fireEvent.change(box, { target: { value: Array.from({ length: 11 }, (_, i) => `u${i}@x.com`).join('\n') } });
    fireEvent.blur(box);
    expect(update).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('error', 'Muitos emails', 'Use no máximo 10 emails.');
  });
});
