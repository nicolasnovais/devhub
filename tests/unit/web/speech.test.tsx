// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ voiceSpeak: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));

import { silence, speak } from '../../../web/src/jarvis/speech.ts';

class FakeAudio {
  static last: FakeAudio | null = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  played = 0;
  paused = 0;
  src: string;
  constructor(src: string) {
    this.src = src;
    FakeAudio.last = this;
  }
  play() { this.played++; return Promise.resolve(); }
  pause() { this.paused++; }
}
class FakeUtterance {
  lang = '';
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  text: string;
  constructor(text: string) { this.text = text; }
}
const browser = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [] };
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => {
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('speechSynthesis', browser);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  silence();
  vi.clearAllMocks();
  FakeAudio.last = null;
});

describe('speak', () => {
  it('plays the neural voice and ends when the audio ends', async () => {
    api.voiceSpeak.mockResolvedValue(new Blob(['a']));
    const end = vi.fn();
    speak('Às suas ordens.', end);
    await flush();
    expect(api.voiceSpeak.mock.calls[0][0]).toBe('Às suas ordens.');
    expect(FakeAudio.last!.played).toBe(1);
    expect(browser.speak).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
    FakeAudio.last!.onended!();
    expect(end).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it('falls back to the browser voice when the server cannot speak', async () => {
    api.voiceSpeak.mockRejectedValue(new Error('no key'));
    speak('oi', vi.fn());
    await flush();
    expect(browser.speak).toHaveBeenCalledTimes(1);
    expect(FakeAudio.last).toBeNull();
  });

  it('stops the audio and ends once', async () => {
    api.voiceSpeak.mockResolvedValue(new Blob(['a']));
    const end = vi.fn();
    speak('oi', end);
    await flush();
    silence();
    expect(FakeAudio.last!.paused).toBe(1);
    expect(end).toHaveBeenCalledTimes(1);
    FakeAudio.last!.onended?.();
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('plays nothing when silenced while the audio is on its way', async () => {
    let answer!: (b: Blob) => void;
    api.voiceSpeak.mockReturnValue(new Promise<Blob>((r) => { answer = r; }));
    const end = vi.fn();
    speak('oi', end);
    silence();
    expect((api.voiceSpeak.mock.calls[0][1] as AbortSignal).aborted).toBe(true);
    answer(new Blob(['a']));
    await flush();
    expect(FakeAudio.last).toBeNull();
    expect(browser.speak).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledTimes(1);
  });
});
