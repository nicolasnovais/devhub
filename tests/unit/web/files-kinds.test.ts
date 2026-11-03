import { describe, expect, it } from 'vitest';
import { langLabel, viewKind } from '../../../web/src/files/kinds.ts';

describe('viewKind and langLabel', () => {
  it('maps extensions to views', () => {
    expect(viewKind('C:\\a\\README.md')).toBe('markdown');
    expect(viewKind('x.MDX')).toBe('markdown');
    expect(viewKind('logo.SVG')).toBe('image');
    expect(viewKind('doc.pdf')).toBe('pdf');
    expect(viewKind('package.json')).toBe('json');
    expect(viewKind('data.tsv')).toBe('csv');
    expect(viewKind('a.ts')).toBe('text');
    expect(viewKind('Makefile')).toBe('text');
  });

  it('labels languages for the status bar', () => {
    expect(langLabel('a.tsx')).toBe('TypeScript React');
    expect(langLabel('a.ps1')).toBe('PowerShell');
    expect(langLabel('LICENSE')).toBe('Texto');
  });
});
