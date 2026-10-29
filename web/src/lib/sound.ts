import { useSettings } from '../settings/store.ts';

export type SoundName = 'boot' | 'open' | 'close' | 'toast' | 'whoosh';
let ctx: AudioContext | null = null;

function tone(c: AudioContext, out: GainNode, freq: number, start: number, dur: number, type: OscillatorType = 'sine', freqEnd?: number) {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, c.currentTime + start);
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, c.currentTime + start + dur);
  g.gain.setValueAtTime(0.0001, c.currentTime + start);
  g.gain.exponentialRampToValueAtTime(1, c.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  osc.connect(g).connect(out);
  osc.start(c.currentTime + start);
  osc.stop(c.currentTime + start + dur + 0.02);
}

function whoosh(c: AudioContext, out: GainNode) {
  const len = Math.floor(c.sampleRate * 0.4);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 2;
  filter.frequency.setValueAtTime(300, c.currentTime);
  filter.frequency.exponentialRampToValueAtTime(3000, c.currentTime + 0.35);
  src.buffer = buf;
  src.connect(filter).connect(out);
  src.start();
}

export function playSound(name: SoundName): void {
  const { sound, volume } = useSettings.getState().settings;
  if (!sound || volume <= 0 || typeof AudioContext === 'undefined') return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const c = ctx;
    const out = c.createGain();
    out.gain.value = volume * 0.25;
    out.connect(c.destination);
    if (name === 'boot') [220, 330, 440, 660].forEach((f, i) => tone(c, out, f, i * 0.07, 0.9));
    if (name === 'open') tone(c, out, 880, 0, 0.07, 'triangle', 1320);
    if (name === 'close') tone(c, out, 660, 0, 0.07, 'triangle', 440);
    if (name === 'toast') { tone(c, out, 1046, 0, 0.12); tone(c, out, 1318, 0.08, 0.14); }
    if (name === 'whoosh') whoosh(c, out);
  } catch {
    // audio is optional
  }
}
