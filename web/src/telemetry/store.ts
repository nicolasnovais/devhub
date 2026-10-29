import { create } from 'zustand';
import type { Telemetry } from '../../../shared/types.ts';
import type { WsStatus } from '../lib/ws.ts';

type TelemetryState = { data: Telemetry | null; status: WsStatus; everOpen: boolean };
export const useTelemetry = create<TelemetryState>(() => ({ data: null, status: 'connecting', everOpen: false }));
