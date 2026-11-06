import { api } from '../lib/api.ts';

export type Recognizer = { start(): void; stop(): void };
export type RecognizerHandlers = { onText(text: string): void; onEnd(): void; onError(code: string): void };

type SpeechResultEvent = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type SpeechApi = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void; stop(): void;
};
type SpeechWindow = { SpeechRecognition?: new () => SpeechApi; webkitSpeechRecognition?: new () => SpeechApi };

/** Null when the browser has no speech recognition. */
export function createRecognizer(h: RecognizerHandlers): Recognizer | null {
  const w = window as unknown as SpeechWindow;
  const Api = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Api) return null;
  const r = new Api();
  r.lang = 'pt-BR';
  r.continuous = true;
  r.interimResults = true;
  r.onresult = (e) => h.onText(Array.from(e.results).map((x) => x[0].transcript).join(' ').trim());
  r.onerror = (e) => h.onError(e.error);
  r.onend = () => h.onEnd();
  return { start: () => r.start(), stop: () => r.stop() };
}

type Turn = { abort: AbortController; stop(): void };
let turn: Turn | null = null;

function browserVoice(text: string, onEnd: () => void): void {
  if (typeof speechSynthesis === 'undefined') return onEnd();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'pt-BR';
  const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('pt'));
  if (voice) u.voice = voice;
  u.onend = () => onEnd();
  u.onerror = () => onEnd();
  speechSynthesis.speak(u);
}

function play(blob: Blob, onEnd: () => void): () => void {
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  const done = () => {
    audio.onended = null;
    audio.onerror = null;
    URL.revokeObjectURL(url);
    onEnd();
  };
  audio.onended = done;
  audio.onerror = done;
  void audio.play().catch(done);
  return () => {
    audio.pause();
    done();
  };
}

/** Says the text with the neural voice. Rejects with the reason, so Settings can show it. */
export async function playNeural(text: string): Promise<void> {
  const blob = await api.voiceSpeak(text);
  await new Promise<void>((done) => { play(blob, done); });
}

/** The neural voice when the server has a key; otherwise, or on any failure, the browser voice. */
export function speak(text: string, onEnd: () => void): void {
  silence();
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    if (turn === mine) turn = null;
    onEnd();
  };
  const mine: Turn = { abort: new AbortController(), stop: end };
  turn = mine;
  api.voiceSpeak(text, mine.abort.signal).then((blob) => {
    if (!ended) mine.stop = play(blob, end);
  }, () => {
    if (!ended) browserVoice(text, end);
  });
}

export function silence(): void {
  const t = turn;
  turn = null;
  t?.abort.abort();
  t?.stop();
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}
