// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({ api: { putSettings: vi.fn(async (p: object) => ({ ...p })) } }));

import type { KeepAwakeState } from '../../../shared/types.ts';
import { api } from '../../../web/src/lib/api.ts';
import { KeepAwakeChip, keepAwakeView, nextMode } from '../../../web/src/shell/KeepAwakeChip.tsx';
import { useTelemetry } from '../../../web/src/telemetry/store.ts';

const st = (p: Partial<KeepAwakeState>): KeepAwakeState => ({ mode: 'auto', active: false, reason: null, procs: 0, error: null, ...p });
afterEach(cleanup);

describe('keepAwakeView', () => {
  it('describes every state', () => {
    expect(keepAwakeView(st({ active: true, reason: 'procs', procs: 2 })).text).toBe('ligado · auto (2 proc)');
    expect(keepAwakeView(st({ active: true, reason: 'grace' })).text).toBe('ligado · auto (encerrando)');
    expect(keepAwakeView(st({ mode: 'on', active: true, reason: 'manual' })).text).toBe('ligado · manual');
    expect(keepAwakeView(st({}))).toMatchObject({ text: 'desligamento: normal', cls: '' });
    expect(keepAwakeView(st({ error: 'parou' }))).toMatchObject({ text: 'manter ligado falhou', cls: 'bad', title: 'parou' });
    expect(keepAwakeView(st({ active: true, reason: 'procs', procs: 1 })).cls).toBe('awake');
    expect([nextMode('auto'), nextMode('on'), nextMode('off')]).toEqual(['on', 'off', 'auto']);
  });
});

describe('KeepAwakeChip', () => {
  it('cycles the mode through the settings', () => {
    useTelemetry.setState({ keepAwake: st({ mode: 'auto' }) });
    render(<KeepAwakeChip />);
    fireEvent.click(screen.getByTestId('keepawake-chip'));
    expect(api.putSettings).toHaveBeenCalledWith({ keepAwake: 'on' });
  });
});
