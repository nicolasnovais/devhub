import { describe, expect, it } from 'vitest';
import { detectIndent } from '../../../web/src/files/indent.ts';

describe('detectIndent', () => {
  it('detects tabs, 2 and 4 spaces, and falls back', () => {
    expect(detectIndent('a\n\tb\n\t\tc\n', 2)).toEqual({ tabs: true, size: 2 });
    expect(detectIndent('a\n  b\n    c\n  d\n', 4)).toEqual({ tabs: false, size: 2 });
    expect(detectIndent('a\n    b\n        c\n', 2)).toEqual({ tabs: false, size: 4 });
    expect(detectIndent('no indentation here', 8)).toEqual({ tabs: false, size: 8 });
  });

  it('ignores block comment continuation lines', () => {
    expect(detectIndent('/**\n * doc\n */\nfunction a() {\n    return 1;\n}\n', 2)).toEqual({ tabs: false, size: 4 });
  });
});
