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
import { CORE_STAGES } from './stages.ts';

const YEL = new THREE.Color(0xfcee0a);
const CYAN = new THREE.Color(0x00e5f5);
const RED = new THREE.Color(0xff003c);
const GLYPHS = 'ｦｱｳｴｵｶｷｹｺｻｼｽｾｿﾀﾂﾃﾅﾆﾇﾈﾊﾋﾎﾏﾐﾑﾒﾓﾔﾕﾗﾘﾜ0123456789:.=*+-<>';

const metal = (color: number, roughness = 0.28) =>
  new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness, clearcoat: 0.4, clearcoatRoughness: 0.3 });
const emissive = (c: THREE.Color, k = 2) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: c, emissiveIntensity: k });

type Rain = { mesh: THREE.Mesh; step: () => void };

const RANK_UP_SECONDS = 3;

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
  #reqFps = 60;
  #probing = false;
  #probeAbort = false;
  #disposed = false;
  #level: 'full' | 'eco' | null = null;
  #size = { w: 0, h: 0, pr: 0 };
  #pmrem: THREE.PMREMGenerator;
  #envTex: THREE.Texture;
  #lastRender = 0;
  #paused = false;
  #reduced = false;
  #pulse = 0;
  #stage = CORE_STAGES[0];
  #celebrate = 0;
  /** The ring that grows in during a rank rise. */
  #newRing: THREE.Group | null = null;
  #strip!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  #strip2!: THREE.Mesh;
  #crown!: THREE.Mesh;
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
    this.#pmrem = new THREE.PMREMGenerator(r);
    this.#envTex = this.#pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    s.environment = this.#envTex;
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
    this.#strip = strip;
    const strip2 = new THREE.Mesh(new THREE.TorusGeometry(1.82, 0.012, 8, 128), emissive(CYAN, 1.6));
    strip2.rotation.x = Math.PI / 2;
    strip2.position.y = -1.86;
    strip2.visible = false;
    s.add(strip2);
    this.#strip2 = strip2;
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.03, 12, 96), emissive(YEL, 2.2));
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 1.72;
    crown.visible = false;
    s.add(crown);
    this.#crown = crown;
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
    // Inserted between the first three: a ring wider than 2.2 would cut the floor.
    [1.45, 1.75, 2.05, 1.6, 1.9, 2.2].forEach((radius, i) => {
      const g = new THREE.Group();
      const tube = 0.055 + (i % 3) * 0.01;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 24, 160), metal(0x8a8285, 0.22));
      ring.castShadow = true;
      g.add(ring);
      for (let k = 0; k < 6; k++) {
        const seam = new THREE.Mesh(new THREE.TorusGeometry(radius, tube + 0.007, 6, 24, Math.PI / 9), emissive(YEL, 1.3));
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
      g.userData.speed = [0.3, -0.2, 0.14, -0.26, 0.18, -0.11][i];
      g.visible = i < CORE_STAGES[0].rings;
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
    const LIT = CORE_STAGES.at(-1)!.lit;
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
    lit.count = CORE_STAGES[0].lit;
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
      const i = (Math.random() * this.#lit.count) | 0;
      this.#lit.setColorAt(i, this.#col.copy(i % 4 ? CYAN : RED).multiplyScalar(Math.random() * 1.4));
      this.#lit.instanceColor!.needsUpdate = true;
    }
    if (this.#celebrate > 0) {
      this.#celebrate = Math.max(0, this.#celebrate - dt);
      this.#pulse = 1;
      if (this.#newRing) this.#newRing.scale.setScalar(1 - this.#celebrate / RANK_UP_SECONDS);
    }
    this.#coreLight.intensity = this.#stage.light + Math.sin(t * 2) * 1.2 + this.#pulse * 14;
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
    if (level === this.#level) return;
    this.#level = level;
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
    this.#reqFps = Math.max(1, fps);
    if (!this.#probing) this.#fps = this.#reqFps;
  }

  setPaused(paused: boolean) {
    if (paused === this.#paused) return;
    this.#paused = paused;
    if (paused) {
      this.#probeAbort = true;
      cancelAnimationFrame(this.#raf);
    }
    else if (!this.#disposed) {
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

  setStage(n: number) {
    const stage = CORE_STAGES[n] ?? CORE_STAGES[0];
    this.#stage = stage;
    this.#rings.forEach((g, i) => {
      g.visible = i < stage.rings;
      g.scale.setScalar(1);
    });
    this.#lit.count = stage.lit;
    this.#strip.material.emissive.set(stage.cyanStrip ? CYAN : YEL);
    this.#strip2.visible = stage.secondStrip;
    this.#crown.visible = stage.crown;
    this.#celebrate = 0;
    this.#newRing = null;
  }

  /** Applies the stage and, unless motion is reduced, celebrates for three seconds. */
  rankUp(n: number) {
    const before = this.#stage.rings;
    this.setStage(n);
    if (this.#reduced) return;
    this.#celebrate = RANK_UP_SECONDS;
    if (this.#stage.rings > before) {
      this.#newRing = this.#rings[this.#stage.rings - 1];
      this.#newRing.scale.setScalar(0.001);
    }
  }

  /** Uncapped fps sample; resolves null (discard) if hidden, paused or disposed meanwhile. */
  measureFps(ms: number): Promise<number | null> {
    if (this.#paused || this.#disposed || this.#probing || document.hidden) return Promise.resolve(null);
    this.#probing = true;
    this.#probeAbort = false;
    this.#fps = 1000;
    const start = this.#frames;
    return new Promise((resolve) =>
      setTimeout(() => {
        const bad = this.#probeAbort || this.#paused || this.#disposed || document.hidden;
        this.#probing = false;
        this.#fps = this.#reqFps;
        resolve(bad ? null : ((this.#frames - start) * 1000) / ms);
      }, ms),
    );
  }

  resize(w: number, h: number) {
    const pr = this.#renderer.getPixelRatio();
    const z = this.#size;
    if (z.w === w && z.h === h && z.pr === pr) return;
    this.#size = { w, h, pr };
    this.#camera.aspect = w / h;
    this.#camera.updateProjectionMatrix();
    this.#renderer.setSize(w, h, false);
    this.#composer.setSize(w, h);
    this.#bloom.resolution.set(w, h);
  }

  dispose() {
    this.#disposed = true;
    this.#probeAbort = true;
    cancelAnimationFrame(this.#raf);
    removeEventListener('pointermove', this.#onMouse);
    const mats = new Set<THREE.Material>();
    this.#scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mm = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mm) ? mm : mm ? [mm] : []).forEach((x) => mats.add(x));
    });
    mats.forEach((m) => {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    });
    this.#mirror.dispose();
    this.#envTex.dispose();
    this.#pmrem.dispose();
    this.#composer.dispose();
    this.#renderer.dispose();
    this.#renderer.forceContextLoss();
  }
}
