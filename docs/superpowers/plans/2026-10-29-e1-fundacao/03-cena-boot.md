# Part 3 — Cena 3D + Boot (Tasks 15–17)

Read `00-index.md` (Global Constraints) first.

---

### Task 15: Lógica de qualidade + câmera

**Files:**
- Create: `web/src/scene/quality.ts`, `web/src/scene/camera.ts`
- Test: `tests/unit/web/quality.test.ts`

**Interfaces:**
- Produces:
  - `Level = 'full' | 'eco' | 'off'`
  - `QualityInput = { setting: Quality; probed: 'full' | 'eco' | null; webgl: boolean; hidden: boolean; idleMs: number; maximized: boolean }`
  - `QualityOut = { level: Level; fps: number; paused: boolean }`
  - `IDLE_ECO_MS = 120_000`
  - `decideQuality(i: QualityInput): QualityOut`
  - `CamPreset = { pos: [number, number, number]; look: [number, number, number] }`
  - `BOOT_CAMERA: CamPreset`, `cameraForIndex(i: number): CamPreset`

- [ ] **Step 1: Write the failing test `tests/unit/web/quality.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { BOOT_CAMERA, cameraForIndex } from '../../../web/src/scene/camera.ts';
import { decideQuality, IDLE_ECO_MS, type QualityInput } from '../../../web/src/scene/quality.ts';

const base: QualityInput = { setting: 'auto', probed: null, webgl: true, hidden: false, idleMs: 0, maximized: false };

describe('decideQuality', () => {
  it('turns off without WebGL or when the setting is off', () => {
    expect(decideQuality({ ...base, webgl: false })).toEqual({ level: 'off', fps: 0, paused: true });
    expect(decideQuality({ ...base, setting: 'off' })).toEqual({ level: 'off', fps: 0, paused: true });
  });
  it('pauses whenever the page is hidden', () => {
    expect(decideQuality({ ...base, setting: 'full', hidden: true }).paused).toBe(true);
  });
  it('auto uses the probe result, defaulting to full', () => {
    expect(decideQuality(base)).toEqual({ level: 'full', fps: 60, paused: false });
    expect(decideQuality({ ...base, probed: 'eco' })).toEqual({ level: 'eco', fps: 30, paused: false });
  });
  it('auto drops to eco when idle and caps fps when a window is maximized', () => {
    expect(decideQuality({ ...base, idleMs: IDLE_ECO_MS }).level).toBe('eco');
    expect(decideQuality({ ...base, maximized: true }).fps).toBe(15);
  });
  it('manual settings ignore idle and maximize', () => {
    expect(decideQuality({ ...base, setting: 'full', idleMs: IDLE_ECO_MS * 2, maximized: true })).toEqual({ level: 'full', fps: 60, paused: false });
    expect(decideQuality({ ...base, setting: 'eco' })).toEqual({ level: 'eco', fps: 30, paused: false });
  });
});

describe('cameraForIndex', () => {
  it('starts in front of the core and wraps every 6 workspaces', () => {
    const c0 = cameraForIndex(0);
    expect(c0.pos[0]).toBeCloseTo(0);
    expect(c0.pos[2]).toBeCloseTo(10);
    expect(cameraForIndex(6)).toEqual(c0);
  });
  it('gives each of the first 6 workspaces its own angle', () => {
    const keys = new Set([0, 1, 2, 3, 4, 5].map((i) => cameraForIndex(i).pos.map((n) => n.toFixed(2)).join()));
    expect(keys.size).toBe(6);
  });
  it('treats negative indexes as the boot camera', () => {
    expect(cameraForIndex(-1)).toEqual(BOOT_CAMERA);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/web/quality.test.ts`
Expected: FAIL, the modules are missing.

- [ ] **Step 3: Implement `web/src/scene/quality.ts`**

```ts
import type { Quality } from '../../../shared/types.ts';

export type Level = 'full' | 'eco' | 'off';
export type QualityInput = { setting: Quality; probed: 'full' | 'eco' | null; webgl: boolean; hidden: boolean; idleMs: number; maximized: boolean };
export type QualityOut = { level: Level; fps: number; paused: boolean };

export const IDLE_ECO_MS = 120_000;

export function decideQuality(i: QualityInput): QualityOut {
  if (!i.webgl || i.setting === 'off') return { level: 'off', fps: 0, paused: true };
  const auto = i.setting === 'auto';
  let level: Level = auto ? (i.probed ?? 'full') : i.setting;
  if (auto && i.idleMs >= IDLE_ECO_MS) level = 'eco';
  let fps = level === 'eco' ? 30 : 60;
  if (auto && i.maximized) fps = 15;
  return { level, fps, paused: i.hidden };
}
```

