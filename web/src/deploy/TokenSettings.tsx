import { useEffect, useState } from 'react';
import type { TokenInfo } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';

export function TokenSettings() {
  const [info, setInfo] = useState<TokenInfo | null>(null);
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.deployToken().then(setInfo, (e: Error) => setError(e.message));
  }, []);
  const save = () => {
    setError(null);
    void api.deploySetToken(token).then((i) => {
      setInfo(i);
      setToken('');
    }, (e: Error) => setError(e.message));
  };
  const remove = () => void api.deployClearToken().then(() => setInfo({ configured: false, user: null, error: null, invalid: false }), (e: Error) => setError(e.message));
  return (
    <section>
      <h3>Deploy</h3>
      {info?.user && <p className="sub">Conectado como {info.user}.</p>}
      {info?.error && <p className="git-danger">{info.error}</p>}
      {error && <p className="git-danger">{error}</p>}
      <label className="field"><span>Token da Vercel. Fica cifrado neste PC e nunca volta para a tela.</span>
        <input type="password" aria-label="Token da Vercel" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
      </label>
      <button className="btn" disabled={token.length < 8} onClick={save}>Salvar token</button>
      {info?.configured && <button className="btn ghost" onClick={remove}>Remover token</button>}
    </section>
  );
}
