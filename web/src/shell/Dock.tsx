import { usePalette } from '../actions/CommandPalette.tsx';
import { Icon } from '../apps/icons.tsx';
import { APPS } from '../apps/registry.tsx';
import { useWm } from '../wm/store.ts';
import { openApp } from './transitions.ts';

export function Dock() {
  const wins = useWm((s) => s.wins);
  const focused = useWm((s) => s.focused);
  const running = new Set(Object.values(wins).map((w) => w.appId));
  const focusedApp = focused ? wins[focused]?.appId : null;

  return (
    <nav className="dock" aria-label="Dock">
      {APPS.map((a) => (
        <button
          key={a.id}
          aria-label={a.title}
          className={`${running.has(a.id) ? 'running' : ''} ${focusedApp === a.id ? 'act' : ''} ${a.stage !== 'E1' ? 'future' : ''}`}
          onClick={() => openApp(a.id)}
        >
          <Icon name={a.icon} size={21} />
          {a.stage !== 'E1' && <span className="stage">{a.stage}</span>}
          <span className="tip">{a.title}{a.stage !== 'E1' ? ` · chega na ${a.stage}` : ''}</span>
        </button>
      ))}
      <hr />
      <button aria-label="Comandos" onClick={() => usePalette.getState().toggle()}>
        <Icon name="search" size={20} />
        <span className="tip">Comandos · Ctrl K</span>
      </button>
    </nav>
  );
}
