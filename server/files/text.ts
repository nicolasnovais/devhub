import type { Eol } from '../../shared/types.ts';

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

export const isBinary = (buf: Buffer): boolean => buf.subarray(0, 8192).includes(0);

export function decodeText(buf: Buffer): { content: string; bom: boolean; eol: Eol; valid: boolean } {
  const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const body = bom ? buf.subarray(3) : buf;
  let raw: string;
  let valid = true;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    valid = false;
    raw = new TextDecoder('utf-8').decode(body);
  }
  const crlf = raw.match(/\r\n/g)?.length ?? 0;
  const lf = (raw.match(/\n/g)?.length ?? 0) - crlf;
  return { content: raw.replace(/\r\n/g, '\n'), bom, eol: crlf > lf ? 'crlf' : 'lf', valid };
}

export function encodeText(content: string, eol: Eol, bom: boolean): Buffer {
  let text = content.replace(/\r\n/g, '\n');
  if (eol === 'crlf') text = text.replace(/\n/g, '\r\n');
  const body = Buffer.from(text, 'utf8');
  return bom ? Buffer.concat([BOM, body]) : body;
}
