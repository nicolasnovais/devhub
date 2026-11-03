import { describe, expect, it } from 'vitest';
import { detectSeparator, parseCsv } from '../../../web/src/files/csv.ts';

describe('csv', () => {
  it('detects the separator from the first line and the extension', () => {
    expect(detectSeparator('a,b,c', '.csv')).toBe(',');
    expect(detectSeparator('a;b;c', '.csv')).toBe(';');
    expect(detectSeparator('a\tb', '.tsv')).toBe('\t');
    expect(detectSeparator('"x;y",b,c', '.csv')).toBe(',');
  });

  it('parses quotes, escaped quotes, newlines inside quotes and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n"multi\nline",2\n', ',').rows).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['multi\nline', '2']]);
  });

  it('keeps irregular rows and truncates at maxRows', () => {
    expect(parseCsv('a,b,c\n1\n', ',').rows).toEqual([['a', 'b', 'c'], ['1']]);
    const r = parseCsv('h\n1\n2\n3\n', ',', 2);
    expect(r).toEqual({ rows: [['h'], ['1']], truncated: true });
  });
});