- [ ] **Step 4: Implement `web/src/scene/camera.ts`**

```ts
export type CamPreset = { pos: [number, number, number]; look: [number, number, number] };

export const BOOT_CAMERA: CamPreset = { pos: [0, 7, 32], look: [0, 0, 0] };

const RADIUS = 10;
const ANGLES = [0, -0.6, 0.6, -1.1, 1.1, 2.6];
const HEIGHTS = [1.4, 2.4, 2.0, 3.2, 1.0, 1.8];

export function cameraForIndex(i: number): CamPreset {
  if (i < 0) return BOOT_CAMERA;
  const k = i % ANGLES.length;
  const a = ANGLES[k];
  return { pos: [Math.sin(a) * RADIUS, HEIGHTS[k], Math.cos(a) * RADIUS], look: [0, -0.2, 0] };
}
```

- [ ] **Step 5: Run it to verify it passes**

Run: `npx vitest run tests/unit/web/quality.test.ts`
Expected: PASS (8 tests).

- [ ] **Step 6: Commit**

```bash
git add web tests
git commit -m "feat(scene): quality decision and camera presets"
```

---

### Task 16: Cena 3D

**Files:**
- Create: `web/src/scene/CoreScene.ts`, `web/src/scene/SceneHost.tsx`
- Modify: `web/src/styles.css` (append the scene styles)

**Interfaces:**
- Consumes: `decideQuality` and `cameraForIndex` (Task 15), `useScene`, `useSettings` and `notify` (Task 12), `useWm` (Task 9) and `reducedMotionNow` (Task 12).
- Produces:
  - `class CoreScene` with `constructor(canvas)`, `setLevel(level: 'full' | 'eco')`, `setFps(fps)`, `setPaused(p)`, `setCamera(p: CamPreset)`, `setReducedMotion(r)`, `pulse()`, `measureFps(ms): Promise<number>`, `resize(w, h)`, `onFirstFrame(cb)` and `dispose()`
  - `<SceneHost />`. It sets `useScene.status` to `'ready'` after the first rendered frame, or to `'fallback'` when WebGL is missing or the quality is off.

The 3D content is a port of the approved mockup (`.superpowers/brainstorm/*/content/devhub-os.html`). The scene code is not unit-tested. The boot check, the e2e smoke test and the manual checklist verify it.

- [ ] **Step 1: Implement `web/src/scene/CoreScene.ts`**

