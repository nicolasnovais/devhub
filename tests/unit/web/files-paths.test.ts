import { describe, expect, it } from 'vitest';
import { baseName, extOf, isUnder, joinPath, keyOf, parentOf, relTo, samePathKey } from '../../../web/src/files/paths.ts';

describe('front path helpers', () => {
  it('normalizes and compares Windows paths', () => {
    expect(keyOf('C:/Code/App/')).toBe('c:\\code\\app');
    expect(keyOf('C:\\')).toBe('c:\\');
    expect(samePathKey('C:\\A\\b.ts', 'c:/a/B.TS')).toBe(true);
  });

  it('splits and joins', () => {
    expect(parentOf('C:\\Code\\app\\a.ts')).toBe('C:\\Code\\app');
    expect(parentOf('C:\\Code')).toBe('C:\\');
    expect(baseName('C:\\Code\\app\\')).toBe('app');
    expect(joinPath('C:\\Code\\', 'a.ts')).toBe('C:\\Code\\a.ts');
    expect(extOf('C:\\x\\README.MD')).toBe('.md');
    expect(extOf('C:\\x\\.env')).toBe('');
    expect(extOf('Makefile')).toBe('');
  });

  it('tells containment and relative paths', () => {
    expect(isUnder('C:\\Code\\app\\a.ts', 'c:\\code')).toBe(true);
    expect(isUnder('C:\\Code2\\a.ts', 'C:\\Code')).toBe(false);
    expect(isUnder('C:\\Code', 'C:\\Code')).toBe(true);
    expect(relTo('C:\\Code', 'C:\\Code\\app\\a.ts')).toBe('app/a.ts');
  });
});
