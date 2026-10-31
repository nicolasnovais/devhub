import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { detectStack, readmeText, scanRoots } from '../../../../server/projects/scan.ts';

const base = mkdtempSync(join(tmpdir(), 'dh-scan-'));
const root = join(base, 'Codigos');
const mk = (rel: string, files: Record<string, string> = {}) => {
  const dir = join(root, rel);
  mkdirSync(dir, { recursive: true });
  for (const [f, c] of Object.entries(files)) writeFileSync(join(dir, f), c);
  return dir;
};
mk('varzeapro', { 'package.json': JSON.stringify({ scripts: { dev: 'next dev', build: 'next build', bad: 1 }, dependencies: { next: '16', react: '19' }, devDependencies: { typescript: '5' } }), 'README.md': '# VarzeaPRO\n\nGestão de **times** de [várzea](http://x).' });
mk('devhub', { 'package.json': JSON.stringify({ dependencies: { react: '19', fastify: '5' }, devDependencies: { vite: '8' } }) });
mkdirSync(join(mk('Oversight'), '.git'));
mk('py', { 'requirements.txt': 'flask' });
mk('Claude_Economia', { 'notes.txt': 'x' });
mk('.hidden', { 'package.json': '{}' });
mk('_old', { 'package.json': '{}' });
mk('node_modules', { 'package.json': '{}' });
writeFileSync(join(root, 'loose.txt'), 'x');
const extra = mk('../Outside', { 'package.json': '{"scripts":{"start":"node ."}}' });
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('detectStack', () => {
  it('orders the rules', () => {
    expect(detectStack(new Set(), { dependencies: { next: '1', react: '1' } }).stack).toBe('nextjs');
    expect(detectStack(new Set(), { dependencies: { react: '1', vite: '1' } }).stack).toBe('react');
    expect(detectStack(new Set(), { dependencies: { express: '1' } }).stack).toBe('node-api');
    expect(detectStack(new Set(['pyproject.toml']), null).stack).toBe('python');
    expect(detectStack(new Set(['App.csproj']), null).stack).toBe('dotnet');
    expect(detectStack(new Set(['.git']), null).stack).toBe('git');
    expect(detectStack(new Set(), null).stack).toBe('folder');
  });

  it('adds TypeScript and server tags', () => {
    expect(detectStack(new Set(['tsconfig.json']), { dependencies: { react: '1', vite: '1', fastify: '1' } }).tags).toEqual(['TypeScript', 'Fastify']);
  });
});

describe('readmeText', () => {
  it('strips markdown and limits the size', () => {
    expect(readmeText('# T\n\nGestão de **times** de [várzea](http://x).\n```js\ncode\n```\n- item')).toBe('T Gestão de times de várzea. item');
    expect(readmeText('a'.repeat(900))).toHaveLength(600);
  });
});

describe('scanRoots', () => {
  it('lists first-level folders, skips hidden ones and adds extras', async () => {
    const r = await scanRoots([root, join(base, 'missing')], [extra]);
    expect(r.roots).toEqual([{ path: root, ok: true }, { path: join(base, 'missing'), ok: false }]);
    const by = Object.fromEntries(r.projects.map((p) => [p.name, p]));
    expect(Object.keys(by).sort()).toEqual(['Claude_Economia', 'Outside', 'Oversight', 'devhub', 'py', 'varzeapro']);
    expect(by.varzeapro).toMatchObject({ stack: 'nextjs', tags: ['TypeScript'], isProject: true, hasGit: false, scripts: { dev: 'next dev', build: 'next build' }, readme: 'VarzeaPRO Gestão de times de várzea.' });
    expect(by.devhub).toMatchObject({ stack: 'react', tags: ['Fastify'] });
    expect(by.Oversight).toMatchObject({ stack: 'git', hasGit: true, isProject: true });
    expect(by.py.stack).toBe('python');
    expect(by.Claude_Economia).toMatchObject({ isProject: false, stack: 'folder' });
    expect(by.Outside).toMatchObject({ extra: true, scripts: { start: 'node .' } });
  });

  it('marks a missing extra folder', async () => {
    const r = await scanRoots([], [join(base, 'gone')]);
    expect(r.projects[0]).toMatchObject({ name: 'gone', missing: true, extra: true, isProject: false });
  });
});
