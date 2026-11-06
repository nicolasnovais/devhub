import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { useSettings } from '../settings/store.ts';
import { playNeural } from './speech.ts';

const SAMPLE = 'Sistemas prontos. Às suas ordens.';

/** The ElevenLabs key and voice. Without a key, the Jarvis uses the browser voice. */
export function VoiceKey() {
  const { settings, update } = useSettings();
  const [configured, setConfigured] = useState(false);
  const [key, setKey] = useState('');
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void api.voiceKey().then((k) => setConfigured(k.configured), (e: Error) => setNote(e.message));
  }, []);
  const save = () => {
    setNote(null);
    void api.voiceSetKey(key).then(() => {
      setConfigured(true);
      setKey('');
    }, (e: Error) => setNote(e.message));
  };
  const remove = () => void api.voiceClearKey().then(() => setConfigured(false), (e: Error) => setNote(e.message));
  const test = () => {
    setNote(null);
    void playNeural(SAMPLE).catch((e: Error) => setNote(e.message));
  };
  return (
    <>
      <label className="field"><span>Chave da ElevenLabs. Fica cifrada neste PC e nunca volta para a tela.</span>
        <input type="password" aria-label="Chave da ElevenLabs" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
      </label>
      <label className="field"><span>Voice ID da ElevenLabs</span>
        <input
          key={settings.voiceId}
          aria-label="Voice ID"
          defaultValue={settings.voiceId}
          onBlur={(e) => {
            const id = e.target.value.trim();
            if (id !== settings.voiceId && /^[A-Za-z0-9]{8,64}$/.test(id)) void update({ voiceId: id });
          }}
        />
      </label>
      <button className="btn" disabled={key.length < 8} onClick={save}>Salvar chave</button>
      {configured && <button className="btn ghost" onClick={test}>Testar voz</button>}
      {configured && <button className="btn ghost" onClick={remove}>Remover chave</button>}
      {note && <p className="git-danger" role="alert">{note}</p>}
      <p className="sub">{configured ? 'Com a chave salva, o texto das respostas vai para a ElevenLabs.' : 'Sem chave, o Jarvis usa a voz do navegador.'}</p>
    </>
  );
}
