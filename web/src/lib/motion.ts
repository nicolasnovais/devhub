import { useEffect, useState } from 'react';
import { useSettings } from '../settings/store.ts';

const query = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null);

export function reducedMotionNow(): boolean {
  const pref = useSettings.getState().settings.reduceMotion;
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  return query()?.matches ?? false;
}

export function useReducedMotion(): boolean {
  const pref = useSettings((s) => s.settings.reduceMotion);
  const [system, setSystem] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const mq = query();
    if (!mq) return;
    const on = () => setSystem(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return pref === 'on' || (pref === 'system' && system);
}
