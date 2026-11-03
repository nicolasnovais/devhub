import { describe, expect, it } from 'vitest';
import { decodeText, encodeText, isBinary } from '../../../../server/files/text.ts';

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

describe('text codec', () => {
  it('detects binary by a NUL byte in the first 8 KB', () => {
    expect(isBinary(Buffer.from('hello'))).toBe(false);
    expect(isBinary(Buffer.from([0x50, 0x4b, 0x03, 0x00]))).toBe(true);
    expect(isBinary(Buffer.concat([Buffer.alloc(9000, 0x61), Buffer.from([0])]))).toBe(false);
  });

  it('decodes LF, CRLF and BOM, and normalizes content to \\n', () => {
    expect(decodeText(Buffer.from('a\nb\n'))).toEqual({ content: 'a\nb\n', bom: false, eol: 'lf', valid: true });
    expect(decodeText(Buffer.from('a\r\nb\r\n'))).toEqual({ content: 'a\nb\n', bom: false, eol: 'crlf', valid: true });
    expect(decodeText(Buffer.concat([BOM, Buffer.from('olá\r\n')]))).toEqual({ content: 'olá\n', bom: true, eol: 'crlf', valid: true });
  });

  it('picks the majority line ending in mixed files and LF on a tie or none', () => {
    expect(decodeText(Buffer.from('a\r\nb\r\nc\n')).eol).toBe('crlf');
    expect(decodeText(Buffer.from('a\r\nb\n')).eol).toBe('lf');
    expect(decodeText(Buffer.from('single line')).eol).toBe('lf');
  });

  it('flags invalid UTF-8', () => {
    const r = decodeText(Buffer.from([0x61, 0xe9, 0x62])); // latin-1 "aéb"
    expect(r.valid).toBe(false);
    expect(r.content).toContain('a');
  });

  it('encodes back with the original EOL and BOM', () => {
    expect(encodeText('a\nb\n', 'crlf', false).toString()).toBe('a\r\nb\r\n');
    expect(encodeText('a\r\nb', 'lf', false).toString()).toBe('a\nb');
    expect(encodeText('x', 'lf', true).subarray(0, 3)).toEqual(BOM);
  });
});