```ts
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { FilmPass } from 'three/addons/postprocessing/FilmPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BOOT_CAMERA, type CamPreset } from './camera.ts';

const YEL = new THREE.Color(0xfcee0a);
const CYAN = new THREE.Color(0x00e5f5);
const RED = new THREE.Color(0xff003c);
const GLYPHS = 'ｦｱｳｴｵｶｷｹｺｻｼｽｾｿﾀﾂﾃﾅﾆﾇﾈﾊﾋﾎﾏﾐﾑﾒﾓﾔﾕﾗﾘﾜ0123456789:.=*+-<>';

const metal = (color: number, roughness = 0.28) =>
  new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness, clearcoat: 0.4, clearcoatRoughness: 0.3 });
const emissive = (c: THREE.Color, k = 2) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: c, emissiveIntensity: k });

type Rain = { mesh: THREE.Mesh; step: () => void };

export class CoreScene {
  #renderer: THREE.WebGLRenderer;
  #scene = new THREE.Scene();
  #camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  #composer: EffectComposer;
  #bloom: UnrealBloomPass;
  #film: FilmPass;
  #mirror: Reflector;
  #tint: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  #key: THREE.SpotLight;
  #coreLight: THREE.PointLight;
  #rings: THREE.Group[] = [];
  #sphere = new THREE.Group();
  #lit: THREE.InstancedMesh;
  #modules: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>[] = [];
  #rains: Rain[] = [];
  #clock = new THREE.Clock();
  #raf = 0;
  #fps = 60;
  #lastRender = 0;
  #paused = false;
  #reduced = false;
  #pulse = 0;
  #rainAcc = 0;
  #frames = 0;
  #firstFrame: (() => void) | null = null;
  #camPos = new THREE.Vector3(...BOOT_CAMERA.pos);
  #camLook = new THREE.Vector3(...BOOT_CAMERA.look);
  #curLook = new THREE.Vector3(...BOOT_CAMERA.look);
  #camSpeed = 0.02;
  #mouse = { x: 0, y: 0 };
  #tmp = new THREE.Vector3();
  #col = new THREE.Color();
  #onMouse = (e: PointerEvent) => {
    this.#mouse.x = e.clientX / innerWidth - 0.5;
    this.#mouse.y = e.clientY / innerHeight - 0.5;
  };

  constructor(canvas: HTMLCanvasElement) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.9;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.#renderer = r;

    const s = this.#scene;
    s.background = new THREE.Color(0x07020a);
    s.fog = new THREE.Fog(0x07020a, 12, 34);
    s.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    s.environmentIntensity = 0.35;
    this.#camera.position.copy(this.#camPos);

    s.add(new THREE.AmbientLight(0x201018, 0.5));
    this.#key = new THREE.SpotLight(0xfff0e0, 60, 30, 0.45, 0.6, 1.6);
    this.#key.position.set(3, 9, 5);
    this.#key.castShadow = true;
    this.#key.shadow.mapSize.set(2048, 2048);
    this.#key.shadow.bias = -0.0004;
    s.add(this.#key);
    const rim = new THREE.DirectionalLight(0x00e5f5, 0.6);
    rim.position.set(-6, 3, -6);
    s.add(rim);
    this.#coreLight = new THREE.PointLight(0xffc400, 6, 8, 2);
    this.#coreLight.position.set(0, 0.25, 0);
    s.add(this.#coreLight);

    this.#mirror = new Reflector(new THREE.PlaneGeometry(60, 60), { textureWidth: 1024, textureHeight: 1024, color: 0x2a1a20 });
    this.#mirror.rotation.x = -Math.PI / 2;
    this.#mirror.position.y = -2.2;
    s.add(this.#mirror);
    this.#tint = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x060205, roughness: 0.9, transparent: true, opacity: 0.82 }));
    this.#tint.rotation.x = -Math.PI / 2;
    this.#tint.position.y = -2.19;
    this.#tint.receiveShadow = true;
    s.add(this.#tint);
    const grid = new THREE.GridHelper(60, 120, 0x6a0018, 0x26000b);
    grid.position.y = -2.18;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.35;
    s.add(grid);

    this.#buildCore();
    this.#lit = this.#buildCells();
    this.#buildModules();
    this.#rains = [this.#rainLayer(1024, 512, 16, -6, 0.25, 14), this.#rainLayer(1024, 512, 13, -14, 0.16, 20), this.#rainLayer(768, 384, 11, -22, 0.1, 30)];
    for (let k = 0; k < 40; k++) this.#rains.forEach((rn) => rn.step());

    this.#composer = new EffectComposer(r);
    this.#composer.addPass(new RenderPass(s, this.#camera));
    this.#bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.4, 0.8);
    this.#composer.addPass(this.#bloom);
    this.#film = new FilmPass(0.2, false);
    this.#composer.addPass(this.#film);
    this.#composer.addPass(new OutputPass());

    addEventListener('pointermove', this.#onMouse);
    this.resize(innerWidth, innerHeight);
    this.#loop();
  }

  #buildCore() {
    const s = this.#scene;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.95, 0.35, 64), metal(0x332c2f, 0.45));
    base.position.y = -2.0;
    base.castShadow = base.receiveShadow = true;
    s.add(base);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.7, 0.12, 64), metal(0x4e4649, 0.3));
    top.position.y = -1.78;
    s.add(top);
    const strip = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.012, 8, 128), emissive(YEL, 1.6));
    strip.rotation.x = Math.PI / 2;
    strip.position.y = -1.72;
    s.add(strip);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const strut = new THREE.Mesh(new RoundedBoxGeometry(0.12, 1.4, 0.22, 3, 0.03), metal(0x423a3d, 0.35));
      strut.position.set(Math.cos(a) * 1.3, -1.1, Math.sin(a) * 1.3);
      strut.rotation.y = -a;
      strut.castShadow = true;
      s.add(strut);
    }
    const gyro = new THREE.Group();
    gyro.position.y = 0.25;
    s.add(gyro);
    [1.45, 1.75, 2.05].forEach((radius, i) => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.055 + i * 0.01, 24, 160), metal(0x8a8285, 0.22));
      ring.castShadow = true;
      g.add(ring);
      for (let k = 0; k < 6; k++) {
        const seam = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.062 + i * 0.01, 6, 24, Math.PI / 9), emissive(YEL, 1.3));
        seam.rotation.z = (k / 6) * Math.PI * 2;
        seam.scale.z = 0.4;
        g.add(seam);
      }
      for (let k = 0; k < 4; k++) {
        const knuckle = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.16, 0.16, 2, 0.03), metal(0xa69ea1, 0.18));
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        knuckle.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
        g.add(knuckle);
      }
      g.rotation.x = i * 0.9;
      g.userData.speed = [0.3, -0.2, 0.14][i];
      gyro.add(g);
      this.#rings.push(g);
    });
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(1.18, 64, 64),
      new THREE.MeshPhysicalMaterial({ roughness: 0.06, transmission: 1, thickness: 0.4, ior: 1.45, transparent: true, opacity: 0.9 }),
    );
    glass.position.y = 0.25;
    s.add(glass);
  }

  #buildCells(): THREE.InstancedMesh {
    const CELLS = 900;
    const LIT = 160;
    const cells = new THREE.InstancedMesh(new THREE.BoxGeometry(0.075, 0.075, 0.075), metal(0x5d5558, 0.35), CELLS);
    const lit = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), LIT);
    const dummy = new THREE.Object3D();
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < CELLS; i++) {
      const y = 1 - (i / (CELLS - 1)) * 2;
      const rad = Math.sqrt(1 - y * y);
      const th = i * 2.399963;
      const p = new THREE.Vector3(Math.cos(th) * rad, y, Math.sin(th) * rad).multiplyScalar(0.95);
      pts.push(p);
      dummy.position.copy(p);
      dummy.lookAt(0, 0, 0);
      dummy.updateMatrix();
      cells.setMatrixAt(i, dummy.matrix);
    }
    for (let i = 0; i < LIT; i++) {
      dummy.position.copy(pts[(Math.random() * CELLS) | 0]).multiplyScalar(1.025);
      dummy.lookAt(0, 0, 0);
      dummy.updateMatrix();
      lit.setMatrixAt(i, dummy.matrix);
      lit.setColorAt(i, this.#col.copy(i % 4 ? CYAN : RED).multiplyScalar(Math.random()));
    }
    cells.castShadow = true;
    this.#sphere.position.y = 0.25;
    this.#sphere.add(cells, lit);
    this.#scene.add(this.#sphere);
    return lit;
  }

  #buildModules() {
    [true, false, false, false].forEach((on, i) => {
      const g = new THREE.Group();
      const box = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.42, 0.42, 4, 0.05), metal(0x443d40, 0.3));
      box.castShadow = true;
      g.add(box);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.06), emissive(on ? CYAN : RED, on ? 2 : 1));
      face.position.z = 0.212;
      face.userData.on = on;
      g.add(face);
      const a = -Math.PI * 0.75 + i * Math.PI * 0.5;
      g.position.set(Math.cos(a) * 3.4, -1.45, Math.sin(a) * 3.4);
      g.lookAt(0, -1.45, 0);
      g.rotateY(Math.PI);
      this.#scene.add(g);
      this.#modules.push(face);
    });
  }

  #rainLayer(w: number, h: number, size: number, z: number, opacity: number, scale: number): Rain {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.font = `${size}px monospace`;
    const cols = Math.floor(w / size);
    const drops = Array.from({ length: cols }, () => (Math.random() * h) / size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry((scale * w) / h, scale),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, toneMapped: false, fog: false }),
    );
    mesh.position.set(0, 2, z);
    this.#scene.add(mesh);
    const glyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];
    return {
      mesh,
      step: () => {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0,0,0,.08)';
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < cols; i++) {
          const y = drops[i] * size;
          ctx.fillStyle = '#9ff8ff';
          ctx.fillText(glyph(), i * size, y);
          ctx.fillStyle = '#ff003c';
          ctx.fillText(glyph(), i * size, y - size);
          if (y > h && Math.random() > 0.975) drops[i] = 0;
          drops[i] += 1;
        }
        tex.needsUpdate = true;
      },
    };
  }

  #loop = () => {
    this.#raf = requestAnimationFrame(this.#loop);
    const now = performance.now();
    if (now - this.#lastRender < 1000 / this.#fps - 1) return;
    this.#lastRender = now;
    const dt = Math.min(this.#clock.getDelta(), 0.1);
    const t = this.#clock.elapsedTime;

    this.#rings.forEach((g) => {
      g.rotation.x += g.userData.speed * dt * (1 + this.#pulse * 6);
      g.rotation.y += g.userData.speed * dt * 0.5;
    });
    this.#sphere.rotation.y += dt * (0.18 + this.#pulse * 2);
    if (Math.random() < 0.5) {
      const i = (Math.random() * 160) | 0;
      this.#lit.setColorAt(i, this.#col.copy(i % 4 ? CYAN : RED).multiplyScalar(Math.random() * 1.4));
      this.#lit.instanceColor!.needsUpdate = true;
    }
    this.#coreLight.intensity = 5 + Math.sin(t * 2) * 1.2 + this.#pulse * 14;
    this.#pulse = Math.max(0, this.#pulse - dt * 1.4);
    this.#modules.forEach((m, i) => {
      if (m.userData.on) m.material.emissiveIntensity = 1.6 + Math.sin(t * 6 + i) * 0.6;
    });
    if (!this.#reduced) {
      this.#rainAcc += dt;
      if (this.#rainAcc > 0.055) {
        this.#rainAcc = 0;
        this.#rains.forEach((rn) => rn.mesh.visible && rn.step());
      }
    }
    const parallax = this.#reduced ? 0 : 1;
    this.#tmp.copy(this.#camPos).add(new THREE.Vector3(this.#mouse.x * 0.8 * parallax, -this.#mouse.y * 0.5 * parallax, 0));
    this.#camera.position.lerp(this.#tmp, this.#camSpeed);
    this.#curLook.lerp(this.#camLook, this.#camSpeed * 1.2);
    this.#camera.lookAt(this.#curLook);
    this.#composer.render();
    this.#frames++;
    if (this.#firstFrame) {
      const cb = this.#firstFrame;
      this.#firstFrame = null;
      cb();
    }
  };

  onFirstFrame(cb: () => void) {
    if (this.#frames > 0) cb();
    else this.#firstFrame = cb;
  }

  setLevel(level: 'full' | 'eco') {
    const full = level === 'full';
    this.#mirror.visible = full;
    this.#tint.material.opacity = full ? 0.82 : 1;
    this.#tint.material.transparent = full;
    if (this.#renderer.shadowMap.enabled !== full) {
      this.#renderer.shadowMap.enabled = full;
      this.#key.castShadow = full;
      this.#scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(m) ? m : m ? [m] : []).forEach((mat) => (mat.needsUpdate = true));
      });
    }
    this.#bloom.enabled = full;
    this.#film.enabled = full;
    this.#rains[1].mesh.visible = full;
    this.#rains[2].mesh.visible = full;
    this.#renderer.setPixelRatio(full ? Math.min(devicePixelRatio, 2) : 1);
    this.resize(innerWidth, innerHeight);
  }

  setFps(fps: number) {
    this.#fps = Math.max(1, fps);
  }

  setPaused(paused: boolean) {
    if (paused === this.#paused) return;
    this.#paused = paused;
    if (paused) cancelAnimationFrame(this.#raf);
    else {
      this.#clock.getDelta();
      this.#loop();
    }
  }

  setCamera(p: CamPreset) {
    this.#camPos.set(...p.pos);
    this.#camLook.set(...p.look);
    this.#camSpeed = this.#reduced ? 1 : 0.045;
  }

  setReducedMotion(reduced: boolean) {
    this.#reduced = reduced;
  }

  pulse() {
    this.#pulse = 1;
  }

  measureFps(ms: number): Promise<number> {
    const before = this.#fps;
    this.#fps = 1000;
    const start = this.#frames;
    return new Promise((resolve) =>
      setTimeout(() => {
        this.#fps = before;
        resolve(((this.#frames - start) * 1000) / ms);
      }, ms),
    );
  }

  resize(w: number, h: number) {
    this.#camera.aspect = w / h;
    this.#camera.updateProjectionMatrix();
    this.#renderer.setSize(w, h, false);
    this.#composer.setSize(w, h);
    this.#bloom.resolution.set(w, h);
  }

  dispose() {
    cancelAnimationFrame(this.#raf);
    removeEventListener('pointermove', this.#onMouse);
    this.#composer.dispose();
    this.#renderer.dispose();
  }
}
```

