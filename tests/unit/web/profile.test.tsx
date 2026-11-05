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
import { ApiError } from '../../../web/src/lib/api.ts';
import { describeDay } from '../../../web/src/profile/Heatmap.tsx';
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

  it('shows a pt-BR error, no profile, and a Sincronizar button to retry', async () => {
    api.gamificationProfile.mockRejectedValue(new Error('SQLITE_ERROR: no such table'));
    render(<ProfileApp winId="w" />);
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível ler o Perfil.');
    expect(screen.queryByRole('progressbar')).toBeNull();
    api.gamificationSync.mockResolvedValue(mk());
    fireEvent.click(screen.getByRole('button', { name: 'Sincronizar' }));
    expect(await screen.findByRole('progressbar')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('maps a dropped connection, an expired session and a server error to fixed text', async () => {
    const cases: [Error, string][] = [
      [new TypeError('Failed to fetch'), 'Sem conexão com o DEVHUB.'],
      [new ApiError(401, 'unauthorized'), 'Sessão expirada. Recarregue a página.'],
      [new ApiError(500, 'SQLITE_CONSTRAINT: UNIQUE failed'), 'Não foi possível ler o Perfil.'],
    ];
    for (const [err, text] of cases) {
      api.gamificationProfile.mockRejectedValueOnce(err);
      await useProfile.getState().load();
      expect(useProfile.getState().error).toBe(text);
    }
  });

  it('keeps the last good profile when a later load fails', async () => {
    render(<ProfileApp winId="w" />);
    await screen.findByRole('progressbar');
    api.gamificationProfile.mockRejectedValue(new TypeError('Failed to fetch'));
    await useProfile.getState().load();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sincronizar' })).toBeTruthy();
  });

  it('shows a sync failure even when a load started after it', async () => {
    let fail!: (e: Error) => void;
    api.gamificationSync.mockReturnValue(new Promise((_, rej) => { fail = rej; }));
    const sync = useProfile.getState().sync();
    await useProfile.getState().load();
    fail(new TypeError('Failed to fetch'));
    await sync;
    expect(useProfile.getState().error).toBe('Sem conexão com o DEVHUB.');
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
  it('writes singular and plural counts', () => {
    const d = { day: '2026-01-04', commit: 1, mission: 1, deploy: 1, total: 3 };
    expect(describeDay({ ...d, mission: 0, deploy: 0, total: 1 })).toBe('04/01/2026: 1 evento, 1 commit, 0 missões, 0 deploys');
    expect(describeDay(d)).toBe('04/01/2026: 3 eventos, 1 commit, 1 missão, 1 deploy');
  });

  it('starts the first column at the right weekday', async () => {
    render(<ProfileApp winId="w" />);
    await screen.findByRole('progressbar');
    // 2026-01-01 is a Thursday: four blank cells before it.
    expect(document.querySelectorAll('.heatmap-grid > span[aria-hidden="true"]')).toHaveLength(4);
  });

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
  it('renders nothing when there is no database (503)', async () => {
    api.gamificationProfile.mockRejectedValue(new ApiError(503, 'db_unavailable'));
    const { container } = render(<LevelChip />);
    await waitFor(() => expect(useProfile.getState().error).not.toBeNull());
    expect(useProfile.getState().profile).toBeNull();
    expect(container.textContent).toBe('');
  });
  it('stays visible when a later load fails', async () => {
    const { container } = render(<LevelChip />);
    await screen.findByRole('button', { name: 'Perfil: nível 3, Aprendiz' });
    api.gamificationProfile.mockRejectedValue(new TypeError('Failed to fetch'));
    await useProfile.getState().load();
    expect(container.textContent).toContain('NV');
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
    const box = screen.getByLabelText(/Outros emails de autor/);
    fireEvent.change(box, { target: { value: 'a@x.com\n  b@x.com \n\n' } });
    fireEvent.blur(box);
    expect(update).toHaveBeenCalledWith({ gamificationEmails: ['a@x.com', 'b@x.com'] });
  });
  it('keeps the text and explains a line that is too short', () => {
    render(<SettingsApp />);
    const box = screen.getByLabelText(/Outros emails de autor/) as HTMLTextAreaElement;
    expect(box.hasAttribute('aria-label')).toBe(false);
    fireEvent.change(box, { target: { value: 'a@x.com\nb' } });
    fireEvent.blur(box);
    expect(update).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('error', 'Email inválido', 'Cada email precisa ter de 3 a 254 caracteres.');
    expect(box.value).toBe('a@x.com\nb');
  });
  it('rejects more than 10', () => {
    render(<SettingsApp />);
    const box = screen.getByLabelText(/Outros emails de autor/);
    fireEvent.change(box, { target: { value: Array.from({ length: 11 }, (_, i) => `u${i}@x.com`).join('\n') } });
    fireEvent.blur(box);
    expect(update).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('error', 'Muitos emails', 'Use no máximo 10 emails.');
  });
});
