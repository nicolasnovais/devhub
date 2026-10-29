import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type WindowRow } from '../../../shared/types.ts';
import { openDb, type Db } from '../../../server/db.ts';
import * as repo from '../../../server/repo.ts';

let db: Db;
beforeEach(() => { db = openDb(':memory:'); });

const row = (id: string, z: number): WindowRow => ({ id, appId: 'settings', x: 0.1, y: 0.1, w: 0.4, h: 0.5, z, state: 'normal', snap: null, props: { tab: 'a' } });

describe('settings', () => {
  it('returns defaults and merges patches', () => {
    expect(repo.getSettings(db)).toEqual(DEFAULT_SETTINGS);
    const s = repo.putSettings(db, { sound: false, volume: 0.5 });
    expect(s).toEqual({ ...DEFAULT_SETTINGS, sound: false, volume: 0.5 });
    expect(repo.getSettings(db).volume).toBe(0.5);
  });
});

describe('workspaces', () => {
  it('creates, renames, reorders and deletes', () => {
    const [geral] = repo.listWorkspaces(db);
    const vp = repo.createWorkspace(db, 'varzeapro');
    expect(vp.position).toBe(1);
    expect(repo.updateWorkspace(db, vp.id, { name: 'VP', position: 0 })).toEqual({ id: vp.id, name: 'VP', position: 0 });
    expect(repo.updateWorkspace(db, 'nope', { name: 'x' })).toBeNull();
    expect(repo.deleteWorkspace(db, geral.id)).toBe('ok');
    expect(repo.deleteWorkspace(db, 'nope')).toBe('not_found');
    expect(repo.deleteWorkspace(db, vp.id)).toBe('last');
  });

  it('replaces windows and cascades on delete', () => {
    const [geral] = repo.listWorkspaces(db);
    const other = repo.createWorkspace(db, 'outro');
    expect(repo.putWindows(db, geral.id, [row('a', 1), row('b', 0)])).toBe(true);
    expect(repo.getWindows(db, geral.id).map((w) => w.id)).toEqual(['b', 'a']);
    expect(repo.getWindows(db, geral.id)[0].props).toEqual({ tab: 'a' });
    repo.putWindows(db, geral.id, [row('c', 0)]);
    expect(repo.getWindows(db, geral.id).map((w) => w.id)).toEqual(['c']);
    expect(repo.putWindows(db, 'missing', [])).toBe(false);
    repo.deleteWorkspace(db, geral.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM windows').get()).toEqual({ n: 0 });
    expect(repo.listWorkspaces(db).map((w) => w.id)).toEqual([other.id]);
  });
});

describe('notifications', () => {
  it('creates, lists newest first and marks read', () => {
    const a = repo.createNotification(db, { kind: 'info', title: 'A', body: '' });
    const b = repo.createNotification(db, { kind: 'error', title: 'B', body: 'x' });
    expect(repo.listNotifications(db).map((n) => n.id)).toEqual([b.id, a.id]);
    expect(a.read).toBe(false);
    expect(repo.markNotificationRead(db, a.id)).toBe(true);
    expect(repo.markNotificationRead(db, 'nope')).toBe(false);
    expect(repo.listNotifications(db).find((n) => n.id === a.id)?.read).toBe(true);
  });
});