- [ ] **Step 2: Implement `web/src/scene/SceneHost.tsx`**

```tsx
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
```

The probe needs settings loaded first. The boot loads settings in check 3, before the scene check, and the probe runs only after `status` becomes `ready`. If the scene becomes ready before settings load, the probe sees `probedQuality === null` from the defaults and runs anyway, which is harmless.

- [ ] **Step 3: Append the scene styles to `web/src/styles.css`**

```css
/* ───── scene ───── */
.scene { position: fixed; inset: 0; z-index: 0; }
.scene-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.scene-vignette { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at 55% 45%, transparent 35%, rgba(0, 0, 0, 0.88) 100%); }
.scene-fallback {
  position: absolute; inset: 0;
  background:
    radial-gradient(circle at 50% 55%, rgba(252, 238, 10, 0.1) 0, transparent 22%),
    radial-gradient(circle at 50% 55%, transparent 23%, rgba(252, 238, 10, 0.35) 23.3%, transparent 23.8%),
    radial-gradient(circle at 50% 55%, transparent 28%, rgba(0, 229, 245, 0.25) 28.2%, transparent 28.6%),
    repeating-linear-gradient(0deg, rgba(255, 0, 60, 0.04) 0 1px, transparent 1px 40px),
    repeating-linear-gradient(90deg, rgba(255, 0, 60, 0.04) 0 1px, transparent 1px 40px),
    #07020a;
}
```

