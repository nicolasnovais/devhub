// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/terminal/TermView.tsx', () => ({
  TermView: ({ meta, visible }: { meta: { id: string }; visible: boolean }) => <div data-testid="termview" data-session={meta.id} data-visible={String(visible)} />,
}));
vi.mock('../../../web/src/lib/api.ts', () => ({
  api: { createPty: vi.fn(async () => ({ id: 'auto', projectPath: null, cwd: 'C:\\', shell: 'powershell', title: 'Windows PowerShell', script: null, state: 'running', exitCode: null, hasChildren: false, clients: 0, createdAt: 0 })), killPty: vi.fn(async () => {}), createNotification: vi.fn() },
}));

import type { PtySessionInfo } from '../../../shared/types.ts';
import { TerminalApp } from '../../../web/src/apps/Terminal.tsx';
import { api } from '../../../web/src/lib/api.ts';
import { usePty } from '../../../web/src/pty/store.ts';
import { requestClose } from '../../../web/src/wm/guards.ts';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

const sess = (id: string, p: Partial<PtySessionInfo> = {}): PtySessionInfo => ({ id, projectPath: null, cwd: 'C:\\', shell: 'powershell', title: id, script: null, state: 'running', exitCode: null, hasChildren: false, clients: 1, createdAt: 0, ...p });
const tab = (id: string) => ({ id, title: id, cwd: 'C:\\', projectPath: null, script: null, shell: 'powershell' as const });

beforeEach(() => { vi.clearAllMocks(); resetWm(); usePty.setState({ sessions: [] }); });
afterEach(cleanup);

describe('TerminalApp', () => {
  it('starts a shell when the window has no tabs', async () => {
    const id = useWm.getState().open('terminal', { props: { cwd: 'C:\\vp', projectPath: 'C:\\vp', tabs: [], active: null } });
    render(<TerminalApp winId={id} />);
    await act(async () => {});
    expect(api.createPty).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('tab', { name: /Windows PowerShell/ })).toBeTruthy();
  });

  it('switches tabs and shows background sessions', async () => {
    const id = useWm.getState().open('terminal', { props: { tabs: [tab('a'), tab('b')], active: 'a' } });
    usePty.setState({ sessions: [sess('a', { hasChildren: true }), sess('b'), sess('bg', { clients: 0, title: 'antigo' })] });
    render(<TerminalApp winId={id} />);
    expect(api.createPty).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('termview').map((t) => t.getAttribute('data-visible'))).toEqual(['true', 'false']);
    fireEvent.click(screen.getByRole('tab', { name: 'b' }));
    expect(screen.getAllByTestId('termview').map((t) => t.getAttribute('data-visible'))).toEqual(['false', 'true']);
    fireEvent.click(screen.getByRole('button', { name: 'Segundo plano (1)' }));
    fireEvent.click(screen.getByRole('button', { name: /antigo/ }));
    expect(screen.getAllByTestId('termview')).toHaveLength(3);
  });

  it('asks what to do with running sessions when the window closes', async () => {
    const id = useWm.getState().open('terminal', { props: { tabs: [tab('a'), tab('dead')], active: 'a' } });
    usePty.setState({ sessions: [sess('a'), sess('dead', { state: 'exited', exitCode: 0 })] });
    render(<TerminalApp winId={id} />);
    let closed!: Promise<boolean>;
    await act(async () => { closed = requestClose(id); });
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(await closed).toBe(false);
    await act(async () => { closed = requestClose(id); });
    fireEvent.click(screen.getByRole('button', { name: 'Manter em segundo plano' }));
    expect(await closed).toBe(true);
    expect(vi.mocked(api.killPty).mock.calls).toEqual([['dead']]);
  });
});
