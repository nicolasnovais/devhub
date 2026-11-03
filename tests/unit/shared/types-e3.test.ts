import { describe, expect, it } from 'vitest';
import { fuzzyScore } from '../../../shared/fuzzy.ts';
import { DEFAULT_SETTINGS } from '../../../shared/types.ts';
import { fuzzyScore as webFuzzy } from '../../../web/src/actions/fuzzy.ts';

describe('E3 shared', () => {
  it('has the new settings defaults', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ fileRoots: [], showHidden: false, editorFontSize: 14, editorWrap: false, editorTabSize: 2 });
  });

  it('serves fuzzyScore from shared and keeps the web import working', () => {
    expect(fuzzyScore('cfg', 'Configurações')).not.toBeNull();
    expect(webFuzzy).toBe(fuzzyScore);
  });
});
