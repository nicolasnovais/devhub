import { create } from 'zustand';
import type { PtySessionInfo } from '../../../shared/types.ts';

export const usePty = create<{ sessions: PtySessionInfo[] }>(() => ({ sessions: [] }));
