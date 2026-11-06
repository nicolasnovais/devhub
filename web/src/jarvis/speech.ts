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

export function speak(text: string, onEnd: () => void): void {
  if (typeof speechSynthesis === 'undefined') return onEnd();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'pt-BR';
  const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('pt'));
  if (voice) u.voice = voice;
  u.onend = () => onEnd();
  u.onerror = () => onEnd();
  speechSynthesis.speak(u);
}

export function silence(): void {
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}
