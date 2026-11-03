// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../web/src/lib/api.ts', () => ({ rawUrl: (p: string) => `/api/files/raw?path=${encodeURIComponent(p)}`, api: { openFileExternal: vi.fn(async () => {}) } }));
vi.mock('../../../web/src/files/open.ts', () => ({ openFile: vi.fn() }));

import { CsvTable } from '../../../web/src/files/previews/CsvTable.tsx';
import { ImageView } from '../../../web/src/files/previews/Image.tsx';
import { JsonTree } from '../../../web/src/files/previews/JsonTree.tsx';
import { MarkdownView, renderMarkdown } from '../../../web/src/files/previews/Markdown.tsx';
import { openFile } from '../../../web/src/files/open.ts';

afterEach(cleanup);

describe('previews', () => {
  it('renders markdown safely and rewrites relative images', () => {
    const html = renderMarkdown('# Título\n\n<img src=x onerror=alert(1)>\n\n![logo](img/logo.png)\n\n<script>alert(1)</script>', 'C:\\R\\docs');
    expect(html).toContain('<h1');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('<script');
    expect(html).toContain(`src="/api/files/raw?path=${encodeURIComponent('C:\\R\\docs\\img\\logo.png')}"`);
  });

  it('opens relative markdown links inside DEVHUB', () => {
    render(<MarkdownView path={'C:\\R\\README.md'} text="[guia](docs/guide.md)" />);
    fireEvent.click(screen.getByText('guia'));
    expect(openFile).toHaveBeenCalledWith('C:\\R\\docs\\guide.md');
  });

  it('tolerates malformed percent escapes in images and links', () => {
    const html = renderMarkdown('![x](img/100%.png)', 'C:\\R\\docs');
    expect(html).toContain(`src="/api/files/raw?path=${encodeURIComponent('C:\\R\\docs\\img\\100%.png')}"`);
    render(<MarkdownView path={'C:\\R\\README.md'} text="[a](50%.md)" />);
    fireEvent.click(screen.getByText('a'));
    expect(openFile).toHaveBeenCalledWith('C:\\R\\50%.md');
  });

  it('opens protocol-relative links in a new tab and keeps #anchors inside', () => {
    expect(renderMarkdown('[x](//evil.example/a)', 'C:\\R')).toMatch(/target="_blank"/);
    expect(renderMarkdown('[x](//evil.example/a)', 'C:\\R')).toMatch(/rel="noopener noreferrer"/);
    render(<MarkdownView path={'C:\\R\\README.md'} text={'[go](#sec)\n\n## Sec {#sec}'} />);
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    screen.getByText('go').dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it('shows a JSON tree with counts, collapsible nodes and an error for invalid JSON', () => {
    render(<JsonTree text={'{"name":"devhub","deps":{"a":1,"b":2},"list":[1,2,3]}'} />);
    expect(screen.getByText('"devhub"')).toBeTruthy();
    expect(screen.getByText('{2}')).toBeTruthy();
    expect(screen.getByText('[3]')).toBeTruthy();
    cleanup();
    render(<JsonTree text="{bad" />);
    expect(screen.getByRole('alert').textContent).toMatch(/JSON inválido/);
  });

  it('renders CSV as a table with a fixed header', () => {
    render(<CsvTable path="C:\\R\\d.csv" text={'nome;idade\nAna;30\nBia;25\n'} />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['nome', 'idade']);
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('zooms images with the wheel and resets with 0', () => {
    render(<ImageView path="C:\\R\\logo.png" />);
    const img = screen.getByRole('img') as HTMLImageElement;
    expect(img.getAttribute('src')).toContain('logo.png');
    fireEvent.wheel(screen.getByTestId('image-stage'), { deltaY: -100 });
    expect(img.style.transform).toMatch(/scale\(1\.\d+\)/);
    fireEvent.keyDown(screen.getByTestId('image-stage'), { key: '0' });
    expect(img.style.transform).toBe('scale(1)');
  });
});
