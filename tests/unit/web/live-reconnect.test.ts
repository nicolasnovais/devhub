// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ws = vi.hoisted(() => ({ onStatus: null as null | ((s: 'connecting' | 'open' | 'closed') => void) }));
vi.mock('../../../web/src/lib/ws.ts', () => ({
  connectWs: (_e: unknown, onStatus: (s: 'connecting' | 'open' | 'closed') => void) => {
    ws.onStatus = onStatus;
    return { close: vi.fn(), send: vi.fn() };
  },
}));
const api = vi.hoisted(() => ({ gamificationProfile: vi.fn() }));
vi.mock('../../../web/src/lib/api.ts', async (orig) => ({ ...(await orig<object>()), api }));

import { startLive } from '../../../web/src/lib/live.ts';
import { useProfile } from '../../../web/src/profile/store.ts';

describe('startLive', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProfile.setState({ profile: null, error: null, syncing: false });
    api.gamificationProfile.mockResolvedValue({ xp: 5 });
  });

  it('reloads the profile every time the socket opens, so a missed event cannot leave it stale', async () => {
    const stop = startLive();
    ws.onStatus!('connecting');
    expect(api.gamificationProfile).not.toHaveBeenCalled();
    ws.onStatus!('open');
    await vi.waitFor(() => expect(useProfile.getState().profile).toEqual({ xp: 5 }));
    ws.onStatus!('closed');
    ws.onStatus!('open');
    await vi.waitFor(() => expect(api.gamificationProfile).toHaveBeenCalledTimes(2));
    stop();
  });
});
