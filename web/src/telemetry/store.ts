import { create } from 'zustand';
import type { KeepAwakeState, ProcsSnapshot, Telemetry } from '../../../shared/types.ts';
import type { WsStatus } from '../lib/ws.ts';

type TelemetryState = {
  data: Telemetry | null;
  status: WsStatus;
  everOpen: boolean;
  procs: ProcsSnapshot | null;
  keepAwake: KeepAwakeState | null;
};
export const useTelemetry = create<TelemetryState>(() => ({ data: null, status: 'connecting', everOpen: false, procs: null, keepAwake: null }));
