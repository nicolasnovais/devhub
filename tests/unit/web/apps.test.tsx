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
  });

  it('registers Arquivos as a real E3 app', () => {
    const a = appById('arquivos')!;
    expect(a).toMatchObject({ stage: 'E3', singleton: true });
    expect(a.future).toBeFalsy();
  });

  it('registers Busca as an E3 app', () => {
    expect(appById('busca')).toMatchObject({ stage: 'E3', singleton: true, icon: 'search' });
  });

  it('registers Git & Deploy as a real E4 app', () => {
    const a = appById('git')!;
    expect(a).toMatchObject({ stage: 'E4', singleton: true });
    expect(a.future).toBeFalsy();
  });

  it('registers Perfil as a real E5 app', () => {
    const a = appById('perfil')!;
    expect(a).toMatchObject({ stage: 'E5', singleton: true, icon: 'user' });
    expect(a.future).toBeFalsy();
  });

  it('renders placeholders that announce their delivery', () => {
    const files = appById('claude')!;
    const C = files.component;
    render(<C winId="w" />);
    expect(screen.getByText('Chega na E6')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Claude' })).toBeTruthy();
  });
});
