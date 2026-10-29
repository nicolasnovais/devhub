import { useFx } from './fx.ts';

export function Sweep() {
  const key = useFx((s) => s.sweepKey);
  return key > 0 ? <div key={key} className="sweep run" aria-hidden="true" /> : null;
}
