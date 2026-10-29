import { useEffect, useRef, useState } from 'react';
import { reducedMotionNow } from '../lib/motion.ts';
import { notify } from '../notify/store.ts';
import { useSettings } from '../settings/store.ts';
import { useWm } from '../wm/store.ts';
import { cameraForIndex } from './camera.ts';
import type { CoreScene } from './CoreScene.ts';
import { decideQuality } from './quality.ts';
import { useScene } from './store.ts';

const hasWebGL = () => {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
};

export function SceneHost() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<CoreScene | null>(null);
  const [off, setOff] = useState(false);
  const webgl = useRef(hasWebGL());

  // create the scene once
  useEffect(() => {
    if (!webgl.current) {
      useScene.getState().setStatus('fallback');
      setOff(true);
      void notify('warn', '3D indisponível', 'Seu navegador não liberou WebGL. O DEVHUB segue funcionando com fundo estático.');
      return;
    }
    let disposed = false;
    void import('./CoreScene.ts').then(({ CoreScene }) => {
      if (disposed || !canvas.current) return;
      const s = new CoreScene(canvas.current);
      scene.current = s;
      s.setReducedMotion(reducedMotionNow());
      s.onFirstFrame(() => useScene.getState().setStatus('ready'));
    });
    const onResize = () => scene.current?.resize(innerWidth, innerHeight);
    addEventListener('resize', onResize);
    return () => {
      disposed = true;
      removeEventListener('resize', onResize);
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  // quality: settings + visibility + idle + maximized windows
  useEffect(() => {
    if (!webgl.current) return;
    let lastInput = Date.now();
    const bump = () => { lastInput = Date.now(); };
    const apply = () => {
      const { settings } = useSettings.getState();
      const wm = useWm.getState();
      const out = decideQuality({
        setting: settings.quality,
        probed: settings.probedQuality,
        webgl: true,
        hidden: document.hidden,
        idleMs: Date.now() - lastInput,
        maximized: Object.values(wm.wins).some((w) => w.state === 'maximized'),
      });
      setOff(out.level === 'off');
      if (out.level === 'off' && useScene.getState().status === 'loading') useScene.getState().setStatus('fallback');
      const s = scene.current;
      if (!s) return;
      s.setReducedMotion(reducedMotionNow());
      s.setPaused(out.paused || out.level === 'off');
      if (out.level !== 'off') {
        s.setLevel(out.level);
        s.setFps(out.fps);
      }
    };
    const onInput = () => {
      const wasIdle = Date.now() - lastInput > 120_000;
      bump();
      if (wasIdle) apply();
    };
    apply();
    const unsubSettings = useSettings.subscribe(apply);
    const unsubWm = useWm.subscribe(apply);
    const unsubScene = useScene.subscribe((st, prev) => { if (st.status !== prev.status) apply(); });
    document.addEventListener('visibilitychange', apply);
    addEventListener('pointermove', onInput);
    addEventListener('keydown', onInput);
    const idleTimer = setInterval(apply, 5000);
    return () => {
      unsubSettings();
      unsubWm();
      unsubScene();
      document.removeEventListener('visibilitychange', apply);
      removeEventListener('pointermove', onInput);
      removeEventListener('keydown', onInput);
      clearInterval(idleTimer);
    };
  }, []);

  // camera + pulses
  useEffect(
    () =>
      useScene.subscribe((st, prev) => {
        if (st.cameraIndex !== prev.cameraIndex) scene.current?.setCamera(cameraForIndex(st.cameraIndex));
        if (st.pulses !== prev.pulses) scene.current?.pulse();
      }),
    [],
  );

  // first-run fps probe for auto mode
  useEffect(
    () =>
      useScene.subscribe(async (st, prev) => {
        if (st.status !== 'ready' || prev.status === 'ready') return;
        const { settings, update } = useSettings.getState();
        if (settings.quality !== 'auto' || settings.probedQuality !== null || !scene.current) return;
        const fps = await scene.current.measureFps(3000);
        const probed = fps < 40 ? 'eco' : 'full';
        await update({ probedQuality: probed });
        if (probed === 'eco') await notify('info', '3D em modo eco', `Medi ${Math.round(fps)} fps e reduzi os efeitos. Dá pra mudar em Configurações.`);
      }),
    [],
  );

  return (
    <div className="scene">
      <canvas ref={canvas} className="scene-canvas" style={{ visibility: off ? 'hidden' : 'visible' }} />
      {off && <div className="scene-fallback" aria-hidden="true" />}
      <div className="scene-vignette" aria-hidden="true" />
    </div>
  );
}
