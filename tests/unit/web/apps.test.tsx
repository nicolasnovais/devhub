// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { APPS, appById } from '../../../web/src/apps/registry.tsx';

describe('apps registry', () => {
  it('has unique ids and the E1 apps', () => {
    const ids = APPS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(APPS.filter((a) => a.stage === 'E1').map((a) => a.id)).toEqual(['settings', 'notifications', 'about']);
  });

  it('ships Projetos as a real app', () => {
    expect(appById('projetos')!.future).toBeUndefined();
    expect(appById('arquivos')!.future).toBe(true);
  });

  it('renders placeholders that announce their delivery', () => {
    const files = appById('arquivos')!;
    const C = files.component;
    render(<C winId="w" />);
    expect(screen.getByText('Chega na E3')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Arquivos' })).toBeTruthy();
  });
});