- [ ] **Step 4: Verify in the browser**

Temporarily render `<SceneHost />` in `web/src/App.tsx` (Task 17 replaces this file):

```tsx
import { SceneHost } from './scene/SceneHost.tsx';
export function App() {
  return <SceneHost />;
}
```

Run `node server/index.ts` and `npx vite --config web/vite.config.ts`. Open `http://localhost:5173/`.
Expected: the gyroscope core, the reflective floor and the faint rain render on a dark background, and the browser console shows no errors.

- [ ] **Step 5: Run the typecheck and build**

Run: `npm run typecheck` and `npm run build`
Expected: both succeed. Vite puts `CoreScene` and Three.js in a separate chunk because of the dynamic import.

- [ ] **Step 6: Commit**

```bash
git add web
git commit -m "feat(scene): 3D core with quality levels, eco automation and fps probe"
```

---

### Task 17: Boot + composição final

**Files:**
- Create: `web/src/boot/checks.ts`, `web/src/boot/Boot.tsx`
- Modify: `web/src/App.tsx` (final version), `web/src/styles.css` (append the boot styles)
- Test: `tests/unit/web/checks.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `CheckState = 'pending' | 'running' | 'ok' | 'fail'`
  - `Check = { id: string; label: string; run: () => Promise<void> }`
  - `CheckStatus = { id: string; label: string; state: CheckState; error?: string }`
  - `runChecks(checks: Check[], onUpdate: (s: CheckStatus[]) => void, opts?: { timeoutMs?: number; pace?: () => number }): Promise<boolean>`
  - `<Boot onDone={() => void} />`, `<App />`

- [ ] **Step 1: Write the failing test `tests/unit/web/checks.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { runChecks, type CheckStatus } from '../../../web/src/boot/checks.ts';

