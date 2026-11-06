import { useEffect, useState } from 'react';
import { usePalette } from '../actions/CommandPalette.tsx';
import { Icon } from '../apps/icons.tsx';
import { MicButton } from '../jarvis/Jarvis.tsx';
import { LevelChip } from '../profile/LevelChip.tsx';
import { useNotify } from '../notify/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { WorkspaceTabs } from '../workspaces/WorkspaceTabs.tsx';
import { KeepAwakeChip } from './KeepAwakeChip.tsx';
import { openApp } from './transitions.ts';

const gb = (b: number) => (b / 1024 ** 3).toFixed(1);

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);
  return <b>{now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b>;
}

export function Topbar() {
  const { data, status } = useTelemetry();
  const unread = useNotify((s) => s.items.filter((n) => !n.read).length);
  const live = status === 'open' && data;
  const ramPct = live ? (data.ramUsed / data.ramTotal) * 100 : 0;

  return (
    <header className="topbar">
      <div className="brand" aria-label="DEVHUB OS">
        <svg viewBox="0 0 64 64" width="26" height="26" aria-hidden="true"><polygon points="32,3 58,18 58,46 32,61 6,46 6,18" fill="none" stroke="var(--y)" strokeWidth="5" /></svg>
        <span>DEVHUB</span>
      </div>
      <WorkspaceTabs />
      <button className="search" onClick={() => usePalette.getState().setOpen(true)}>
        <Icon name="search" size={15} />
        Buscar ou executar um comando…
        <kbd>Ctrl K</kbd>
      </button>
      <div className="chips">
        <div className="chip" title="Uso de CPU">CPU <i className="mini"><i style={{ width: `${live ? data.cpu : 0}%` }} /></i><b>{live ? `${data.cpu}%` : '--'}</b></div>
        <div className="chip" title="Memória em uso">RAM <i className="mini y"><i style={{ width: `${ramPct}%` }} /></i><b>{live ? `${gb(data.ramUsed)}G` : '--'}</b></div>
        <LevelChip />
        <MicButton />
        <KeepAwakeChip />
        <button className="chip bell" aria-label={`Notificações (${unread} não lidas)`} onClick={() => openApp('notifications')}>
          <Icon name="bell" size={15} />
          {unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
        </button>
        <div className="chip"><Clock /></div>
      </div>
    </header>
  );
}
