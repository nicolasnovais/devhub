import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { RootStatus, Stack } from '../../shared/types.ts';
import { pathKey } from '../paths.ts';

export type Pkg = { scripts?: Record<string, unknown>; dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> };

export type Scanned = {
  path: string;
  name: string;
  stack: Stack;
  tags: string[];
  hasGit: boolean;
  isProject: boolean;
  scripts: Record<string, string>;
  readme: string;
  missing: boolean;
  extra: boolean;
};

const SKIP = (name: string) => name.startsWith('.') || name.startsWith('_') || name === 'node_modules';

export function detectStack(files: Set<string>, pkg: Pkg | null): { stack: Stack; tags: string[] } {
  const deps = new Set([...Object.keys(pkg?.dependencies ?? {}), ...Object.keys(pkg?.devDependencies ?? {})]);
  const lower = new Set([...files].map((f) => f.toLowerCase()));
  let stack: Stack;
  if (deps.has('next')) stack = 'nextjs';
  else if (deps.has('vite') && deps.has('react')) stack = 'react';
  else if (deps.has('vite')) stack = 'vite';
  else if (deps.has('fastify') || deps.has('express')) stack = 'node-api';
  else if (pkg) stack = 'node';
  else if (lower.has('pyproject.toml') || lower.has('requirements.txt')) stack = 'python';
  else if ([...lower].some((f) => f.endsWith('.csproj'))) stack = 'dotnet';
  else if (files.has('.git')) stack = 'git';
  else stack = 'folder';
  const tags: string[] = [];
  if (deps.has('typescript') || lower.has('tsconfig.json')) tags.push('TypeScript');
  if (stack !== 'node-api' && deps.has('fastify')) tags.push('Fastify');
  else if (stack !== 'node-api' && deps.has('express')) tags.push('Express');
  return { stack, tags };
}

export function readmeText(md: string, max = 600): string {
  return md
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[ \t]*(#{1,6}|>|[-*+]|\d+\.)[ \t]+/gm, '')
    .replace(/[*_`~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export async function scanFolder(path: string, extra = false): Promise<Scanned> {
  const name = basename(path);
  let entries: string[];
  try {
    entries = await readdir(path);
  } catch {
    return { path, name, stack: 'folder', tags: [], hasGit: false, isProject: false, scripts: {}, readme: '', missing: true, extra };
  }
  const files = new Set(entries);
  let pkg: Pkg | null = null;
  if (files.has('package.json')) {
    try {
      pkg = JSON.parse(await readFile(join(path, 'package.json'), 'utf8')) as Pkg;
    } catch {
      pkg = {};
    }
  }
  const scripts = Object.fromEntries(Object.entries(pkg?.scripts ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string'));
  const readmeName = entries.find((e) => e.toLowerCase() === 'readme.md');
  const readme = readmeName ? readmeText(await readFile(join(path, readmeName), 'utf8').catch(() => '')) : '';
  const hasGit = files.has('.git');
  const { stack, tags } = detectStack(files, pkg);
  const isProject = hasGit || pkg !== null || stack === 'python' || stack === 'dotnet';
  return { path, name, stack, tags, hasGit, isProject, scripts, readme, missing: false, extra };
}

export async function scanRoots(roots: string[], extras: string[]): Promise<{ roots: RootStatus[]; projects: Scanned[] }> {
  const out = new Map<string, Scanned>();
  const status: RootStatus[] = [];
  for (const root of roots) {
    let dirents;
    try {
      dirents = await readdir(root, { withFileTypes: true });
    } catch {
      status.push({ path: root, ok: false });
      continue;
    }
    status.push({ path: root, ok: true });
    for (const d of dirents) {
      if (!d.isDirectory() || SKIP(d.name)) continue;
      const p = join(root, d.name);
      out.set(pathKey(p), await scanFolder(p));
    }
  }
  for (const e of extras) if (!out.has(pathKey(e))) out.set(pathKey(e), await scanFolder(e, true));
  return { roots: status, projects: [...out.values()] };
}
