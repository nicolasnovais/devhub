// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../../shared/types.ts';

const api = vi.hoisted(() => ({ voiceKey: vi.fn(), voiceSetKey: vi.fn(), voiceClearKey: vi.fn(), voiceSpeak: vi.fn(), putSettings: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));

import { VoiceKey } from '../../../web/src/jarvis/VoiceKey.tsx';
import { useSettings } from '../../../web/src/settings/store.ts';

beforeEach(() => {
  vi.clearAllMocks();
  useSettings.setState({ settings: DEFAULT_SETTINGS });
  api.voiceKey.mockResolvedValue({ configured: false });
  api.voiceSetKey.mockResolvedValue({ configured: true });
});
afterEach(cleanup);

describe('VoiceKey', () => {
  it('saves the key, clears the field and offers a test', async () => {
    render(<VoiceKey />);
    expect(screen.queryByRole('button', { name: 'Testar voz' })).toBeNull();
    const input = screen.getByLabelText('Chave da ElevenLabs') as HTMLInputElement;
    expect(input.type).toBe('password');
    fireEvent.change(input, { target: { value: 'sk_12345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar chave' }));
    await screen.findByRole('button', { name: 'Testar voz' });
    expect(api.voiceSetKey).toHaveBeenCalledWith('sk_12345678');
    expect(input.value).toBe('');
  });

  it('shows why the test failed', async () => {
    api.voiceKey.mockResolvedValue({ configured: true });
    api.voiceSpeak.mockRejectedValue(new Error('Chave da ElevenLabs recusada.'));
    render(<VoiceKey />);
    fireEvent.click(await screen.findByRole('button', { name: 'Testar voz' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Chave da ElevenLabs recusada.');
  });

  it('ignores a voice id that is not valid', async () => {
    const update = vi.fn();
    useSettings.setState({ update } as never);
    render(<VoiceKey />);
    const id = screen.getByLabelText('Voice ID');
    fireEvent.blur(id, { target: { value: 'bad/id' } });
    expect(update).not.toHaveBeenCalled();
    fireEvent.blur(id, { target: { value: 'abcDEF12345' } });
    await waitFor(() => expect(update).toHaveBeenCalledWith({ voiceId: 'abcDEF12345' }));
  });
});