const last = (updates: CheckStatus[][]) => updates[updates.length - 1];

describe('runChecks', () => {
  it('runs every check in order and reports ok', async () => {
    const order: string[] = [];
    const updates: CheckStatus[][] = [];
    const ok = await runChecks(
      [
        { id: 'a', label: 'A', run: async () => { order.push('a'); } },
        { id: 'b', label: 'B', run: async () => { order.push('b'); } },
      ],
      (s) => updates.push(s),
    );
    expect(ok).toBe(true);
    expect(order).toEqual(['a', 'b']);
    expect(last(updates).map((s) => s.state)).toEqual(['ok', 'ok']);
  });

  it('stops at the first failure and keeps the rest pending', async () => {
    const updates: CheckStatus[][] = [];
    const ok = await runChecks(
      [
        { id: 'a', label: 'A', run: async () => { throw new Error('banco indisponível'); } },
        { id: 'b', label: 'B', run: async () => {} },
      ],
      (s) => updates.push(s),
    );
    expect(ok).toBe(false);
    expect(last(updates)).toEqual([
      { id: 'a', label: 'A', state: 'fail', error: 'banco indisponível' },
      { id: 'b', label: 'B', state: 'pending' },
    ]);
  });

  it('fails a check that exceeds the timeout', async () => {
    const updates: CheckStatus[][] = [];
    const ok = await runChecks([{ id: 'a', label: 'A', run: () => new Promise(() => {}) }], (s) => updates.push(s), { timeoutMs: 30 });
    expect(ok).toBe(false);
    expect(last(updates)[0].error).toBe('tempo esgotado');
  });
});
```

- [ ] **Step 2: Run it to verify it fails, then implement `web/src/boot/checks.ts`**

Run: `npx vitest run tests/unit/web/checks.test.ts` → FAIL.

```ts
export type CheckState = 'pending' | 'running' | 'ok' | 'fail';
export type Check = { id: string; label: string; run: () => Promise<void> };
export type CheckStatus = { id: string; label: string; state: CheckState; error?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('tempo esgotado')), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

