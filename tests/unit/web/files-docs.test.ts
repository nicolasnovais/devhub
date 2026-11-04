// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = { content: 'one\n', mtime: 10, size: 4 };
vi.mock('../../../web/src/lib/api.ts', () => {
  class ApiError extends Error {
    status: number;
    data: unknown;
    constructor(status: number, message: string, data: unknown = null) { super(message); this.status = status; this.data = data; }
  }
  return {
    ApiError,
    api: {
      readFile: vi.fn(async (path: string) => ({ path, content: disk.content, mtime: disk.mtime, size: disk.size, bom: false, eol: 'lf', readOnly: false, reason: null })),
      getDraft: vi.fn(async () => { throw new ApiError(404, 'not_found'); }),
      putDraft: vi.fn(async () => {}),
      deleteDraft: vi.fn(async () => {}),
      writeFile: vi.fn(async () => ({ mtime: 20, size: 5 })),
      createNotification: vi.fn(async () => ({})),
    },
  };
});

import { ApiError, api } from '../../../web/src/lib/api.ts';
import { docOf, DRAFT_DELAY_MS, useDocs } from '../../../web/src/files/docs.ts';

const P = 'C:\\R\\a.ts';
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  useDocs.setState({ docs: {} });
  Object.assign(disk, { content: 'one\n', mtime: 10, size: 4 });
});
afterEach(() => vi.useRealTimers());

