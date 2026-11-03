// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { backoffDelay, connectWs } from '../../../web/src/lib/ws.ts';

class FakeWs {
  static instances: FakeWs[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
    FakeWs.instances.push(this);
  }
  readyState = 0;
  sent: string[] = [];
  send(d: string) { this.sent.push(d); }
  close() { this.onclose?.(); }
}

afterEach(() => { FakeWs.instances = []; vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('backoffDelay', () => {
  it('doubles from 1s and caps at 15s', () => {
    expect([0, 1, 2, 3, 4, 5].map(backoffDelay)).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
  });
});

describe('connectWs', () => {
  it('parses events, reports status and reconnects with backoff', () => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeWs);
    const events: unknown[] = [];
    const statuses: string[] = [];
    const conn = connectWs((e) => events.push(e), (s) => statuses.push(s), 'ws://x/ws');
    const first = FakeWs.instances[0];
    first.onopen?.();
    first.onmessage?.({ data: '{"type":"telemetry","data":{"cpu":1}}' });
    first.onmessage?.({ data: 'not json' });
    first.onclose?.();
    expect(events).toEqual([{ type: 'telemetry', data: { cpu: 1 } }]);
    expect(statuses).toEqual(['connecting', 'open', 'closed']);
    vi.advanceTimersByTime(999);
    expect(FakeWs.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWs.instances).toHaveLength(2);
    conn.close();
    vi.advanceTimersByTime(60_000);
    expect(FakeWs.instances).toHaveLength(2);
  });

  it('sends client messages only while open', () => {
    vi.stubGlobal('WebSocket', FakeWs);
    const conn = connectWs(() => {}, () => {}, 'ws://x/ws');
    const sock = FakeWs.instances.at(-1)!;
    expect(conn.send({ type: 'files:watching', dirs: [], files: [] })).toBe(false);
    sock.readyState = 1;
    sock.onopen?.();
    expect(conn.send({ type: 'files:watching', dirs: ['C:\\R'], files: [] })).toBe(true);
    expect(sock.sent).toEqual([JSON.stringify({ type: 'files:watching', dirs: ['C:\\R'], files: [] })]);
    conn.close();
  });

  it('ignores late events from a socket after close()', () => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeWs);
    const events: unknown[] = [];
    const statuses: string[] = [];
    const conn = connectWs((e) => events.push(e), (s) => statuses.push(s), 'ws://x/ws');
    const old = FakeWs.instances[0];
    old.onopen?.();
    conn.close();
    const statusesBefore = [...statuses];
    old.onmessage?.({ data: '{"type":"telemetry","data":{"cpu":2}}' });
    old.onclose?.();
    old.onopen?.();
    expect(events).toEqual([]);
    expect(statuses).toEqual(statusesBefore);
    vi.advanceTimersByTime(60_000);
    expect(FakeWs.instances).toHaveLength(1);
  });
});