export async function runChecks(
  checks: Check[],
  onUpdate: (s: CheckStatus[]) => void,
  opts: { timeoutMs?: number; pace?: () => number } = {},
): Promise<boolean> {
  const { timeoutMs = 10_000, pace = () => 0 } = opts;
  const status: CheckStatus[] = checks.map((c) => ({ id: c.id, label: c.label, state: 'pending' }));
  const emit = () => onUpdate(status.map((s) => ({ ...s })));
  emit();
  for (let i = 0; i < checks.length; i++) {
    status[i].state = 'running';
    emit();
    try {
      await Promise.all([withTimeout(checks[i].run(), timeoutMs), sleep(pace())]);
      status[i].state = 'ok';
      emit();
    } catch (err) {
      status[i].state = 'fail';
      status[i].error = err instanceof Error ? err.message : String(err);
      emit();
      return false;
    }
  }
  return true;
}
```

Run again → PASS (3 tests).

- [ ] **Step 3: Implement `web/src/boot/Boot.tsx`**

```tsx
import { useEffect, useRef, useState } from 'react';
import type { Health } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { reducedMotionNow } from '../lib/motion.ts';
import { playSound } from '../lib/sound.ts';
import { waitFor } from '../lib/waitFor.ts';
import { useNotify } from '../notify/store.ts';
import { useScene } from '../scene/store.ts';
import { useSettings } from '../settings/store.ts';
import { useTelemetry } from '../telemetry/store.ts';
import { useWorkspaces } from '../workspaces/store.ts';
import { runChecks, type Check, type CheckStatus } from './checks.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buildChecks(): Check[] {
  let health: Health | null = null;
  return [
    { id: 'server', label: 'servidor', run: async () => { health = await api.health(); } },
    { id: 'db', label: 'banco de dados', run: async () => { if (!health?.db) throw new Error('banco indisponível: verifique data/devhub.db'); } },
    { id: 'settings', label: 'configurações', run: () => useSettings.getState().load() },
    { id: 'ws', label: 'canal ao vivo', run: () => waitFor(() => useTelemetry.getState().status === 'open', 6000) },
    { id: 'telemetry', label: 'telemetria', run: () => waitFor(() => useTelemetry.getState().data !== null, 6000) },
    { id: 'scene', label: 'núcleo 3D', run: () => waitFor(() => useScene.getState().status !== 'loading', 9000) },
    { id: 'workspaces', label: 'espaços de trabalho', run: async () => { await Promise.all([useWorkspaces.getState().load(), useNotify.getState().load()]); } },
  ];
}

