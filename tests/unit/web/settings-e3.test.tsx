// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: {
    voiceKey: vi.fn(async () => ({ configured: false })),
    shells: vi.fn(async () => []),
    deployToken: vi.fn(async () => ({ configured: false, user: null, error: null })),
    putSettings: vi.fn(async (p: object) => ({ ...DEFAULT_SETTINGS, ...p })),
    filesInfo: vi.fn(async () => ({ roots: [], index: [{ root: 'C:\\Code', state: 'ready', count: 1234, error: null }], rgError: null })),
    rebuildIndex: vi.fn(async () => {}),
    system: vi.fn(async () => ({ version: '0.1.0', uptime: 1, dataDir: '.', autostart: false })),
  },
}));

import { SettingsApp } from '../../../web/src/apps/Settings.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { useSettings } from '../../../web/src/settings/store.ts';
import { DEFAULT_SETTINGS } from '../../../shared/types.ts';

beforeEach(() => {
  vi.clearAllMocks();
  useSettings.setState({ settings: { ...DEFAULT_SETTINGS }, loaded: true });
});
afterEach(cleanup);

describe('Settings · Arquivos e busca', () => {
  it('edits extra roots and editor options, and rebuilds an index', async () => {
    render(<SettingsApp winId="w" />);
    await act(async () => { await Promise.resolve(); });
    const roots = screen.getByLabelText('Pastas extras');
    fireEvent.change(roots, { target: { value: 'C:\\Docs\n  \nD:\\Notas' } });
    fireEvent.blur(roots);
    expect(api.putSettings).toHaveBeenCalledWith({ fileRoots: ['C:\\Docs', 'D:\\Notas'] });
    fireEvent.click(screen.getByLabelText('Mostrar arquivos ocultos'));
    expect(api.putSettings).toHaveBeenCalledWith({ showHidden: true });
    fireEvent.change(screen.getByLabelText('Tamanho da fonte do editor'), { target: { value: '16' } });
    expect(api.putSettings).toHaveBeenCalledWith({ editorFontSize: 16 });
    expect(await screen.findByText(/1234 arquivos/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reconstruir índice de Code' }));
    expect(api.rebuildIndex).toHaveBeenCalledWith('C:\\Code');
  });
});