describe('useDocs', () => {
  it('opens a file and tracks dirty state against the saved text', async () => {
    await useDocs.getState().open(P);
    expect(docOf(P)).toMatchObject({ state: 'ready', text: 'one\n', dirty: false, base: { mtime: 10, size: 4 } });
    useDocs.getState().edit(P, 'two\n');
    expect(docOf(P)!.dirty).toBe(true);
    useDocs.getState().edit(P, 'one\n');
    expect(docOf(P)!.dirty).toBe(false);
  });

  it('saves a draft 1 s after the last edit and saving clears it', async () => {
    await useDocs.getState().open(P);
    useDocs.getState().edit(P, 'a');
    vi.advanceTimersByTime(DRAFT_DELAY_MS - 1);
    useDocs.getState().edit(P, 'ab');
    vi.advanceTimersByTime(DRAFT_DELAY_MS);
    expect(api.putDraft).toHaveBeenCalledTimes(1);
    expect(api.putDraft).toHaveBeenCalledWith({ path: P, content: 'ab', baseMtime: 10, baseSize: 4 });
    expect(await useDocs.getState().save(P)).toBe(true);
    expect(api.writeFile).toHaveBeenCalledWith({ path: P, content: 'ab', baseMtime: 10, baseSize: 4, eol: 'lf', bom: false });
    expect(docOf(P)).toMatchObject({ dirty: false, base: { mtime: 20, size: 5 }, saved: 'ab' });
  });

  it('restores a draft and flags a disk change when the draft base is stale', async () => {
    vi.mocked(api.getDraft).mockResolvedValueOnce({ path: P, content: 'mine', baseMtime: 5, baseSize: 3, updatedAt: 1 });
    await useDocs.getState().open(P);
    expect(docOf(P)).toMatchObject({ text: 'mine', dirty: true, restored: true, disk: 'changed', diskText: 'one\n', base: { mtime: 5, size: 3 } });
  });

  it('turns a 409 on save into the conflict state', async () => {
    await useDocs.getState().open(P);
    useDocs.getState().edit(P, 'x');
    vi.mocked(api.writeFile).mockRejectedValueOnce(new ApiError(409, 'conflict', { error: 'conflict', current: { mtime: 30, size: 9 } }));
    disk.content = 'theirs\n';
    expect(await useDocs.getState().save(P)).toBe(false);
    expect(docOf(P)).toMatchObject({ disk: 'changed', diskText: 'theirs\n', dirty: true });
  });

  it('reloads clean docs silently on disk change, flags dirty ones, and ignores its own save echo', async () => {
    await useDocs.getState().open(P);
    Object.assign(disk, { content: 'outside\n', mtime: 11, size: 8 });
    await useDocs.getState().onDisk({ root: 'C:\\R', paths: [P] });
    expect(docOf(P)).toMatchObject({ text: 'outside\n', dirty: false, disk: 'same', version: 2 });
    useDocs.getState().edit(P, 'local');
    Object.assign(disk, { content: 'again\n', mtime: 12, size: 6 });
    await useDocs.getState().onDisk({ root: 'C:\\R', paths: [P] });
    expect(docOf(P)).toMatchObject({ text: 'local', disk: 'changed', diskText: 'again\n' });
    await useDocs.getState().keepMine(P);
    expect(docOf(P)).toMatchObject({ disk: 'same', base: { mtime: 12, size: 6 }, text: 'local' });
    await useDocs.getState().onDisk({ root: 'C:\\R', paths: [P] }); // same stat as base: nothing to do
    expect(docOf(P)!.disk).toBe('same');
  });

  it('marks a doc deleted when the file disappears', async () => {
    await useDocs.getState().open(P);
    vi.mocked(api.readFile).mockRejectedValueOnce(new ApiError(404, 'not_found'));
    await useDocs.getState().onDisk({ root: 'C:\\R', paths: [], full: true });
    expect(docOf(P)!.disk).toBe('deleted');
  });

  it('handles binary files and retargets after rename', async () => {
    vi.mocked(api.readFile).mockRejectedValueOnce(new ApiError(415, 'binary'));
    await useDocs.getState().open('C:\\R\\img.png');
    expect(docOf('C:\\R\\img.png')!.state).toBe('binary');
    await useDocs.getState().open('C:\\R\\src\\b.ts');
    useDocs.getState().retarget('C:\\R\\src', 'C:\\R\\lib');
    expect(docOf('C:\\R\\lib\\b.ts')?.path).toBe('C:\\R\\lib\\b.ts');
    expect(docOf('C:\\R\\src\\b.ts')).toBeUndefined();
  });

  it('reschedules the draft when a save fails (409 and generic)', async () => {
    for (const err of [new ApiError(409, 'conflict'), new ApiError(500, 'boom')]) {
      useDocs.setState({ docs: {} });
      vi.clearAllMocks();
      await useDocs.getState().open(P);
      useDocs.getState().edit(P, 'keep me');
      vi.mocked(api.writeFile).mockRejectedValueOnce(err);
      expect(await useDocs.getState().save(P)).toBe(false);
      vi.advanceTimersByTime(DRAFT_DELAY_MS);
      expect(api.putDraft).toHaveBeenCalledWith({ path: P, content: 'keep me', baseMtime: 10, baseSize: 4 });
    }
  });

  it('keeps the pending draft alive across a retarget, under the new path', async () => {
    await useDocs.getState().open('C:\\R\\src\\b.ts');
    useDocs.getState().edit('C:\\R\\src\\b.ts', 'dirty');
    useDocs.getState().retarget('C:\\R\\src', 'C:\\R\\lib');
    vi.advanceTimersByTime(DRAFT_DELAY_MS);
    expect(api.putDraft).toHaveBeenCalledTimes(1);
    expect(api.putDraft).toHaveBeenCalledWith({ path: 'C:\\R\\lib\\b.ts', content: 'dirty', baseMtime: 10, baseSize: 4 });
  });

  it('errors the doc when the draft lookup fails with anything but 404', async () => {
    vi.mocked(api.getDraft).mockRejectedValueOnce(new ApiError(500, 'boom'));
    await useDocs.getState().open(P);
    expect(docOf(P)).toMatchObject({ state: 'error', error: 'Não foi possível verificar o rascunho deste arquivo. Feche e abra de novo.' });
  });

  it('does not delete the draft when reload cannot read the file', async () => {
    await useDocs.getState().open(P);
    vi.mocked(api.readFile).mockRejectedValueOnce(new ApiError(500, 'boom'));
    await useDocs.getState().reload(P);
    expect(api.deleteDraft).not.toHaveBeenCalled();
  });

  it('marks the doc deleted when a 409 re-read finds the file gone', async () => {
    await useDocs.getState().open(P);
    useDocs.getState().edit(P, 'x');
    vi.mocked(api.writeFile).mockRejectedValueOnce(new ApiError(409, 'conflict'));
    vi.mocked(api.readFile).mockRejectedValueOnce(new ApiError(404, 'not_found'));
    expect(await useDocs.getState().save(P)).toBe(false);
    expect(docOf(P)).toMatchObject({ disk: 'deleted', diskText: null, dirty: true });
  });

  it('restores a draft whose file was deleted, and saving recreates it', async () => {
    vi.mocked(api.readFile).mockRejectedValueOnce(new ApiError(404, 'not_found'));
    vi.mocked(api.getDraft).mockResolvedValueOnce({ path: P, content: 'kept', baseMtime: 10, baseSize: 4 } as never);
    await useDocs.getState().open(P);
    expect(docOf(P)).toMatchObject({ state: 'ready', text: 'kept', dirty: true, restored: true, disk: 'deleted' });
    expect(await useDocs.getState().save(P)).toBe(true);
    expect(api.writeFile).toHaveBeenCalledWith(expect.objectContaining({ path: P, content: 'kept' }));
  });

  it('keeps the error state when a missing file has no draft', async () => {
    vi.mocked(api.readFile).mockRejectedValueOnce(new ApiError(404, 'Arquivo ou pasta não encontrado'));
    await useDocs.getState().open(P);
    expect(docOf(P)).toMatchObject({ state: 'error', error: 'Arquivo ou pasta não encontrado' });
  });

  it('discarding a draft of a deleted file removes the draft', async () => {
    vi.mocked(api.readFile).mockRejectedValueOnce(new ApiError(404, 'not_found'));
    vi.mocked(api.getDraft).mockResolvedValueOnce({ path: P, content: 'kept', baseMtime: 10, baseSize: 4 } as never);
    await useDocs.getState().open(P);
    vi.mocked(api.readFile).mockRejectedValueOnce(new ApiError(404, 'not_found'));
    await useDocs.getState().discard(P);
    expect(api.deleteDraft).toHaveBeenCalledWith(P);
    expect(docOf(P)).toMatchObject({ state: 'error', dirty: false });
  });

  it('rechecks the disk when a cached document is opened again', async () => {
    await useDocs.getState().open(P);
    Object.assign(disk, { content: 'outside\n', mtime: 30, size: 8 });
    await useDocs.getState().open(P);
    await vi.waitFor(() => expect(docOf(P)!.text).toBe('outside\n'));
  });

  it('keeps a reveal requested before the document exists', async () => {
    useDocs.getState().reveal(P, { line: 3, col: 2 });
    await useDocs.getState().open(P);
    expect(docOf(P)).toMatchObject({ state: 'ready', reveal: { line: 3, col: 2 } });
  });

  it('discard reloads from disk and deletes the draft', async () => {
    await useDocs.getState().open(P);
    useDocs.getState().edit(P, 'zzz');
    await useDocs.getState().discard(P);
    expect(docOf(P)).toMatchObject({ text: 'one\n', dirty: false });
    expect(api.deleteDraft).toHaveBeenCalledWith(P);
  });
});
