// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GamificationProfile, HeatmapDay } from '../../../shared/types.ts';

const api = vi.hoisted(() => ({ gamificationProfile: vi.fn(), gamificationSync: vi.fn(), shells: vi.fn(async () => []), deployToken: vi.fn(async () => ({})), voiceKey: vi.fn(async () => ({ configured: false })) }));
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
import { useScene } from '../../../web/src/scene/store.ts';
import { CORE_STAGES } from '../../../web/src/scene/stages.ts';
import { Board } from '../../../web/src/missions/Board.tsx';
import { useMissions } from '../../../web/src/missions/store.ts';

const days = (n: number): HeatmapDay[] =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(2026, 0, 1 + i));
    return { day: d.toISOString().slice(0, 10), commit: i === 3 ? 2 : 0, mission: 0, deploy: 0, total: i === 3 ? 2 : 0 };
  });

const mk = (o: Partial<GamificationProfile> = {}): GamificationProfile => ({
  rankIndex: 0, quests: [], bosses: [], skills: [],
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
    fireEvent.click(await screen.findByRole('tab', { name: 'Conquistas' }));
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

describe('Perfil tabs', () => {
  const tab = (name: string) => screen.findByRole('tab', { name });
  const quest = { id: 'q', period: 'day' as const, title: 'Faça 3 commits', progress: 1, target: 3, xp: 25, endsOn: '2026-11-06', completedAt: null };
  const bossView = { missionId: 7, title: 'Refatorar tudo', projectPath: null, hp: 0, maxHp: 125, vulnerable: true };
  const skill = { id: 'docs', name: 'Docs', points: 12, tier: 1, tierName: 'Primeira Nota', nextAt: 50, tiers: ['Primeira Nota', 'Escriba', 'Cronista', 'Bibliotecário', 'Lenda'] };

  const open = async (o: Partial<GamificationProfile>) => {
    api.gamificationProfile.mockResolvedValue(mk(o));
    render(<ProfileApp winId="w" />);
    await screen.findByRole('tablist');
  };

  it('keeps Sincronizar in the header', async () => {
    await open({});
    expect(screen.getByRole('button', { name: 'Sincronizar' }).closest('header')).not.toBeNull();
  });

  it('moves between tabs with the arrow keys', async () => {
    await open({});
    const first = await tab('Resumo');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect((await tab('Quests')).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(await tab('Quests'));
    fireEvent.keyDown(await tab('Quests'), { key: 'ArrowLeft' });
    fireEvent.keyDown(await tab('Resumo'), { key: 'ArrowLeft' });
    expect((await tab('Conquistas')).getAttribute('aria-selected')).toBe('true');
  });

  it('shows quest progress and XP', async () => {
    await open({ quests: [quest] });
    fireEvent.click(await tab('Quests'));
    expect(screen.getByText('Faça 3 commits')).toBeTruthy();
    expect(screen.getByText('1/3')).toBeTruthy();
    expect(screen.getByText('+25 XP')).toBeTruthy();
  });

  it('shows boss HP and the vulnerable state', async () => {
    await open({ bosses: [bossView] });
    fireEvent.click(await tab('Chefes'));
    expect(screen.getByText('Refatorar tudo')).toBeTruthy();
    expect(screen.getByText('Vulnerável')).toBeTruthy();
    expect(screen.getByText('0/125 HP')).toBeTruthy();
  });

  it('shows skills with the distance to the next tier', async () => {
    await open({ skills: [skill] });
    fireEvent.click(await tab('Skills'));
    expect(screen.getByText('Docs')).toBeTruthy();
    expect(screen.getByText('12 pontos · faltam 38')).toBeTruthy();
  });

  it('labels quest and boss events', async () => {
    await open({ recent: [{ id: 1, kind: 'quest', tag: 'day', label: 'q', projectPath: null, occurredAt: 1, amount: 25 }, { id: 2, kind: 'boss', tag: null, label: 'b', projectPath: null, occurredAt: 1, amount: 100 }] });
    expect(screen.getByText('Quest')).toBeTruthy();
    expect(screen.getByText('Chefe')).toBeTruthy();
  });
});

describe('boss HP on the board', () => {
  const mission = { id: 7, title: 'Chefe', description: '', column: 'todo', position: 0, priority: 'medium', difficulty: 'boss', dueDate: null, projectPath: null, docPath: null, sourceHash: null, createdAt: 1, updatedAt: 1, doneAt: null, archivedAt: null, subtasks: [] };
  it('shows HP only when the profile knows the boss', () => {
    useMissions.setState({ missions: [mission] } as never);
    useProfile.setState({ profile: null });
    const a = render(<Board />);
    expect(screen.queryByText('100/125 HP')).toBeNull();
    a.unmount();
    useProfile.setState({ profile: mk({ bosses: [{ missionId: 7, title: 'Chefe', projectPath: null, hp: 100, maxHp: 125, vulnerable: false }] }) });
    render(<Board />);
    expect(screen.getByText('100/125 HP')).toBeTruthy();
  });
});

describe('core stage', () => {
  beforeEach(() => {
    useProfile.setState({ profile: null });
    useScene.setState({ stage: 0, rankUps: 0, pulses: 0 });
  });
  const load = async (o: Partial<GamificationProfile>) => {
    api.gamificationProfile.mockResolvedValue(mk(o));
    await useProfile.getState().load();
  };

  it('has eight stages that never shrink', () => {
    expect(CORE_STAGES).toHaveLength(8);
    expect(CORE_STAGES[0]).toMatchObject({ rings: 3, lit: 60, light: 5 });
    expect(CORE_STAGES[7]).toMatchObject({ rings: 6, lit: 760, light: 10, crown: true });
    for (let i = 1; i < 8; i++) {
      expect(CORE_STAGES[i].rings).toBeGreaterThanOrEqual(CORE_STAGES[i - 1].rings);
      expect(CORE_STAGES[i].lit).toBeGreaterThan(CORE_STAGES[i - 1].lit);
      expect(CORE_STAGES[i].light).toBeGreaterThan(CORE_STAGES[i - 1].light);
    }
  });

  it('applies the stage on the first load without celebrating', async () => {
    await load({ rankIndex: 4 });
    expect(useScene.getState()).toMatchObject({ stage: 4, rankUps: 0, pulses: 0 });
  });

  it('celebrates a rank rise', async () => {
    await load({ rankIndex: 1 });
    await load({ rankIndex: 2, xp: 900 });
    expect(useScene.getState()).toMatchObject({ stage: 2, rankUps: 1 });
  });

  it('pulses on XP without a rise and stays quiet otherwise', async () => {
    await load({ xp: 100 });
    await load({ xp: 110 });
    expect(useScene.getState().pulses).toBe(1);
    await load({ xp: 110 });
    expect(useScene.getState()).toMatchObject({ pulses: 1, rankUps: 0 });
  });
});
