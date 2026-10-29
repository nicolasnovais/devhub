import { useEffect, useState } from 'react';
import type { SystemInfo } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';

const dur = (s: number) => `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}min`;

export function AboutApp() {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.system().then(setInfo, (e: Error) => setError(e.message));
  }, []);

  return (
    <div className="app about">
      <div className="about-head">
        <svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">
          <polygon points="32,3 58,18 58,46 32,61 6,46 6,18" fill="none" stroke="var(--y)" strokeWidth="3" />
          <text x="32" y="39" textAnchor="middle" fill="var(--y)" fontFamily="Chakra Petch" fontWeight="700" fontSize="20">DH</text>
        </svg>
        <div>
          <h2>DEVHUB OS</h2>
          <p className="sub">Estação de comando local do Nicolas</p>
        </div>
      </div>
      {error && <p className="bad">Não consegui ler as informações: {error}</p>}
      {info && (
        <dl className="kv">
          <dt>Versão</dt><dd>{info.version}</dd>
          <dt>Servidor no ar há</dt><dd>{dur(info.uptime)}</dd>
          <dt>Pasta de dados</dt><dd>{info.dataDir}</dd>
          <dt>Iniciar com o Windows</dt>
          <dd className={info.autostart ? 'ok' : 'warn'}>{info.autostart ? 'Instalado' : 'Não instalado · rode npm run autostart:install'}</dd>
        </dl>
      )}
    </div>
  );
}
