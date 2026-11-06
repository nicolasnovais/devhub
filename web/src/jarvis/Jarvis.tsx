import { useEffect } from 'react';
import { Icon } from '../apps/icons.tsx';
import { useScene } from '../scene/store.ts';
import { useSettings } from '../settings/store.ts';
import { useJarvis } from './store.ts';

const PULSE_MS = 1200;
const HIDE_MS = 6000;

/** Global F8 push-to-talk and the strip that shows what was heard. */
export function Jarvis() {
  const { status, transcript, message } = useJarvis();
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== 'F8') return;
      e.preventDefault();
      // Capture runs first: without this the terminal also receives the key.
      e.stopPropagation();
      if (!e.repeat) useJarvis.getState().start();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== 'F8') return;
      e.stopPropagation();
      useJarvis.getState().finish();
    };
    addEventListener('keydown', down, true);
    addEventListener('keyup', up, true);
    return () => {
      removeEventListener('keydown', down, true);
      removeEventListener('keyup', up, true);
    };
  }, []);
  useEffect(() => {
    if (status !== 'listening') return;
    useScene.getState().pulse();
    const t = setInterval(() => useScene.getState().pulse(), PULSE_MS);
    return () => clearInterval(t);
  }, [status]);
  useEffect(() => {
    if (status !== 'idle' || !message) return;
    const t = setTimeout(() => useJarvis.setState({ message: null, transcript: '' }), HIDE_MS);
    return () => clearTimeout(t);
  }, [status, message]);
  const text = status === 'listening' ? transcript || 'Ouvindo…' : message ?? (status === 'working' ? 'Trabalhando…' : '');
  if (!text) return null;
  return <div className={`jarvis-strip ${status}`} role="status">{text}</div>;
}

export function MicButton() {
  const enabled = useSettings((s) => s.settings.voiceEnabled);
  const listening = useJarvis((s) => s.status === 'listening');
  if (!enabled) return null;
  return (
    <button className={listening ? 'chip mic on' : 'chip mic'} aria-label={listening ? 'Parar de ouvir' : 'Falar com o Jarvis (segure F8)'} aria-pressed={listening} onClick={() => useJarvis.getState().toggle()}>
      <Icon name="mic" size={15} />
    </button>
  );
}
