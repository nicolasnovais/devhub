// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { voiceKey: vi.fn(async () => ({ configured: false })), shells: vi.fn(async () => [{ id: 'powershell', label: 'Windows PowerShell' }, { id: 'gitbash', label: 'Git Bash' }]), putSettings: vi.fn(async (p: object) => ({ ...DEFAULT_SETTINGS, ...p })), createNotification: vi.fn(), deployToken: vi.fn(async () => ({ configured: false, user: null, error: null })) },
}));

import { DEFAULT_SETTINGS } from '../../../shared/types.ts';
import { SettingsApp } from '../../../web/src/apps/Settings.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { useSettings } from '../../../web/src/settings/store.ts';

beforeEach(() => { vi.clearAllMocks(); useSettings.setState({ settings: DEFAULT_SETTINGS, loaded: true }); });
afterEach(cleanup);

describe('Settings · Projetos e terminal', () => {
  it('saves roots, the default shell and the keep-awake mode', async () => {
    render(<SettingsApp />);
    await act(async () => {});
    const roots = screen.getByLabelText('Pastas de projetos');
    fireEvent.change(roots, { target: { value: ' C:\\Code \n\nD:\\Work ' } });
    fireEvent.blur(roots);
    expect(api.putSettings).toHaveBeenCalledWith({ projectRoots: ['C:\\Code', 'D:\\Work'] });
    fireEvent.change(screen.getByLabelText('Shell padrão'), { target: { value: 'gitbash' } });
    expect(api.putSettings).toHaveBeenCalledWith({ defaultShell: 'gitbash' });
    fireEvent.change(screen.getByLabelText('Manter o PC ligado'), { target: { value: 'off' } });
    expect(api.putSettings).toHaveBeenCalledWith({ keepAwake: 'off' });
  });
});
