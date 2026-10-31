import { describe, expect, it } from 'vitest';
import { parseClientMsg } from '../../../../server/pty/protocol.ts';

describe('parseClientMsg', () => {
  it('accepts input and resize messages only', () => {
    expect(parseClientMsg({ t: 'in', d: 'ls\r' })).toEqual({ t: 'in', d: 'ls\r' });
    expect(parseClientMsg({ t: 'resize', cols: 120, rows: 40 })).toEqual({ t: 'resize', cols: 120, rows: 40 });
    expect(parseClientMsg({ t: 'in', d: 5 })).toBeNull();
    expect(parseClientMsg({ t: 'resize', cols: '1', rows: 2 })).toBeNull();
    expect(parseClientMsg({ t: 'exec', d: 'x' })).toBeNull();
    expect(parseClientMsg(null)).toBeNull();
    expect(parseClientMsg('in')).toBeNull();
  });
});