export function Boot({ onDone }: { onDone: () => void }) {
  const [status, setStatus] = useState<CheckStatus[]>([]);
  const [phase, setPhase] = useState<'checking' | 'failed' | 'welcome' | 'opening'>('checking');
  const [attempt, setAttempt] = useState(0);
  const skip = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') skip.current = true; };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const pace = () => (skip.current || reducedMotionNow() ? 0 : useSettings.getState().settings.fastBoot ? 60 : 280);
    void (async () => {
      setPhase('checking');
      const ok = await runChecks(buildChecks(), (s) => !cancelled && setStatus(s), { pace });
      if (cancelled) return;
      if (!ok) return setPhase('failed');
      setPhase('welcome');
      playSound('boot');
      const fast = skip.current || reducedMotionNow() || useSettings.getState().settings.fastBoot;
      await sleep(fast ? 150 : 700);
      if (cancelled) return;
      setPhase('opening');
      useScene.getState().setCameraIndex(useWorkspaces.getState().activeIndex());
      useScene.getState().setBooted();
      await sleep(fast ? 200 : 900);
      if (!cancelled) onDone();
    })();
    return () => { cancelled = true; };
  }, [attempt, onDone]);

  const done = status.filter((s) => s.state === 'ok').length;
  const pct = status.length ? Math.round((done / status.length) * 100) : 0;
  const current = status.find((s) => s.state === 'running' || s.state === 'fail');

  return (
    <div className={`boot ${phase === 'opening' ? 'open' : ''}`} data-testid="boot">
      <div className="half t" />
      <div className="half b" />
      <div className="seam" />
      <div className="boot-ui">
        <div className="boot-logo">
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <polygon className="hex" points="32,3 58,18 58,46 32,61 6,46 6,18" fill="none" stroke="var(--y)" strokeWidth="3" />
            <text className="dh" x="32" y="39" textAnchor="middle" fill="var(--y)" fontFamily="Chakra Petch" fontWeight="700" fontSize="20">DH</text>
          </svg>
          <div>
            <h1>DEVHUB OS</h1>
            <p>estação de comando · v0.1</p>
          </div>
        </div>
        <ul className="boot-lines" aria-live="polite">
          {status.filter((s) => s.state !== 'pending').map((s) => (
            <li key={s.id} className={s.state}>
              <span>› {s.label}</span>
              <span className="dots" />
              <b>{s.state === 'ok' ? 'ok' : s.state === 'fail' ? 'falha' : '…'}</b>
              {s.error && <em>{s.error}</em>}
            </li>
          ))}
        </ul>
        <div className="boot-bar"><i style={{ width: `${pct}%` }} /></div>
        <div className="boot-foot">
          <span>{phase === 'failed' ? 'boot interrompido' : current ? `${current.label}…` : 'pronto'}</span>
          <span>{pct}%</span>
        </div>
        {phase === 'failed' && (
          <button className="btn" onClick={() => setAttempt((a) => a + 1)}>Tentar de novo</button>
        )}
        <p className={`welcome ${phase === 'welcome' || phase === 'opening' ? 'on' : ''}`}>
          Bem-vindo de volta, <b>Nicolas</b>.
        </p>
        <p className="boot-hint">Esc acelera o boot</p>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Replace `web/src/App.tsx`**

```tsx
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
```

`StrictMode` runs effects twice in development. `startLive` and `initPersistence` both return cleanups, so the second run replaces the first cleanly.

- [ ] **Step 5: Append the boot styles to `web/src/styles.css`**

```css
/* ───── boot ───── */
.boot { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; }
.boot .half { position: absolute; left: 0; right: 0; height: 50%; background: var(--bg); transition: transform 0.9s var(--ease); }
.boot .half.t { top: 0; } .boot .half.b { bottom: 0; }
.boot .seam { position: absolute; left: 0; right: 0; top: 50%; height: 2px; background: var(--y); box-shadow: 0 0 18px var(--y); transform: scaleX(0); transition: transform 0.4s var(--ease), opacity 0.6s 0.3s; }
.boot.open .seam { transform: scaleX(1); opacity: 0; }
.boot.open .half.t { transform: translateY(-100%); transition-delay: 0.2s; }
.boot.open .half.b { transform: translateY(100%); transition-delay: 0.2s; }
.boot.open .boot-ui { opacity: 0; transform: scale(1.06); }
.boot-ui { position: relative; z-index: 2; width: min(540px, calc(100vw - 32px)); transition: opacity 0.4s, transform 0.8s var(--ease); }
.boot-logo { display: flex; align-items: center; gap: 16px; margin-bottom: 26px; }
.boot-logo svg { width: 64px; height: 64px; }
.boot-logo .hex { stroke-dasharray: 240; stroke-dashoffset: 240; animation: draw 1.2s var(--ease) forwards; }
.boot-logo .dh { opacity: 0; animation: fade 0.4s 0.9s forwards; }
@keyframes draw { to { stroke-dashoffset: 0; } }
@keyframes fade { to { opacity: 1; } }
.boot-logo h1 { font-size: 30px; letter-spacing: 3px; color: var(--y); }
.boot-logo p { color: var(--sub); }
.boot-lines { list-style: none; min-height: 190px; display: flex; flex-direction: column; gap: 4px; }
.boot-lines li { display: grid; grid-template-columns: auto 1fr auto; gap: 8px; align-items: baseline; color: var(--sub); animation: line-in 0.25s var(--ease); }
.boot-lines .dots { border-bottom: 1px dotted var(--line); transform: translateY(-4px); }
.boot-lines li.ok b { color: var(--cyan); }
.boot-lines li.running b { color: var(--y); }
.boot-lines li.fail span:first-child, .boot-lines li.fail b { color: var(--red); }
.boot-lines em { grid-column: 1 / -1; color: var(--red); font-style: normal; padding-left: 14px; }
@keyframes line-in { from { opacity: 0; transform: translateX(-8px); } }
.boot-bar { height: 4px; background: rgba(255, 255, 255, 0.08); margin-top: 16px; }
.boot-bar i { display: block; height: 100%; background: var(--y); box-shadow: 0 0 12px var(--y); transition: width 0.25s linear; }
.boot-foot { display: flex; justify-content: space-between; margin: 10px 0 14px; color: var(--mute); font-size: 12px; }
.welcome { margin-top: 18px; text-align: center; font: 600 22px var(--head); opacity: 0; transition: opacity 0.4s; }
.welcome.on { opacity: 1; }
.welcome b { color: var(--y); }
.boot-hint { position: fixed; bottom: 18px; left: 0; right: 0; text-align: center; color: var(--mute); font-size: 11px; }
@media (prefers-reduced-motion: reduce) { .boot-logo .hex, .boot-logo .dh { animation-duration: 0.01s; } }
```

- [ ] **Step 6: Run everything**

Run: `npm test`, `npm run typecheck` and `npm run build`
Expected: all three succeed.

- [ ] **Step 7: Manual smoke test**

Run `npm run build` and `node server/index.ts`, then open the printed `/auth?t=…` link in Chrome.
Expected:
1. The boot draws the logo and runs seven checks, all `ok`.
2. "Bem-vindo de volta, Nicolas." appears, the shutter opens and the camera flies to the core.
3. The desktop shows the topbar with the "Geral" tab, the dock on the left and CPU/RAM values.
4. Opening Configurações from the dock opens a window. Dragging it to the left edge snaps it to the left half.

Stop the server with Ctrl+C. The "Conexão perdida" banner appears within a second.

- [ ] **Step 8: Commit**

```bash
git add web tests
git commit -m "feat(boot): real boot checks, welcome and shutter transition into the desktop"
```
