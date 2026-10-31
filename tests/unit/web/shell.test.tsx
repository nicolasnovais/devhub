// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toasts } from '../../../web/src/notify/Toasts.tsx';
import { useNotify } from '../../../web/src/notify/store.ts';
import { Dock } from '../../../web/src/shell/Dock.tsx';
import { Desktop } from '../../../web/src/wm/Desktop.tsx';
import { resetWm, useWm } from '../../../web/src/wm/store.ts';

beforeEach(() => resetWm());
afterEach(cleanup);

describe('dock + desktop', () => {
  it('opens an app, minimizes it on second click and restores on third', () => {
    render(<><Dock /><Desktop /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Sobre' }));
    const win = screen.getByRole('dialog', { name: 'Sobre' });
    expect(win.dataset.state).toBe('normal');
    fireEvent.click(screen.getByRole('button', { name: 'Sobre' }));
    expect(useWm.getState().wins[useWm.getState().order[0]].state).toBe('minimized');
    fireEvent.click(screen.getByRole('button', { name: 'Sobre' }));
    expect(screen.getByRole('dialog', { name: 'Sobre' }).dataset.state).toBe('normal');
  });

  it('maximizes on title double click and closes from the button', () => {
    render(<><Dock /><Desktop /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    const title = screen.getByRole('dialog', { name: 'Configurações' }).querySelector('.win-title')!;
    fireEvent.doubleClick(title);
    expect(screen.getByRole('dialog', { name: 'Configurações' }).dataset.state).toBe('maximized');
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Fechar' })));
    expect(screen.queryByRole('dialog', { name: 'Configurações' })).toBeNull();
  });
});

describe('desktop window stacking', () => {
  it('raises a window with z-index only and never moves its DOM node (a moved node swallows the click)', () => {
    render(<Desktop />);
    let a = '';
    let b = '';
    act(() => {
      a = useWm.getState().open('about');
      b = useWm.getState().open('settings');
    });
    const dom = () => [...document.querySelectorAll('[data-testid="window"]')].map((n) => n.getAttribute('data-app'));
    const before = dom();
    act(() => useWm.getState().focus(a));
    expect(dom()).toEqual(before);
    expect(useWm.getState().order).toEqual([b, a]);
    const z = (app: string) => Number((document.querySelector(`[data-app="${app}"]`) as HTMLElement).style.zIndex);
    expect(z('about')).toBeGreaterThan(z('settings'));
  });
});

describe('toasts', () => {
  it('dismisses a toast from its button', () => {
    useNotify.setState({ toasts: [{ id: 't1', kind: 'info', title: 'Olá', body: 'corpo', read: false, createdAt: new Date().toISOString() }] });
    render(<Toasts />);
    fireEvent.click(screen.getByRole('button', { name: 'Dispensar' }));
    expect(useNotify.getState().toasts).toHaveLength(0);
  });
});

describe('toast hold counter', () => {
  it('stays while focused even after hover ends, then dismisses after blur', () => {
    vi.useFakeTimers();
    try {
      useNotify.setState({ toasts: [{ id: 't2', kind: 'info', title: 'Oi', body: '', read: false, createdAt: new Date().toISOString() }] });
      render(<Toasts />);
      const btn = screen.getByRole('button', { name: 'Dispensar' });
      const toast = screen.getByRole('status');
      fireEvent.focus(btn);
      fireEvent.mouseEnter(toast);
      fireEvent.mouseLeave(toast);
      act(() => { vi.advanceTimersByTime(5000); });
      expect(useNotify.getState().toasts).toHaveLength(1);
      fireEvent.blur(btn);
      act(() => { vi.advanceTimersByTime(4100); });
      expect(useNotify.getState().toasts).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
