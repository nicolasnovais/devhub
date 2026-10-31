import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeepAwakeState, WsEvent } from '../../../shared/types.ts';
import { createBus } from '../../../server/bus.ts';
import { createKeepAwake, holdScript, type Holder } from '../../../server/keepawake.ts';

type FakeHolder = Holder & { die(): void; killed: boolean };
function setup(mode: 'auto' | 'on' | 'off' = 'auto') {
  vi.useFakeTimers();
  const bus = createBus();
  const states: KeepAwakeState[] = [];
  bus.on((e: WsEvent) => { if (e.type === 'keepawake') states.push(e.data); });
  const holders: FakeHolder[] = [];
  const spawn = () => {
    let fn = () => {};
    const h: FakeHolder = { killed: false, kill: () => { h.killed = true; fn(); }, onExit: (f) => { fn = f; }, die: () => fn() };
    holders.push(h);
    return h;
  };
  const onError = vi.fn();
  const k = createKeepAwake({ bus, mode, spawn, onError, now: () => Date.now() });
  return { k, holders, states, onError };
}
afterEach(() => vi.useRealTimers());

describe('holdScript', () => {
  it('holds the display flag and watches the server pid', () => {
    const s = holdScript(1234);
    expect(s).toContain("SetThreadExecutionState([uint32]'0x80000003')");
    expect(s).toContain('Get-Process -Id 1234');
  });
});

describe('createKeepAwake', () => {
  it('starts idle in auto and publishes the initial state', () => {
    const { k, holders, states } = setup();
    expect(holders).toHaveLength(0);
    expect(states).toEqual([{ mode: 'auto', active: false, reason: null, procs: 0, error: null }]);
    expect(k.state().active).toBe(false);
  });

  it('holds while processes run and for 2 min after', async () => {
    const { k, holders, states } = setup();
    k.setProcs(2);
    expect(holders).toHaveLength(1);
    expect(states.at(-1)).toMatchObject({ active: true, reason: 'procs', procs: 2 });
    k.setProcs(0);
    expect(states.at(-1)).toMatchObject({ active: true, reason: 'grace', procs: 0 });
    await vi.advanceTimersByTimeAsync(119_000);
    expect(holders[0].killed).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(holders[0].killed).toBe(true);
    expect(states.at(-1)).toMatchObject({ active: false, reason: null });
  });

  it('follows the manual modes', () => {
    const { k, holders, states } = setup('off');
    k.setProcs(3);
    expect(holders).toHaveLength(0);
    k.setMode('on');
    expect(states.at(-1)).toMatchObject({ mode: 'on', active: true, reason: 'manual' });
    k.setMode('off');
    expect(holders[0].killed).toBe(true);
    expect(k.state().active).toBe(false);
  });

  it('restarts once, then reports the failure', async () => {
    const { k, holders, onError, states } = setup('on');
    holders[0].die();
    expect(holders).toHaveLength(2);
    holders[1].die();
    expect(holders).toHaveLength(2);
    expect(onError).toHaveBeenCalledWith('O processo que mantém o PC ligado parou de funcionar.');
    expect(states.at(-1)).toMatchObject({ active: false, error: 'O processo que mantém o PC ligado parou de funcionar.' });
    k.setMode('on');
    expect(holders).toHaveLength(3);
    expect(k.state().error).toBeNull();
  });

  it('gives a long-lived holder a fresh retry', async () => {
    const { holders, onError } = setup('on');
    holders[0].die();
    await vi.advanceTimersByTimeAsync(61_000);
    holders[1].die();
    expect(holders).toHaveLength(3);
    expect(onError).not.toHaveBeenCalled();
  });

  it('does not repeat identical states and stops cleanly', () => {
    const { k, holders, states } = setup('on');
    const n = states.length;
    k.setProcs(0);
    expect(states.length).toBe(n + 0);
    k.stop();
    expect(holders[0].killed).toBe(true);
  });
});
