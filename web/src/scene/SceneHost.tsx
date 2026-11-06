import { useEffect, useRef, useState } from 'react';
import { reducedMotionNow } from '../lib/motion.ts';
import { notify } from '../notify/store.ts';
import { useSettings } from '../settings/store.ts';
import { useWm } from '../wm/store.ts';
import { cameraForIndex } from './camera.ts';
import type { CoreScene } from './CoreScene.ts';
import { decideQuality, IDLE_ECO_MS } from './quality.ts';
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

  // scene lifecycle + quality: settings + visibility + idle + maximized windows
  useEffect(() => {
    if (!webgl.current) {
      useScene.getState().setStatus('fallback');
      setOff(true);
      void notify('warn', '3D indisponível', 'Seu navegador não liberou WebGL. O DEVHUB segue funcionando com fundo estático.');
      return;
    }
    let disposed = false;
    let creating = false;
    let failed = false;
    let lastInput = Date.now();
    const bump = () => { lastInput = Date.now(); };
    const currentQuality = () => {
      const { settings } = useSettings.getState();
      return decideQuality({
        setting: settings.quality,
        probed: settings.probedQuality,
        webgl: true,
        hidden: document.hidden,
        idleMs: Date.now() - lastInput,
        maximized: Object.values(useWm.getState().wins).some((w) => w.state === 'maximized'),
      });
    };
    const create = () => {
      if (failed || creating || scene.current) return;
      creating = true;
      const fail = (err: unknown) => {
        creating = false;
        failed = true;
        try { scene.current?.dispose(); } catch { /* already broken */ }
        scene.current = null;
        if (disposed) return;
        useScene.getState().setStatus('fallback');
        setOff(true);
        void notify('warn', '3D indisponível', `Não consegui iniciar o núcleo 3D (${err instanceof Error ? err.message : String(err)}). O DEVHUB segue com fundo estático.`);
      };
      void import('./CoreScene.ts')
        .then(({ CoreScene }) => {
          if (disposed || !canvas.current || currentQuality().level === 'off') {
            creating = false;
            return;
          }
          const s = new CoreScene(canvas.current);
          s.setStage(useScene.getState().stage);
          scene.current = s;
          s.setReducedMotion(reducedMotionNow());
          s.setCamera(cameraForIndex(useScene.getState().cameraIndex));
          // Ready once constructed: a hidden/occluded window keeps the scene paused and would never draw a first frame.
          useScene.getState().setStatus('ready');
          apply();
        })
        .catch(fail);
    };
    const apply = () => {
      const out = currentQuality();
      setOff(out.level === 'off' || failed);
      if (out.level === 'off' && useScene.getState().status === 'loading') useScene.getState().setStatus('fallback');
      if (out.level !== 'off') create();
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
      const wasIdle = Date.now() - lastInput > IDLE_ECO_MS;
      bump();
      if (wasIdle) apply();
    };
    const onResize = () => scene.current?.resize(innerWidth, innerHeight);
    apply();
    const unsubSettings = useSettings.subscribe(apply);
    const unsubWm = useWm.subscribe(apply);
    const unsubScene = useScene.subscribe((st, prev) => { if (st.status !== prev.status) apply(); });
    document.addEventListener('visibilitychange', apply);
    addEventListener('pointermove', onInput);
    addEventListener('keydown', onInput);
    addEventListener('resize', onResize);
    const idleTimer = setInterval(apply, 5000);
    return () => {
      disposed = true;
      unsubSettings();
      unsubWm();
      unsubScene();
      document.removeEventListener('visibilitychange', apply);
      removeEventListener('pointermove', onInput);
      removeEventListener('keydown', onInput);
      removeEventListener('resize', onResize);
      clearInterval(idleTimer);
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  // camera + pulses
  useEffect(
    () =>
      useScene.subscribe((st, prev) => {
        if (st.cameraIndex !== prev.cameraIndex) scene.current?.setCamera(cameraForIndex(st.cameraIndex));
        if (st.pulses !== prev.pulses) scene.current?.pulse();
        if (st.rankUps !== prev.rankUps) scene.current?.rankUp(st.stage);
        else if (st.stage !== prev.stage) scene.current?.setStage(st.stage);
      }),
    [],
  );

  // first-run fps probe for auto mode; a discarded sample retries when the page is visible again
  useEffect(() => {
    let running = false;
    const run = async () => {
      if (running || useScene.getState().status !== 'ready') return;
      running = true;
      try {
        const { settings, update } = useSettings.getState();
        if (settings.quality !== 'auto' || settings.probedQuality !== null || !scene.current) return;
        const fps = await scene.current.measureFps(3000);
        if (fps === null) return;
        const probed = fps < 40 ? 'eco' : 'full';
        await update({ probedQuality: probed });
        if (probed === 'eco') await notify('info', '3D em modo eco', `Medi ${Math.round(fps)} fps e reduzi os efeitos. Dá pra mudar em Configurações.`);
      } catch {
        /* probe is best-effort */
      } finally {
        running = false;
      }
    };
    const unsub = useScene.subscribe((st, prev) => {
      if (st.status === 'ready' && prev.status !== 'ready') void run();
    });
    const onVisible = () => { if (!document.hidden) void run(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return (
    <div className="scene">
      <canvas ref={canvas} className="scene-canvas" style={{ visibility: off ? 'hidden' : 'visible' }} />
      {off && <div className="scene-fallback" aria-hidden="true" />}
      <div className="scene-vignette" aria-hidden="true" />
    </div>
  );
}
