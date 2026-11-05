import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyPush, confirmed, hasDeploySignal } from '../../../../server/git/guard.ts';

const base = { projectName: 'varzeapro', linkBranch: null, remoteDefault: 'main' };

describe('classifyPush', () => {
  it('is production only when a deploy signal exists and the target is the production branch', () => {
    expect(classifyPush({ ...base, target: 'main', deploySignal: true }).level).toBe('production');
    expect(classifyPush({ ...base, target: 'dev', deploySignal: true }).level).toBe('preview');
    expect(classifyPush({ ...base, target: 'main', deploySignal: false }).level).toBe('normal');
    expect(classifyPush({ ...base, target: 'dev', deploySignal: false }).level).toBe('normal');
  });

  it('protects both the linked branch and the remote default', () => {
    const linked = { ...base, linkBranch: 'release', deploySignal: true };
    expect(classifyPush({ ...linked, target: 'release' })).toMatchObject({ level: 'production', productionBranch: 'release' });
    expect(classifyPush({ ...linked, target: 'main' }).level).toBe('production');
    expect(classifyPush({ ...linked, target: 'dev' }).level).toBe('preview');
  });

  it('fails closed when the remote default is unknown', () => {
    for (const linkBranch of [null, 'release']) {
      expect(classifyPush({ ...base, linkBranch, remoteDefault: null, target: 'dev', deploySignal: true })).toMatchObject({ level: 'production', productionBranch: 'dev' });
    }
    expect(classifyPush({ ...base, remoteDefault: null, target: 'dev', deploySignal: false }).level).toBe('normal');
  });
});

describe('confirmed', () => {
  const g = (level: 'normal' | 'preview' | 'production') => ({ level, projectName: 'varzeapro', productionBranch: 'main' });
  it('requires the exact name only for production', () => {
    expect(confirmed(g('normal'), undefined)).toBe(true);
    expect(confirmed(g('preview'), undefined)).toBe(true);
    expect(confirmed(g('production'), undefined)).toBe(false);
    expect(confirmed(g('production'), 'VarzeaPro')).toBe(false);
    expect(confirmed(g('production'), 'varzeapro')).toBe(true);
  });
});

describe('hasDeploySignal', () => {
  it('sees a link, vercel.json or .vercel', () => {
    const d = mkdtempSync(join(tmpdir(), 'dh-sig-'));
    expect(hasDeploySignal(d, false)).toBe(false);
    expect(hasDeploySignal(d, true)).toBe(true);
    writeFileSync(join(d, 'vercel.json'), '{}');
    expect(hasDeploySignal(d, false)).toBe(true);
    rmSync(join(d, 'vercel.json'));
    mkdirSync(join(d, '.vercel'));
    expect(hasDeploySignal(d, false)).toBe(true);
    rmSync(d, { recursive: true, force: true });
  });
});

describe('source rule', () => {
  it('never uses forbidden git flags', () => {
    const dir = resolve('server/git');
    for (const f of readdirSync(dir)) expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/--force|--no-verify|--amend|'-f'/);
  });
});
