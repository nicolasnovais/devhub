import { useCallback, useEffect, useState } from 'react';
import { Boot } from './boot/Boot.tsx';
import { startLive } from './lib/live.ts';
import { notify } from './notify/store.ts';
import { SceneHost } from './scene/SceneHost.tsx';
import { Shell } from './shell/Shell.tsx';
import { initPersistence } from './workspaces/store.ts';

export function App() {
  const [phase, setPhase] = useState<'boot' | 'desktop'>('boot');
  const done = useCallback(() => setPhase('desktop'), []);

  useEffect(() => {
    const stopLive = startLive();
    const stopPersist = initPersistence((e) => void notify('error', 'Falha ao salvar o espaço', e instanceof Error ? e.message : String(e)));
    return () => {
      stopLive();
      stopPersist();
    };
  }, []);

  return (
    <>
      <SceneHost />
      {phase === 'desktop' && <Shell />}
      {phase === 'boot' && <Boot onDone={done} />}
    </>
  );
}
