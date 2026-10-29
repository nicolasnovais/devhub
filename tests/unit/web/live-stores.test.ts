// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { createNotification: vi.fn(), putSettings: vi.fn(), listNotifications: vi.fn(), markRead: vi.fn() },
}));

import { DEFAULT_SETTINGS } from '../../../shared/types.ts';
import { api } from '../../../web/src/lib/api.ts';
import { notify, useNotify } from '../../../web/src/notify/store.ts';
import { useSettings } from '../../../web/src/settings/store.ts';

const n = (id: string) => ({ id, kind: 'info' as const, title: id, body: '', createdAt: '2026-10-29T00:00:00Z', read: false });

beforeEach(() => {
  useNotify.setState({ items: [], toasts: [] });
  useSettings.setState({ settings: DEFAULT_SETTINGS, loaded: true });
});

describe('notify store', () => {
  it('adds once even if the same event arrives twice', () => {
    useNotify.getState().add(n('1'));
    useNotify.getState().add(n('1'));
    expect(useNotify.getState().items).toHaveLength(1);
    expect(useNotify.getState().toasts).toHaveLength(1);
  });

  it('keeps at most 4 toasts', () => {
    for (let i = 0; i < 6; i++) useNotify.getState().add(n(String(i)));
    expect(useNotify.getState().toasts.map((t) => t.id)).toEqual(['2', '3', '4', '5']);
  });

  it('notify() falls back to a local notification when the server fails', async () => {
    vi.mocked(api.createNotification).mockRejectedValue(new Error('down'));
    await notify('error', 'Falhou');
    expect(useNotify.getState().items[0]).toMatchObject({ kind: 'error', title: 'Falhou' });
  });
});

describe('settings store', () => {
  it('applies updates optimistically and rolls back on failure', async () => {
    vi.mocked(api.createNotification).mockResolvedValue(n('x'));
    vi.mocked(api.putSettings).mockRejectedValueOnce(new Error('down'));
    const pending = useSettings.getState().update({ sound: false });
    expect(useSettings.getState().settings.sound).toBe(false);
    await pending;
    expect(useSettings.getState().settings.sound).toBe(true);
  });

  it('keeps the server result on success', async () => {
    vi.mocked(api.putSettings).mockResolvedValue({ ...DEFAULT_SETTINGS, volume: 0.8 });
    await useSettings.getState().update({ volume: 0.8 });
    expect(useSettings.getState().settings.volume).toBe(0.8);
  });
});
