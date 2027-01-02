// The static world around the spawned objects: renderer, sky, light over the day, themed
// ground, the neighbouring track and its wires, the carriage interior with its windows,
// and the station boards used for the title block and the end card.

import type { Instances } from './instancing';
import { QUALITY, setQualityLevel } from './quality';
import * as THREE from 'three/webgpu';
import { tuneRenderer } from './three-tuning';
import { BranchLines } from './branches';
import type { EyeRest } from '../ui/eyes';
import type { Score } from '../score/types';
import type { Pack } from '../packs/types';
import type { CameraRig } from './rig';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Meadow } from './meadow';
import { Wires } from './wires';
import { Horizon } from './horizon';
import { buildCarriage, LAMPS, type Carriage } from './carriage';
import { Sky, AIR, U_TIME, hazeNode, sunlightNode } from './sky';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Crossing, type Daylight, type Hull, type Lamp } from './crossing';
import { Harbour } from './harbour';
import { River } from './river';
import { Tunnel, CAVE } from './tunnel';
import { House } from './house';
import { DeepSky } from './space';
import { STAR } from './shipyard';
import { buildCockpit } from './cockpit';
import { Fires } from './fires';
import { Cart } from './cart';
import { NightSky, NIGHT, MOON, nightFog, makeNightGround } from './nightsky';
import { makeGroundMaterial, U as SU } from './shaders';
import { Weather } from './weather';
import { makePipeline, FX_UNIFORMS } from './fx';
import { FLAGS } from './flags';
import { perf } from '../ui/frames';

export interface StationInfo { name: string; line2: string; line3?: string; art?: HTMLImageElement | null }

const TILE = 300;
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const ZAX = new THREE.Vector3(0, 0, 1);
const GRASSY = new THREE.Color(0.16, 0.18, 0.07);
const FLASH = new THREE.Color(0xd8d0ff);
const CANDLE = new THREE.Color(0xffb070);

/** The carriage's lamps, in a tunnel. */
const CARRIAGE_LIT = new THREE.Color(0.05, 0.034, 0.019);

export class World {
  renderer!: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** Moves with the train (camera + carriage), never rotates. */
  readonly train = new THREE.Group();
  readonly head = new THREE.Group();
  backend = 'unknown';
  private sky!: THREE.Mesh;
  private skyColors!: THREE.BufferAttribute;
  private sunDisc!: THREE.Mesh;
  /** Physical sky (Rayleigh/Mie scattering with clouds) for outdoor packs. */
  /** The real sky (render/sky.ts), on rides through the open air by day. */
  private phys: Sky | null = null;
  private envScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator | null = null;
  private envRT: THREE.RenderTarget | null = null;
  private lastEnvU = -1;
  private pipeline: THREE.RenderPipeline | null = null;
  private pipelineFailed = false;
  /** Night factor 0..1 from the light keyframes (lit windows). */
  night = 0;
  private hemi = new THREE.HemisphereLight(0xdfe8f0, 0xa89f80, 1.1);
  private sun = new THREE.DirectionalLight(0xffffff, 2);
  private fog = new THREE.FogExp2(0xdddddd, 0.0015);
  private tiles: { mesh: THREE.Mesh; index: number }[] = [];
  private groundMats = new Map<string, THREE.Material>();
  private followers: THREE.Object3D[] = [];
  private lastLightU = -1;
  readonly stations = new THREE.Group();
  themeForX: (x: number) => string = () => 'industrial';

  /** 'train': ground tiles, track and carriage; 'stage': an open floor for a set built by the show. */
  readonly mode: 'train' | 'stage';
  /** The starship: space all round, no ground, an open canopy instead of a carriage. */
  readonly ship: boolean;
  /** Nothing at all: the visualiser draws the whole world. */
  readonly void: boolean;
  /** A little open fairground cart on a track that rises and falls (rig.coaster). */
  readonly cart: boolean;
  private deep: DeepSky | null = null;
  private nightSky: NightSky | null = null;
  private car: Cart | null = null;
  /** The flames and ghosts of the ghost train; `rides` lists the pooled scenery now in view (main.ts). */
  private fires: Fires | null = null;
  rides: (() => THREE.Object3D[]) | null = null;
  house: House | null = null;

  constructor(private pack: Pack) {
    this.mode = pack.rig.type === 'lateral-rail' ? 'train' : 'stage';
    this.ship = pack.vehicle === 'ship';
    this.void = pack.vehicle === 'void';
    this.cart = pack.vehicle === 'cart';
    FX_UNIFORMS.starry.value = this.cart || pack.spawnMode === 'table' ? 0 : 1;
    FX_UNIFORMS.skyPaint.value = this.ship || pack.troupes ? 0.22 : 1;
    this.camera = new THREE.PerspectiveCamera(pack.rig.fov, 16 / 9, 0.05, 4000);
    this.baseFov = pack.rig.fov;
    this.camera.rotation.order = 'YXZ';
  }

  async init(canvas: HTMLCanvasElement, forceWebGL: boolean, renderer?: THREE.WebGPURenderer) {
    this.renderer = renderer ?? new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL, powerPreference: 'high-performance' } as any);
    this.onCard(); // (from the first picture on)
    if (!renderer) { await this.renderer.init(); tuneRenderer(this.renderer); }
    this.backend = (this.renderer.backend as any).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
    this.renderer.setPixelRatio(this.pixelRatio = Math.min(window.devicePixelRatio, this.mode === 'stage' ? 1 : 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.mode === 'train' ? 0.72 : 0.95;
    this.renderer.shadowMap.enabled = FLAGS.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    const sc = this.scene;
    sc.fog = this.fog;
    sc.background = new THREE.Color(0xcccccc);
    this.buildSky();
    sc.add(this.hemi, this.sun, this.sun.target);
    // Sun shadows in a box that follows the camera.
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc2 = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc2.left = -70; sc2.right = 70; sc2.top = 70; sc2.bottom = -70; sc2.near = 1; sc2.far = 500;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    if (this.mode === 'train' && FLAGS.physSky && !this.ship && !this.cart) {
      const gl = (this.renderer.backend as any).gl as WebGL2RenderingContext | undefined;
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      const software = !!gl && !!ext && /swiftshader|llvmpipe|softpipe|basic render|software/i.test(String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)));
      if (software) setQualityLevel(0);
      this.phys = new Sky(software ? 0 : QUALITY.level >= 2 && !gl ? 2 : 1);
      this.phys.want = this.phys.amount.value = this.pack.clouds ?? 0.5;
      sc.add(this.phys.dome);
      this.sky.visible = false;
      this.sunDisc.visible = false;
      this.envScene.add(this.phys.envDome);
      // The sun, the haze and the sky all read the same air (render/sky.ts).
      (this.sun as any).colorNode = sunlightNode();
      sc.fogNode = hazeNode as any;
    }
    if (this.mode === 'train') {
      // The ground (fields, a river or a road), then what only a railway has: grass, rails, wires.
      if (this.ship) {
        // Deep space (render/space.ts), and a cockpit to see it from.
        this.deep = new DeepSky(this.renderer);
        sc.add(this.deep.dome);
        this.envScene.add(this.deep.envDome);
        this.sky.visible = this.sunDisc.visible = false;
        sc.background = new THREE.Color(0x000000);
        this.train.add(buildCockpit(this.pack));
        if (FLAGS.env) try { this.envRT = this.pmrem!.fromScene(this.envScene, 0.01, 0.1, 100); sc.environment = this.envRT.texture; sc.environmentIntensity = 0.9; } catch { /* no reflections */ }
      } else if (this.cart) {
        // Midnight (render/nightsky.ts), a fairground car, and fires that burn.

        this.nightSky = new NightSky();
        sc.add(this.nightSky.dome);
        this.envScene.add(this.nightSky.envDome);
        this.sky.visible = this.sunDisc.visible = false;
        sc.fogNode = nightFog as any;
        this.fires = new Fires();
        sc.add(this.fires.group);
        this.buildGround();
        this.buildGrass();
        this.buildCoaster();
        this.car = new Cart(this.pack);
        this.train.add(this.car.group);
        if (FLAGS.env) try { this.envRT = this.pmrem!.fromScene(this.envScene, 0.02, 0.1, 100); sc.environment = this.envRT.texture; sc.environmentIntensity = 0.8; } catch { /* no reflections */ }
      } else {
        this.buildGround();
        this.buildGrass();
        this.buildTrack();
        this.buildCabin();
      }
    } else if (this.void) {
      sc.background = new THREE.Color(0x000000);
      this.sky.visible = false;
      this.sunDisc.visible = false;
    } else {
      const floor = new THREE.Mesh(new THREE.CircleGeometry(3500, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(this.pack.stage?.floor ?? 0x2a2730).multiplyScalar(0.3), roughness: 0.95, metalness: 0, envMapIntensity: 0.1 }));
      floor.receiveShadow = true;
      sc.add(floor);
      // A studio environment for reflections on the stage.
      try { this.envRT = this.pmrem!.fromScene(new RoomEnvironment(), 0.04); sc.environment = this.envRT.texture; sc.environmentIntensity = 0.35; } catch { /* no reflections */ }
      this.sunDisc.visible = false; // a stage under lights: no sun in the sky
    }
    // The head sits at eye height; the camera turns inside it (a headset drives it directly).
    this.head.position.set(0, this.pack.rig.eyeHeight, 0);
    this.head.add(this.camera);
    this.train.add(this.head);
    sc.add(this.train, this.stations);
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep a sensible horizontal view on portrait screens.
    const minHFov = 60;
    const vf = this.pack.rig.fov;
    const hf = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(vf / 2)) * this.camera.aspect));
    this.camera.fov = this.baseFov = hf < minHFov ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(minHFov / 2)) / this.camera.aspect)) : vf;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ sky and light
  private buildSky() {
    const g = new THREE.SphereGeometry(3000, 32, 16);
    this.skyColors = new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3), 3);
    g.setAttribute('color', this.skyColors);
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
    this.sky = new THREE.Mesh(g, m);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.sunDisc = new THREE.Mesh(new THREE.SphereGeometry(55, 16, 8), new THREE.MeshBasicMaterial({ color: 0xfff2d0, fog: false }));
    this.sunDisc.frustumCulled = false;
    this.scene.add(this.sunDisc);
  }

  /** The water the line crosses where the song drops out (packs with `crossing`). */
  crossing: Crossing | null = null;
  private harbour: Harbour | null = null;
  private river: River | null = null;
  private tunnel: Tunnel | null = null;
  /** The lamps on a tunnel's wall, from whoever placed them. */
  wallLamps: ((s: number) => Lamp[]) | null = null;
  private exposure = 1;
  private facing = 0;
  /** The lamps on it, from whoever placed them (main.ts). */
  lamps: ((camX: number) => Lamp[]) | null = null;
  /** And whatever floats on it. */
  afloat: ((camX: number) => Hull[]) | null = null;

  /** u = position through the track, 0..1: morning to evening. s = show time: a crossing has its own evening and dawn. */
  setTimeOfDay(u: number, s = -1) {
    const nightRun = !!this.crossing?.list.some(c => s > c.a - 4 * c.bar - 1 && s < c.b + 8 * c.bar + 1);
    const w = this.weather?.at(s);
    if (this.phys) {
      const want = w?.sky ? 0.97 : this.pack.clouds ?? 0.5;
      if (want !== this.phys.want && Math.abs(s - this.lastS) > 1) this.phys.hurry = true;
      this.phys.want = want; this.lastS = s;
    }
    if (!nightRun && !this.nightRun && !this.wasWeather && !(w && (w.cloud > 0.002 || w.burst > 0.01)) && Math.abs(u - this.lastLightU) < 0.001) return;
    this.nightRun = nightRun;
    this.lastLightU = u;
    const L = this.pack.light;
    let i = 0;
    while (i + 1 < L.length && L[i + 1].at <= u) i++;
    const a = L[i], b = L[Math.min(L.length - 1, i + 1)];
    const f = b.at > a.at ? THREE.MathUtils.clamp((u - a.at) / (b.at - a.at), 0, 1) : 0;
    const col = (x: string, y: string) => new THREE.Color(x).lerp(new THREE.Color(y), f);
    const sky = col(a.sky, b.sky), hor = col(a.horizon, b.horizon), sunC = col(a.sun, b.sun);
    const fogA = a.fog ?? 0.0014, fogB = b.fog ?? fogA;
    const day: Daylight = { sky, horizon: hor, sun: sunC, inten: a.sunIntensity + (b.sunIntensity - a.sunIntensity) * f, elev: a.sunElevation + (b.sunElevation - a.sunElevation) * f,
      az: a.sunAzimuth !== undefined ? a.sunAzimuth + ((b.sunAzimuth ?? a.sunAzimuth) - a.sunAzimuth) * f : 0, fog: fogA + (fogB - fogA) * f, stars: 0 };
    if (nightRun) this.crossing!.daylight(s, day);
    const weathered = this.weather?.daylight(s, day) ?? false;
    this.wasWeather = weathered;
    const elev = THREE.MathUtils.degToRad(day.elev), inten = day.inten;
    this.fog.density = day.fog;
    this.fog.color.copy(hor);
    this.baseFog.copy(hor);
    if (!this.ship) (this.scene.background as THREE.Color).copy(hor);

    // Sun moves from the right (ahead) in the morning, over, to behind in the evening.
    const az = THREE.MathUtils.degToRad(-60 + 140 * u);
    // The sun stays on the train's side of the line, so the scenery faces it (soft, front-lit).
    // Outdoors the sun rakes in from the side (long shadows, modelled forms); still never from behind the scenery.
    const side = this.mode === 'train' ? 0.35 : 0.8;
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(elev), Math.sin(elev), (Math.cos(az) * side + 0.15) * Math.cos(elev)).normalize();
    if (a.sunAzimuth !== undefined) {
      // Placed by hand: degrees round from straight out of the main window, negative towards the back
      // of the train. (Kept on that side, shadows trail behind their objects, so nothing is announced
      // before its beat.)
      const z = THREE.MathUtils.degToRad(day.az);
      dir.set(Math.sin(z) * Math.cos(elev), Math.sin(elev), -Math.cos(z) * Math.cos(elev));
    }
    if (this.cart) dir.copy(MOON);
    if (this.ship) dir.copy(STAR);
    this.sunDir.copy(dir);
    // (Once the sun is down, what light there is comes from higher up.)
    if (day.elev < 3 && !this.cart && !this.ship) { this.sunDir.y = Math.sin(THREE.MathUtils.degToRad(3 + (3 - day.elev) * 2.5)); this.sunDir.normalize(); }
    // (From where the train is, not from where the line starts: this runs after the camera has moved.)
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 200);
    AIR.sunDir.value.copy(dir);
    AIR.stars.value = day.stars;
    this.night = THREE.MathUtils.clamp((12 - day.elev) / 12, 0, 1);
    this.lampsNow.setRGB(1, 0.7, 0.4).multiplyScalar(0.05 * THREE.MathUtils.clamp((1 - day.elev) / 5, 0, 1));
    LAMPS.value.copy(this.lampsNow);
    if (this.phys) {
      // Physical sky: the sun's height sets the colour; haze thickens towards evening.
      this.phys.setSun(dir);
      AIR.sun.value.copy(sunC).multiplyScalar(inten * 1.1);
      AIR.zenith.value.copy(sky);
      AIR.horizon.value.copy(hor);
      AIR.glow.value.copy(sunC).multiplyScalar(0.4 + 0.12 * inten);
      AIR.above.value.copy(sky).lerp(hor, 0.45).multiplyScalar(0.8);
      AIR.below.value.copy(hor).lerp(sunC, 0.4).multiply(GRASSY).multiplyScalar(0.6 + 0.3 * inten);
      AIR.haze.value = this.fog.density;
      // Open the iris as the sun gets low, as a camera would; the clouds move on as the song does.
      this.renderer.toneMappingExposure = 1.14 + 0.34 * THREE.MathUtils.clamp((30 - THREE.MathUtils.radToDeg(elev)) / 25, 0, 1) + 0.1 * day.stars + 0.3 * (w?.cloud ?? 0);
      AIR.cover.value = 0.45 + 0.5 * (w?.cloud ?? 0); AIR.shade.value = 0.3 + 0.5 * (w?.cloud ?? 0);
      this.phys.drift.value = u * 26000;
      AIR.wind.value.set(u * 1400, u * 500); // cloud shadows cross the fields as the song goes by
      // The light from all round is baked again when it has changed by a fifth, not on every step.
      const all = hor.r + hor.g + hor.b + sky.r + sky.g + sky.b, changed = Math.abs(Math.log(all / this.lastEnvLight)) > 0.2;
      if (FLAGS.env && (Math.abs(u - this.lastEnvU) > 0.04 || this.lastEnvU < 0 || changed)) {
        this.lastEnvU = u; this.lastEnvLight = all;
        try {
          // Re-bake into the same target: a new texture would make every material rebuild its shader.
          const reuse = this.envRT && this.lastEnvU >= 0 && this.scene.environment === this.envRT.texture ? this.envRT : null;
          this.toScreen(() => { this.envRT = this.pmrem!.fromScene(this.envScene, 0.02, 0.1, 100, { renderTarget: reuse } as any); });
          if (this.scene.environment !== this.envRT!.texture) this.scene.environment = this.envRT!.texture;
          perf.mark('sky reflections re-baked');
          this.scene.environmentIntensity = 0.68; // (clear light and shade: the sun does the work)
        } catch { /* reflections stay as they were */ }
      }
    }
    this.sun.color.copy(sunC);
    this.sun.intensity = inten * 1.35;
    if (this.cart) { this.sun.color.set(0xa9c0ff); this.sun.intensity = 1.5; this.renderer.toneMappingExposure = 1.05; }
    if (this.ship) { this.sun.intensity = 3.6; this.renderer.toneMappingExposure = 0.95; }
    this.baseSun = this.sun.intensity;
    this.hemi.color.copy(sky).lerp(new THREE.Color(0xffffff), 0.35);
    this.hemi.groundColor.set(0xa89f80).lerp(sunC, 0.15);
    this.hemi.intensity = this.ship ? 0.06 : this.cart ? 0.75 : this.phys ? 0 : 1.3 + 0.4 * (inten / 2.3);
    this.baseHemi = this.hemi.intensity;
    // (Other rides light their leaves with the hemisphere above, plus a little of what surrounds them.)
    if (!this.phys) { AIR.above.value.copy(sky).multiplyScalar(0.25); AIR.below.value.copy(sky).multiplyScalar(0.08); }
    this.exposure = this.renderer.toneMappingExposure; this.underground();
    (this.sunDisc.material as THREE.MeshBasicMaterial).color.copy(sunC).lerp(new THREE.Color(0xffffff), 0.5);
    this.sunDisc.userData.dir = dir;

    if (this.phys) return; // (the painted dome below is for the other rides)
    const pos = this.sky.geometry.getAttribute('position');
    const tmp = new THREE.Color();
    const sunTint = sunC.clone();
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
      const e = y / 3000;
      tmp.copy(hor).lerp(sky, Math.pow(Math.max(0, e), 0.55));
      // Glow around the sun.
      const d = (x * dir.x + y * dir.y + z * dir.z) / 3000;
      if (d > 0.6) tmp.lerp(sunTint, Math.pow((d - 0.6) / 0.4, 3) * 0.6);
      if (e < 0) tmp.copy(hor).multiplyScalar(0.92);
      this.skyColors.setXYZ(k, tmp.r, tmp.g, tmp.b);
    }
    this.skyColors.needsUpdate = true;
  }

  // ------------------------------------------------------------------ ground
  private groundTexture(theme: Pack['themes'][number]): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 1024;
    const g = c.getContext('2d')!;
    g.fillStyle = theme.ground.base;
    g.fillRect(0, 0, c.width, c.height);
    let seed = theme.name.length * 977;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // Field patches: rows of rectangles of varying size (x = along track, y = depth).
    let y = 0;
    while (y < c.height) {
      const h = 20 + rnd() * 90;
      let x = 0;
      while (x < c.width) {
        const w = 40 + rnd() * 160;
        g.fillStyle = theme.ground.stripes[Math.floor(rnd() * theme.ground.stripes.length)];
        g.fillRect(x, y, w - 1, h - 1);
        if (theme.ground.rows && rnd() < 0.5) {
          g.strokeStyle = 'rgba(60,70,30,0.35)';
          g.lineWidth = 1;
          for (let k = x + 3; k < x + w - 2; k += 4) { g.beginPath(); g.moveTo(k, y + 1); g.lineTo(k, y + h - 2); g.stroke(); }
        }
        x += w;
      }
      y += h;
    }
    // Soft noise.
    const img = g.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rnd() - 0.5) * 14;
      img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, 3);
    return t;
  }

  private buildGround() {
    for (const th of this.pack.themes) {
      this.groundMats.set(th.name, FLAGS.procedural && this.cart ? makeNightGround(th.name === 'inferno') : FLAGS.procedural ? makeGroundMaterial(this.groundTexture(th)) : new THREE.MeshStandardMaterial({ map: this.groundTexture(th) }));
    }
    // Both sides of the line: the main view (-z) and the other window (+z).
    const geo = new THREE.PlaneGeometry(TILE, 5200);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, 40);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(geo, this.groundMats.values().next().value!);
      m.renderOrder = -5;
      m.receiveShadow = true;
      this.tiles.push({ mesh: m, index: -999 });
      this.scene.add(m);
    }
  }

  /** The grass and flowers beside the line (render/meadow.ts). */
  private meadow: Meadow | null = null;
  private buildGrass() {
    this.meadow = new Meadow(x => !!this.branches?.runsAt(x), this.cart ? 0.35 : 1, this.pack.lines ? (x, d) => !!this.branches?.covers(x, d, 0.1) : undefined);
    this.scene.add(this.meadow.group);
  }

  private nightRun = false;
  private lampsNow = new THREE.Color(0, 0, 0);
  private carT = 0;
  private lastEnvLight = 1;
  private buildTrack() {
    // Our own track bed under the carriage, mostly hidden.
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(800, 4).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6e675d }));
    bed.position.set(0, 0.05, 0);
    this.scene.add(bed);
    // The next track, and branch lines beside it: more of them in towns and yards than in the country (render/branches.ts).
    this.branches = new BranchLines(x => this.themeForX(x), this.pack.lines);
    this.scene.add(this.branches.group);
    // Contact and catenary wire over the line beside ours, out of sight unless you look up.
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x1c1e20 });
    const w = new THREE.Mesh(new THREE.BoxGeometry(800, 0.02, 0.02), wireMat);
    // (A pack's own lines: over the one its poles stand beside, the furthest that is always there.)
    w.position.set(0, 6.1, this.pack.lines ? Math.min(...this.pack.lines.filter(l => l.main).map(l => l.z)) - 0.15 : -4.45);
    this.scene.add(w);
    this.followers.push(w);
    if (this.phys) {
      this.wires = new Wires();
      this.horizon = new Horizon();
      this.scene.add(this.wires.mesh, this.horizon.group);
    }
    this.followers.push(bed);
  }

  // ------------------------------------------------------------------ carriage
  private carriage: Carriage | null = null;
  private horizon: Horizon | null = null;
  private wires: Wires | null = null;
  /** Every wired pole standing now (the spawner knows). */
  poles: (() => { model: string; x: number; y: number; z: number; sy: number; sz: number }[]) | null = null;
  private buildCabin() {
    this.carriage = buildCarriage(this.pack);
    this.train.add(this.carriage.group);
  }

  // ------------------------------------------------------------------ fairground track (the car is render/cart.ts)
  /** The coaster track: rails, sleepers and trestles, rebuilt under and ahead of the cart each frame. */
  private coaster: { rails: THREE.InstancedMesh; ties: THREE.InstancedMesh; posts: THREE.InstancedMesh } | null = null;
  private static readonly SEG = 1.2;
  private static readonly NSEG = 110;
  private buildCoaster() {
    const iron = new THREE.MeshStandardMaterial({ color: 0x3a3236, roughness: 0.45, metalness: 0.7, emissive: 0x120608 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x2c2420, roughness: 0.9, emissive: 0x0a0605 });
    const N = World.NSEG;
    const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(World.SEG + 0.02, 0.09, 0.08), iron, 2 * N);
    const ties = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.07, 1.25), wood, N);
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 1, 0.2).translate(0, 0.5, 0), wood, N);
    for (const m of [rails, ties, posts]) { m.frustumCulled = false; this.scene.add(m); }
    this.coaster = { rails, ties, posts };
  }
  private updateCoaster(rig: CameraRig, trainX: number) {
    const c = this.coaster;
    if (!c || !rig.heightAt) return;
    const S = World.SEG, N = World.NSEG;
    const H = (x: number) => rig.heightAt!(rig.timeAtTravel(x));
    const k0 = Math.floor((trainX - 45) / S);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
    let np = 0;
    let h0 = H(k0 * S);
    for (let i = 0; i < N; i++) {
      const xa = (k0 + i) * S, h1 = H(xa + S);
      const ang = Math.atan2(h1 - h0, S);
      q.setFromAxisAngle(ZAX, ang);
      const xm = xa + S / 2, hm = (h0 + h1) / 2 - 0.06;
      sc.set(1 / Math.cos(ang), 1, 1);
      for (const [j, z] of [[0, -0.45], [1, 0.45]] as const) c.rails.setMatrixAt(2 * i + j, m4.compose(p.set(xm, hm, z), q, sc));
      sc.set(1, 1, 1);
      c.ties.setMatrixAt(i, m4.compose(p.set(xa, h0 - 0.12, 0), q, sc));
      // A trestle every few sleepers, down to the ground.
      if ((k0 + i) % 4 === 0 && h0 > 0.5) {
        q.identity();
        c.posts.setMatrixAt(np++, m4.compose(p.set(xa, 0, 0), q, sc.set(1, h0 - 0.15, 1)));
        sc.set(1, 1, 1);
      }
      h0 = h1;
    }
    c.posts.count = np;
    c.rails.instanceMatrix.needsUpdate = c.ties.instanceMatrix.needsUpdate = c.posts.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ storm (render/storm.ts drives it)
  private baseFog = new THREE.Color();
  private baseHemi = 1;
  private baseSun = 1;
  private stormCol = new THREE.Color();
  /** What a tunnel does to the daylight just worked out: the sun and sky go, the carriage's lamps show, and the eye opens (and takes a moment to close again). */
  private underground() {
    if (!this.tunnel || !this.phys) return;
    // (Only this side of the train is in the hill: the other window's worlds keep their daylight.)
    const here = THREE.MathUtils.smoothstep(Math.cos(this.facing), -0.35, 0.3), dark = this.tunnel.dark * here, glare = this.tunnel.glare * here;
    CAVE.value = dark;
    this.sun.intensity = this.baseSun * (1 - dark);
    this.scene.environmentIntensity = 0.68 * (1 - 0.94 * dark) * (1 + 0.5 * glare);
    LAMPS.value.copy(this.lampsNow).lerp(CARRIAGE_LIT, dark);
    this.renderer.toneMappingExposure = this.exposure * (1 + 0.3 * dark + 0.9 * glare);
  }

  /**
   * Lightning and the pulse: `flash` 0..1 lights the sky, the fog and every surface for a moment;
   * `pulse` 0..1 throbs the sky and the fog towards `colour` (the beat, the blood).
   */
  setStorm(flash: number, pulse: number, colour: THREE.Color) {
    const m = this.sky.material as THREE.MeshBasicMaterial;
    m.color.setRGB(1, 1, 1).lerp(colour, Math.min(1, pulse * 0.7)).multiplyScalar(1 + pulse * 0.6 + flash * 3);
    this.stormCol.copy(this.baseFog).lerp(colour, Math.min(1, pulse * 0.55));
    this.stormCol.lerp(FLASH, Math.min(1, flash * 0.7));
    this.fog.color.copy(this.stormCol);
    if (!this.ship) (this.scene.background as THREE.Color).copy(this.stormCol);
    this.hemi.intensity = this.baseHemi * (1 + pulse * 0.35 + flash * (this.cart ? 2.5 : 5));
    // Under a roof the moon is gone and the light is what the candles give.
    const roof = this.house?.inside ?? 0;
    if (this.house) {
      this.sun.intensity = this.baseSun * (1 - roof);
      this.scene.environmentIntensity = 0.8 - 0.55 * roof;
      this.hemi.intensity *= 1 - 0.45 * roof;
      this.hemi.color.set(0x9fb2e6).lerp(CANDLE, roof);
      this.hemi.groundColor.set(0x4a2a24).lerp(CANDLE, roof * 0.7);
    }
  }

  // ------------------------------------------------------------------ stations
  stationBoard(x: number, info: StationInfo, opts: { end?: boolean; trackside?: boolean } = {}) {
    const grp = new THREE.Group();
    grp.position.x = x;
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x8d9497, emissive: 0x2a2d2f });
    // (A launch-screen ride has no platforms: its landing card floats too.)
    const screen = opts.end ? this.pack.end?.template === 'arrival-screen' : this.launch;
    // (A ghost-gate ride has no platforms either: every card is the fairground sign.)
    const gate = !screen && this.spooky && (!opts.end || this.pack.end?.template === 'ghost-gate');
    if (screen) this.launchScreen(grp, World.LAUNCH_Z);
    else if (gate) { this.ghostGate(grp, -8.3, !!opts.end); canopyMat.color.set(0x1a1016); canopyMat.emissive.set(0x0a0408); }
    else if (!opts.trackside) this.platform(grp, canopyMat);
    else {
      // The title card: a lineside goods shed, its name board fixed to the wall facing the line.
      const pad = new THREE.Mesh(new THREE.BoxGeometry(22, 0.1, 4), new THREE.MeshStandardMaterial({ color: this.ship ? 0x5b6168 : 0x9d968a }));
      pad.position.set(0, 0.05, -6.3);
      grp.add(pad);
      const shed = new THREE.Mesh(new THREE.BoxGeometry(18, 5.6, 6), new THREE.MeshStandardMaterial({ color: this.ship ? 0x8d949c : 0xd8c9a8, roughness: this.ship ? 0.5 : 0.9, metalness: this.ship ? 0.6 : 0 }));
      shed.position.set(0, 2.8, -8.3 - 3);
      grp.add(shed);
      const sr = new THREE.Mesh(new THREE.BoxGeometry(18.6, 0.35, 6.8), new THREE.MeshStandardMaterial({ color: this.ship ? 0x3e5f86 : 0xa75a3c }));
      sr.position.set(0, 5.75, -8.3 - 3);
      grp.add(sr);
    }
    // The name board is fixed flat to a wall: the shed's, or the station building's (on the
    // starship's launch, the face of a floating screen).
    this.boardOnWall(grp, info, gate ? { ...opts, trackside: !opts.end } : opts, screen ? new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.35, metalness: 0.8 }) : canopyMat, screen ? World.LAUNCH_Z + 0.1 : gate || opts.trackside ? -8.3 : -11.5);
    // Riding facing forward (VIEW.ahead), the card is seen at a steep angle: turn it to face the
    // rider, about the middle of its wall.
    const yaw = THREE.MathUtils.degToRad(this.pack.rig.startYaw ?? 0);
    if (Math.abs(yaw) > 0.5 && !screen) {
      const zc = gate || opts.trackside ? -8.3 : -11.5;
      grp.rotation.y = -yaw;
      grp.position.x += zc * Math.sin(yaw);
      grp.position.z = zc - zc * Math.cos(yaw);
    }
    this.stations.add(grp);
    return grp;
  }

  /** The title card is the floating launch screen (pack.title.template), not a station board. */
  private get launch() { return this.pack.title.template === 'launch-screen'; }
  /** The title card is the fairground ghost-train sign. */
  private get spooky() { return this.pack.title.template === 'ghost-gate'; }
  /** How high the ride waits above the ground (a coaster's station height). */
  private get lift() { return this.pack.rig.coaster?.low ?? 0; }

  /**
   * The ghost train's sign: a tall black fascia on two crooked posts, the name board on its face,
   * chaser bulbs round the edge (they run in update()), a skull on top between two jack-o'-lanterns,
   * and a tattered bunting of pennants. The ride waits beside it, lap bar down.
   */
  private ghostGate(grp: THREE.Group, z: number, end: boolean) {
    const eye = this.pack.rig.eyeHeight + this.lift;
    const cy = eye + (end ? 1.3 : 0.35) + 0.5;
    const W = 13.5, H = end ? 7 : 6.2;
    const wood = new THREE.MeshStandardMaterial({ color: 0x2a1c22, roughness: 0.9, emissive: 0x0c0508 });
    const paint = new THREE.MeshStandardMaterial({ color: 0x3a1430, roughness: 0.7, emissive: 0x12040e });
    const bone = new THREE.MeshStandardMaterial({ color: 0xe0d6bc, roughness: 0.6, emissive: 0x2a2620 });
    const orange = new THREE.MeshStandardMaterial({ color: 0xe0661a, roughness: 0.6, emissive: 0x401400 });
    const lamp = (c: number) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.4), paint);
    fascia.position.set(0.7, cy, z - 0.3);
    grp.add(fascia);
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, cy + H / 2 + 1, 0.45), wood);
      post.position.set(0.7 + sx * (W / 2 + 0.1), (cy + H / 2 + 1) / 2, z - 0.3);
      post.rotation.z = sx * 0.035;
      grp.add(post);
      // A jack-o'-lantern on each post top.
      const pk = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 10).scale(1.2, 0.9, 1.2), orange);
      pk.position.set(post.position.x, cy + H / 2 + 1.6, z - 0.3);
      grp.add(pk);
      for (const ex of [-0.28, 0.28]) {
        const e = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.22, 3), lamp(0xffc040));
        e.position.set(pk.position.x + ex, pk.position.y + 0.15, z - 0.3 + 0.88);
        e.rotation.z = Math.PI;
        grp.add(e);
      }
      const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.05), lamp(0xffc040));
      mouth.position.set(pk.position.x, pk.position.y - 0.25, z - 0.3 + 0.9);
      grp.add(mouth);
    }
    // The skull on top, eyes lit red.
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1.1, 18, 12).scale(1, 0.95, 0.9), bone);
    skull.position.set(0.7, cy + H / 2 + 1.1, z - 0.2);
    grp.add(skull);
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.45, 0.8), bone);
    jaw.position.set(0.7, cy + H / 2 + 0.25, z - 0.1);
    grp.add(jaw);
    for (const ex of [-0.4, 0.4]) {
      const eye_ = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), lamp(0xff2a10));
      eye_.position.set(0.7 + ex, cy + H / 2 + 1.15, z + 0.55);
      grp.add(eye_);
    }
    // Chaser bulbs round the edge of the fascia.
    const per = 2 * (W + H), n = 56;
    for (let i = 0; i < n; i++) {
      let d = (i / n) * per, x: number, y: number;
      if (d < W) { x = -W / 2 + d; y = H / 2; } else if ((d -= W) < H) { x = W / 2; y = H / 2 - d; } else if ((d -= H) < W) { x = W / 2 - d; y = -H / 2; } else { d -= W; x = -W / 2; y = -H / 2 + d; }
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), lamp(i % 2 ? 0xffb030 : 0xff5a20));
      b.position.set(0.7 + x * 0.97, cy + y * 0.96, z - 0.05);
      b.userData.chase = i;
      this.blinkers.push(b);
      grp.add(b);
    }
    // Tattered pennants strung from post to post above the sign.
    for (let i = 0; i < 14; i++) {
      const u = i / 13, x = 0.7 - W / 2 + u * W, y = cy + H / 2 + 0.6 - Math.sin(u * Math.PI) * 0.5;
      const flag = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.6, 3).rotateZ(Math.PI), lamp(i % 3 === 0 ? 0x5a1a70 : i % 3 === 1 ? 0xd05010 : 0x1a1a1a));
      flag.position.set(x, y - 0.3, z + 0.05);
      grp.add(flag);
    }
  }

  /** Floating things on the launch (the screen): they bob and sway gently in update(). */
  private floaters: { o: THREE.Object3D; y: number; ph: number }[] = [];

  /**
   * The starship's title card: a big screen hanging in space beside the launch, the song's name on
   * it, a T-minus countdown above, a countdown dial beside, a bezel with light strips, antennas
   * with blinking tips, and little thruster pods underneath keeping it up. It bobs as it waits.
   */
  /** How far out the launch screen hangs: beyond the gate struts, so nothing passes in front. */
  static readonly LAUNCH_Z = -14;
  private launchScreen(grp: THREE.Group, z: number) {
    const float = new THREE.Group();
    const eye = this.pack.rig.eyeHeight;
    const cy = eye + 0.35 + 0.6;
    const bezel = new THREE.MeshStandardMaterial({ color: 0x232b38, roughness: 0.3, metalness: 0.85 });
    const glow = (c: number) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false, fog: false });
    const W = 12.6, H = 5.4;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.7), bezel);
    body.position.set(0.7, cy, z - 0.45);
    float.add(body);
    // Light strips round the bezel.
    for (const [w, h, x, y] of [[W, 0.08, 0.7, cy + H / 2], [W, 0.08, 0.7, cy - H / 2], [0.08, H, 0.7 - W / 2, cy], [0.08, H, 0.7 + W / 2, cy]] as const) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.76), glow(0x5ff0ff));
      s.position.set(x, y, z - 0.45);
      float.add(s);
    }
    // Antennas with blinking tips (blink() below).
    for (const sx of [-1, 1]) {
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 2.4, 6), bezel);
      a.position.set(0.7 + sx * (W / 2 - 1), cy + H / 2 + 1.2, z - 0.45);
      a.rotation.z = -sx * 0.25;
      float.add(a);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), glow(0xff3b3b));
      tip.position.set(0.7 + sx * (W / 2 - 1) + sx * 0.3, cy + H / 2 + 2.35, z - 0.45);
      tip.userData.blink = sx > 0 ? 0 : 0.5;
      this.blinkers.push(tip);
      float.add(tip);
    }
    // Thruster pods underneath, each with a soft glowing cone of exhaust.
    for (const sx of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 1.1, 14), bezel);
      pod.position.set(0.7 + sx * 3.8, cy - H / 2 - 0.6, z - 0.45);
      float.add(pod);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.8, 14, 1, true).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.55, toneMapped: false, depthWrite: false, fog: false }));
      flame.position.set(pod.position.x, pod.position.y - 1.4, pod.position.z);
      this.blinkers.push(flame);
      flame.userData.flame = true;
      float.add(flame);
    }
    grp.add(float);
    // The whole card bobs (the board and dial are added to grp after this).
    this.floaters.push({ o: grp, y: 0, ph: Math.random() * 6 });
  }
  private blinkers: THREE.Object3D[] = [];
  private platform(grp: THREE.Group, canopyMat: THREE.Material) {
    // Platform along the window side.
    const plat = new THREE.Mesh(new THREE.BoxGeometry(180, 1.1, 5.5), new THREE.MeshStandardMaterial({ color: this.ship ? 0x6f767e : 0xbdb5a3 }));
    plat.position.set(0, 0.55, -2.35 - 2.75 - 0.4);
    grp.add(plat);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(180, 0.06, 0.4), new THREE.MeshStandardMaterial({ color: 0xe8d36a }));
    edge.position.set(0, 1.13, -2.9);
    grp.add(edge);
    // Canopy.
    for (let k = -4; k <= 4; k++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.4, 0.18), canopyMat);
      post.position.set(k * 9 + 4.5, 3.3, -7.6);
      grp.add(post);
    }
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(84, 0.2, 4.6), canopyMat);
    canopy.position.set(0, 5.55, -7.4);
    canopy.rotation.x = 0.06;
    grp.add(canopy);
    // Station building behind the platform.
    const bldg = new THREE.Mesh(new THREE.BoxGeometry(34, 7, 9), new THREE.MeshStandardMaterial({ color: this.ship ? 0x9da2a8 : 0xe1d2b2 }));
    bldg.position.set(-6, 3.5, -16);
    grp.add(bldg);
    const bRoof = new THREE.Mesh(new THREE.BoxGeometry(35, 0.6, 10), new THREE.MeshStandardMaterial({ color: this.ship ? 0x3e5f86 : 0xa75a3c }));
    bRoof.position.set(-6, 7.2, -16);
    grp.add(bRoof);
  }

  private boardOnWall(grp: THREE.Group, info: StationInfo, opts: { end?: boolean; trackside?: boolean }, canopyMat: THREE.Material, wallZ: number) {
    const z = wallZ + 0.1;
    // The board itself, screwed to the wall, facing the train.
    const tex = this.boardTexture(info, !!opts.end);
    const bw = opts.end ? 7.4 : opts.trackside ? 7.2 : 6.4, bh = bw * (tex.image.height / tex.image.width);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshBasicMaterial({ map: tex, fog: false, toneMapped: false }));
    const cy = this.pack.rig.eyeHeight + this.lift + (opts.trackside ? 0.35 : 1.3);
    board.position.set(0, cy, z);
    grp.add(board);
    const back = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.12, bh + 0.12, 0.08), canopyMat);
    back.position.set(0, cy, z - 0.06);
    grp.add(back);
    // On the landing and the title stop: a departures strip above the name board and a platform
    // clock beside it. On the landing the strip shows the machine being tested (the dynamometer),
    // on the title stop the wait while the line ahead is read.
    if (!opts.end) {
      const dw = bw, dh = 0.8;
      this.depCanvas = document.createElement('canvas');
      this.depCanvas.width = 1400; this.depCanvas.height = Math.round(1400 * dh / dw);
      this.depTex = new THREE.CanvasTexture(this.depCanvas);
      this.depTex.colorSpace = THREE.SRGBColorSpace;
      this.depText = '';
      this.setDeparture('Waiting for a clear line');
      const dep = new THREE.Mesh(new THREE.PlaneGeometry(dw, dh), new THREE.MeshBasicMaterial({ map: this.depTex, fog: false, toneMapped: false }));
      dep.position.set(0, cy + bh / 2 + 0.25 + dh / 2, z);
      grp.add(dep);
      const dback = new THREE.Mesh(new THREE.BoxGeometry(dw + 0.12, dh + 0.12, 0.08), canopyMat);
      dback.position.set(0, dep.position.y, z - 0.06);
      grp.add(dback);
      this.clockCanvas = document.createElement('canvas');
      this.clockCanvas.width = this.clockCanvas.height = 256;
      this.clockTex = new THREE.CanvasTexture(this.clockCanvas);
      this.clockTex.colorSpace = THREE.SRGBColorSpace;
      this.clockSec = -1; this.clockDrawn = '';
      this.drawClock();
      // To the right of the board, clear of the window pillar in the angled start view (the cover
      // art, when there is some, hangs on the left).
      const cx = bw / 2 + 1.4;
      const face = new THREE.Mesh(new THREE.CircleGeometry(1.05, 48), new THREE.MeshBasicMaterial({ map: this.clockTex, fog: false, toneMapped: false }));
      face.position.set(cx, cy, z + 0.12);
      grp.add(face);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.16, 0.2, 48).rotateX(Math.PI / 2), canopyMat);
      rim.position.set(cx, cy, z);
      grp.add(rim);
    }
    // Cover art as a poster on the station wall.
    if (info.art) {
      const at = new THREE.Texture(info.art);
      at.colorSpace = THREE.SRGBColorSpace;
      at.needsUpdate = true;
      const poster = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), new THREE.MeshBasicMaterial({ map: at, toneMapped: false }));
      poster.position.set(9, 3.6, -11.45);
      grp.add(poster);
      const pf = new THREE.Mesh(new THREE.BoxGeometry(3.5, 3.5, 0.1), canopyMat);
      pf.position.set(9, 3.6, -11.52);
      if (opts.trackside) { poster.position.set(-(bw / 2 + 1.9), cy, z); pf.position.set(-(bw / 2 + 1.9), cy, z - 0.06); }
      grp.add(pf);
    }
  }

  /**
   * Every picture on the graphics card, whoever made it: three frees one only when told to, and the effects, shadows,
   * painted skies and signs each keep their own. The renderer outlives the ride, so the list goes with it.
   */
  private onCard(): Set<THREE.Texture> {
    const info = this.renderer.info as any;
    if (!info.onCard) {
      const live: Set<THREE.Texture> = info.onCard = new Set<THREE.Texture>(), made = info.createTexture, gone = info.destroyTexture;
      info.createTexture = function (t: THREE.Texture) { live.add(t); return made.call(this, t); };
      info.destroyTexture = function (t: THREE.Texture) { live.delete(t); return gone.call(this, t); };
    }
    return info.onCard;
  }

  dispose() {
    this.pipeline?.dispose();
    this.pipeline = null;
    this.scene.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = (m as any).material;
      if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x: THREE.Material) => x.dispose());
    });
    this.scene.clear();
    // All of it goes, or a few swaps fill the card (some 350 MB each). What the next ride shares (the noise) is sent again when it is used.
    for (const t of [...this.onCard()] as THREE.Texture[]) (((t as any).renderTarget as THREE.RenderTarget | null) ?? t).dispose();
  }

  private depCanvas: HTMLCanvasElement | null = null;
  private depTex: THREE.CanvasTexture | null = null;
  private depText = '';
  private clockCanvas: HTMLCanvasElement | null = null;
  private clockTex: THREE.CanvasTexture | null = null;
  private clockSec = -1;
  private countdown: number | null = null;
  private clockDrawn = '';

  /**
   * The departures strip: amber dot-matrix text, redrawn only when it changes. With `progress`
   * (0..1), a completion bar fills it from the left, inverting the text as it passes.
   */
  setDeparture(text: string, progress: number | null = null) {
    // The clock counts the same seconds down on its face.
    const n = /(\d+)s$/.exec(text)?.[1];
    this.countdown = n ? Number(n) : text === 'Departing' ? 0 : null;
    const c = this.depCanvas;
    const key = progress === null ? text : `${text}|${Math.round(progress * 100)}`;
    if (!c || !this.depTex || key === this.depText) return;
    this.depText = key;
    const g = c.getContext('2d')!;
    g.fillStyle = '#111312';
    g.fillRect(0, 0, c.width, c.height);
    g.font = `700 ${Math.round(c.height * 0.5)}px ui-monospace, "Courier New", monospace`;
    g.textBaseline = 'middle';
    g.fillStyle = this.launch ? '#5ff0ff' : this.spooky ? '#ff6a1a' : '#ffb22e';
    g.shadowColor = this.launch ? '#00c8ff' : this.spooky ? '#ff2a00' : '#ff9a00'; g.shadowBlur = 14;
    g.textAlign = 'left';
    g.fillText(this.launch ? 'LAUNCH' : this.spooky ? 'GHOST TRAIN' : 'PLATFORM 1', 40, c.height / 2);
    g.textAlign = 'right';
    const label = this.launch ? 'LAUNCH' : this.spooky ? 'GHOST TRAIN' : 'PLATFORM 1';
    const room = c.width - 120 - g.measureText(label).width;
    const words = this.launch ? launchText(text, this.countdown) : this.spooky ? spookyText(text, this.countdown) : text.toUpperCase();
    const labelFont = g.font;
    let fs = Math.round(c.height * 0.5);
    while (g.measureText(words).width > room && fs > 16) { fs -= 2; g.font = `700 ${fs}px ui-monospace, "Courier New", monospace`; }
    g.fillText(words, c.width - 40, c.height / 2);
    g.shadowBlur = 0;
    if (progress !== null) {
      // The bar, lit in the strip's colour, with the words cut out of it in the dark.
      const ink = g.fillStyle as string;
      g.save();
      g.beginPath(); g.rect(0, 0, c.width * Math.min(1, Math.max(0, progress)), c.height); g.clip();
      g.fillStyle = ink; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#111312';
      const wordsFont = g.font;
      g.font = labelFont; g.textAlign = 'left'; g.fillText(label, 40, c.height / 2);
      g.font = wordsFont; g.textAlign = 'right'; g.fillText(words, c.width - 40, c.height / 2);
      g.restore();
    }
    // The dot-matrix grain.
    g.fillStyle = 'rgba(0,0,0,0.35)';
    for (let x = 0; x < c.width; x += 6) g.fillRect(x, 0, 2, c.height);
    for (let y = 0; y < c.height; y += 6) g.fillRect(0, y, c.width, 2);
    this.depTex.needsUpdate = true;
  }

  /** The platform clock: the real time on your machine, with a sweeping red second hand. */
  private drawClock() {
    const c = this.clockCanvas;
    if (!c || !this.clockTex) return;
    const now = new Date();
    const sec = now.getSeconds();
    const key = sec + ':' + this.countdown;
    if (key === this.clockDrawn) return;
    this.clockDrawn = key;
    this.clockSec = sec;
    const g = c.getContext('2d')!, r = c.width / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (this.launch) { this.drawDial(g, r); this.clockTex.needsUpdate = true; return; }
    const ink = this.spooky ? '#ff8a2a' : '#1b1d20';
    g.fillStyle = this.spooky ? '#140a10' : '#f4f1e8';
    g.fillRect(0, 0, c.width, c.height);
    g.translate(r, r);
    g.fillStyle = ink;
    for (let i = 0; i < 60; i++) {
      g.save(); g.rotate((i / 60) * Math.PI * 2);
      if (i % 5 === 0) g.fillRect(-4, -r + 10, 8, 26); else g.fillRect(-1.5, -r + 10, 3, 9);
      g.restore();
    }
    // A departure countdown: a red wedge from twelve o'clock, one second per tick, shrinking to
    // nothing as the train pulls away, with the seconds in a window under the hands.
    if (this.countdown !== null) {
      const left = Math.min(60, this.countdown);
      g.beginPath(); g.moveTo(0, 0);
      g.arc(0, 0, r - 40, -Math.PI / 2, -Math.PI / 2 + (left / 60) * Math.PI * 2);
      g.closePath(); g.fillStyle = 'rgba(200,36,29,0.28)'; g.fill();
      g.fillStyle = '#111312'; g.fillRect(-46, r * 0.32, 92, 44);
      g.font = '700 34px ui-monospace, "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#ffb22e'; g.fillText(left > 0 ? String(left) : 'GO', 0, r * 0.32 + 23);
    }
    const hand = (a: number, len: number, w: number, col: string) => {
      g.save(); g.rotate(a); g.fillStyle = col; g.fillRect(-w / 2, -len, w, len + 18); g.restore();
    };
    const m = now.getMinutes() + sec / 60, h = (now.getHours() % 12) + m / 60;
    hand((h / 12) * Math.PI * 2, r * 0.5, 12, ink);
    hand((m / 60) * Math.PI * 2, r * 0.78, 8, ink);
    hand((sec / 60) * Math.PI * 2, r * 0.82, 3, '#c8241d');
    g.beginPath(); g.arc(0, 0, 9, 0, Math.PI * 2); g.fillStyle = '#c8241d'; g.fill();
    this.clockTex.needsUpdate = true;
  }

  /** The starship's dial: a countdown ring that empties to lift-off, the seconds big in the middle. */
  private drawDial(g: CanvasRenderingContext2D, r: number) {
    g.fillStyle = '#06121f';
    g.fillRect(0, 0, r * 2, r * 2);
    g.translate(r, r);
    g.strokeStyle = 'rgba(95,240,255,0.25)'; g.lineWidth = 3;
    for (let i = 0; i < 60; i++) {
      g.save(); g.rotate((i / 60) * Math.PI * 2);
      g.beginPath(); g.moveTo(0, -r + 12); g.lineTo(0, -r + (i % 5 ? 20 : 34)); g.stroke();
      g.restore();
    }
    const left = this.countdown === null ? null : Math.min(60, this.countdown);
    g.lineWidth = 16; g.lineCap = 'round';
    g.strokeStyle = '#5ff0ff'; g.shadowColor = '#00c8ff'; g.shadowBlur = 16;
    g.beginPath();
    const frac = left === null ? (this.clockSec / 60) : left / 60;
    g.arc(0, 0, r - 52, -Math.PI / 2, -Math.PI / 2 + Math.max(0.001, frac) * Math.PI * 2);
    g.stroke();
    g.fillStyle = '#dffcff';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '700 30px ui-monospace, "Courier New", monospace';
    g.fillText('T-MINUS', 0, -34);
    g.font = '700 74px ui-monospace, "Courier New", monospace';
    g.fillText(left === null ? '--' : left > 0 ? String(left).padStart(2, '0') : 'GO', 0, 26);
    g.shadowBlur = 0;
  }

  private boardTexture(info: StationInfo, end: boolean): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 1400; c.height = end ? 620 : 420;
    const g = c.getContext('2d')!;
    g.fillStyle = this.launch ? '#06121f' : this.spooky ? '#140810' : '#1f3b5a';
    g.fillRect(0, 0, c.width, c.height);
    if (this.spooky) { g.shadowColor = '#ff3a00'; g.shadowBlur = 22; }
    if (this.launch) {
      // A screen, not a sign: faint scanlines and a cyan glow.
      g.fillStyle = 'rgba(95,240,255,0.06)';
      for (let y = 0; y < c.height; y += 8) g.fillRect(0, y, c.width, 3);
      g.shadowColor = '#5ff0ff'; g.shadowBlur = 18;
    }
    g.strokeStyle = this.launch ? '#5ff0ff' : this.spooky ? '#ff7a1a' : '#f2efe6';
    g.lineWidth = 12;
    g.strokeRect(22, 22, c.width - 44, c.height - 44);
    g.fillStyle = this.launch ? '#dffcff' : this.spooky ? '#ffd27a' : '#f2efe6';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const fit = (text: string, size: number, maxW: number, weight = '700') => {
      let s = size;
      const face = this.spooky ? 'Georgia, "Times New Roman", serif' : '"Helvetica Neue", Arial, sans-serif';
      do { g.font = `${this.spooky && weight === '700' ? 'italic 700' : weight} ${s}px ${face}`; s -= 4; } while (g.measureText(text).width > maxW && s > 20);
    };
    if (!end) {
      fit(info.name.toUpperCase(), 150, c.width - 120);
      g.fillText(info.name.toUpperCase(), c.width / 2, 170);
      fit(info.line2, 70, c.width - 160, '400');
      g.fillText(info.line2, c.width / 2, 310);
    } else {
      fit(info.name.toUpperCase(), 110, c.width - 120);
      g.fillText(info.name.toUpperCase(), c.width / 2, 120);
      fit(info.line2, 60, c.width - 160, '400');
      g.fillText(info.line2, c.width / 2, 250);
      if (info.line3) {
        g.font = 'italic 38px Georgia, serif';
        const words = info.line3.split(' ');
        let line = '', y = 380;
        for (const w of words) {
          if (g.measureText(line + w).width > c.width - 180) { g.fillText(line.trim(), c.width / 2, y); y += 54; line = ''; }
          line += w + ' ';
        }
        g.fillText(line.trim(), c.width / 2, y);
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  // ------------------------------------------------------------------ per frame
  update(s: number, rig: CameraRig, yaw: number, pitch: number, xr = false) {
    this.drawClock();
    if (this.floaters.length || this.blinkers.length) {
      const t = performance.now() / 1000;
      // (Cards taken down leave the list.)
      this.floaters = this.floaters.filter(f => f.o.parent);
      this.blinkers = this.blinkers.filter(b => b.parent?.parent?.parent);
      for (const f of this.floaters) { f.o.position.y = Math.sin(t * 0.9 + f.ph) * 0.18; f.o.rotation.z = Math.sin(t * 0.55 + f.ph) * 0.012; }
      for (const b of this.blinkers) {
        if (b.userData.flame) { b.scale.y = 0.85 + 0.3 * Math.abs(Math.sin(t * 23 + b.id)); continue; }
        if (b.userData.chase !== undefined) { b.visible = (Math.floor(t * 6) + b.userData.chase) % 3 !== 0; continue; }
        b.visible = ((t + b.userData.blink) % 1) < 0.5;
      }
    }
    // Turning right round, you lean across the aisle to the other window.
    if (!xr && this.pack.rig.lookYaw) this.head.position.z = (this.cart ? 0.3 : 1.55) * Math.max(0, -Math.cos(yaw)) ** 1.5;
    rig.pose(s, tmpPos, tmpQuat);
    this.train.position.copy(tmpPos);
    this.train.quaternion.copy(tmpQuat);
    if (!xr) this.camera.rotation.set(pitch, -yaw, 0); else this.camera.rotation.set(0, 0, 0);
    // A warp jump throws the field of view wide for a moment: the whoosh.
    const fov = this.baseFov * (1 + 0.32 * FX_UNIFORMS.warp.value);
    if (!xr && Math.abs(fov - this.camera.fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    // Motion blur: travel speed over a 1/60 s shutter, projected (uv per metre of depth).
    if (this.mode === 'train') {
      const v = rig.speedAt(s);
      const focal = 1 / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * this.camera.aspect);
      SU.speed.value = v;
      FX_UNIFORMS.blurK.value = v * (1 / 140) * focal * Math.cos(yaw) * (this.blurScale ?? 1);
      FX_UNIFORMS.blurDir.value.set(1, 0);
    } else FX_UNIFORMS.blurK.value = 0;
    const trainX = tmpPos.x;
    this.sky.position.set(trainX, 0, tmpPos.z);
    this.phys?.dome.position.set(trainX, 0, tmpPos.z);
    this.nightSky?.dome.position.set(trainX, 0, tmpPos.z);
    this.deep?.dome.position.set(trainX, this.pack.rig.eyeHeight, tmpPos.z);
    // Keep the shadow box centred on what the camera sees.
    this.sun.target.position.set(trainX, 0, tmpPos.z - 30);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 200);
    const d0 = this.sunDisc.userData.dir as THREE.Vector3 | undefined;
    if (d0) this.sunDisc.position.set(trainX + d0.x * 2800, d0.y * 2800, tmpPos.z + d0.z * 2800);
    if (this.mode !== 'train') return;
    this.updateCoaster(rig, trainX);
    for (const f of this.followers) f.position.x = trainX;
    this.branches?.update(trainX, rig, s, this.eye);
    if (this.carriage) this.carriage.rain.visible = SU.rain.value > 0.01 && (xr || Math.cos(yaw) > -0.75);
    this.meadow?.update(trainX, this.camera);
    this.horizon?.update(trainX);
    U_TIME.value = SU.showTime.value;
    this.house?.update(s, trainX);
    if (this.deep) { this.deep.update(s, Math.min(0.1, Math.max(0, SU.showTime.value - this.carT))); this.carT = SU.showTime.value; }
    if (this.car) {
      const dt = Math.min(0.1, Math.max(0, SU.showTime.value - this.carT));
      this.carT = SU.showTime.value;
      this.car.update(dt, 2 * Math.asin(THREE.MathUtils.clamp(tmpQuat.z, -1, 1)), SU.kick.value);
    }
    this.fires?.update([...(this.rides?.() ?? []), ...(this.house?.hall.visible ? [this.house.pools.group] : [])], trainX);
    this.weather?.update(s, yaw);
    if (this.crossing) {
      this.crossing.update(s, trainX);
      this.harbour?.update(s, trainX);
      this.river?.update(trainX);
      if (this.tunnel) {
        // In the hill the day goes, the carriage's lamps show, and the eye opens; coming out it takes a moment to close.
        this.facing = yaw;
        this.tunnel.update(s, trainX, this.crossing.bore, this.wallLamps?.(s) ?? []);
        this.underground();
        if (this.weather && this.tunnel.dark > 0.5) this.weather.group.visible = false;
      }
      if (this.crossing.water.visible) {
        this.crossing.setHulls(this.afloat?.(trainX) ?? []);
        const lit = this.lamps?.(trainX) ?? [];
        this.harbour?.lamps(lit);
        // (The water mirrors the nearest two dozen.)
        const far = (l: Lamp) => Math.abs(l.x - trainX) - l.z;
        this.crossing.setLamps(lit.sort((a, b) => far(a) - far(b)));
      }
    }
    if (this.wires && this.poles) this.wires.update(this.poles(), this.camera, this.renderer.domElement.height);
    // Ground tiles, themed by the section the train is in when it passes them.
    const first = Math.floor(trainX / TILE) - 3;
    for (let k = 0; k < this.tiles.length; k++) {
      const idx = first + k;
      const tile = this.tiles[((idx % this.tiles.length) + this.tiles.length) % this.tiles.length];
      if (tile.index !== idx) {
        tile.index = idx;
        tile.mesh.position.x = idx * TILE + TILE / 2;
        const mat = this.groundMats.get(this.themeForX(idx * TILE + TILE / 2)) ?? tile.mesh.material;
        if (mat !== tile.mesh.material) { tile.mesh.material = mat; perf.mark('ground re-themed'); }
      }
    }
  }

  /**
   * Build every shader the show will need ahead of time, so nothing compiles mid-ride. In three,
   * each InstancedMesh gets its own shader build, so a model's first appearance used to cost a
   * full build of the scenery material: the stutters at scene changes. Warm-up goes through every
   * pooled model, each ground theme and anything hidden until later (the other window's sky), one
   * object per frame so the landing and title cards stay smooth while it works.
   */
  warmup(extra: THREE.Object3D[] = []) {
    const jobs: (() => Promise<void>)[] = [];
    // three draws a see-through, two-sided surface twice, with two shaders that compileAsync never builds:
    // once is enough for ours, and half the work.
    const single = (o: THREE.Object3D) => { for (const mat of [(o as THREE.Mesh).material ?? []].flat()) if (mat.transparent && mat.side === THREE.DoubleSide) mat.forceSinglePass = true; };
    for (const o of [this.scene, ...extra]) o.traverse(single);
    // A shader is built for the targets it draws into, so build for the effects pipeline's scene pass
    // (built for the plain canvas, every one was built again, mid-ride, the first time it was seen).
    // three reads the renderer's current target throughout the build: render() steps round it.
    const compile = async (what: THREE.Object3D | THREE.Object3D[], alone = false) => {
      // (Several go in one call, listed under a stand-in parent without being moved from their own.)
      let o = what as THREE.Object3D;
      // Out of view counts as nothing to build, so nothing is culled while it builds.
      const culled: THREE.Object3D[] = [];
      for (const q of [what].flat()) q.traverse(m => {
        if (m.frustumCulled) { m.frustumCulled = false; culled.push(m); }
      });
      if (Array.isArray(what)) { o = new THREE.Group(); o.matrixWorldAutoUpdate = false; o.children = what; }
      const r = this.renderer, sp = (this.pipeline as any)?.scenePass;
      // (Two builds may overlap: they share the target, and the last one out puts it back.)
      if (sp) { this.building++; r.setRenderTarget(sp.renderTarget); r.setMRT(sp.getMRT()); }
      // (What to build is listed before the first wait, so the culling can go straight back.)
      const kids = o.children;
      if (alone) o.children = [];
      const built = r.compileAsync(o, this.camera, this.scene);
      o.children = kids;
      for (const m of culled) m.frustumCulled = true;
      try { await built; } catch { /* built when first drawn instead */ }
      if (sp && --this.building === 0) { r.setRenderTarget(null); r.setMRT(null); }
    };
    this.scene.traverse(o => {
      const pooled = o.userData.instances as Instances | undefined;
      if (pooled && !o.userData.warm) this.warmObjects.push({ o, begin: () => {
        // One unseen copy, shrunk to nothing, while it builds.
        const none = pooled.count === 0;
        if (none) { pooled.array.fill(0, 0, 16); pooled.count = 1; pooled.flush(); }
        return () => { if (none && pooled.count === 1 && !o.userData.used) pooled.count = 0; };
      } });
      const m = o as THREE.InstancedMesh;
      if (!m.isInstancedMesh || m.userData.warm) return;
      this.warmObjects.push({ o: m, begin: () => {
        const n = m.count;
        if (n === 0) { m.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0)); m.instanceMatrix.needsUpdate = true; m.count = 1; }
        return () => { if (n === 0 && m.count === 1 && !m.userData.used) m.count = 0; };
      } });
    });
    this.warmBatch = async n => {
      const batch: { o: THREE.Object3D; end: () => void }[] = [];
      while (batch.length < n && this.warmObjects.length) {
        const { o, begin } = this.warmObjects.shift()!;
        if (o.userData.warm || !o.parent) continue;
        o.userData.warm = true;
        batch.push({ o, end: begin() });
      }
      // (What to build is listed at once, before the first wait. Shown for any longer, a passing frame would draw
      // these and have to build them on the spot, holding everything up.)
      // (Each in a call of its own: within one call three builds them one after another.)
      const built = batch.map(b => compile(b.o));
      for (const b of batch) b.end();
      await Promise.all(built);
    };
    // What the first picture needs, all at once: drawn before it is ready, some forty shaders would be built one
    // behind another with the whole page stopped (20 s and more on a first visit).
    const done = new Set<THREE.Object3D>();
    if (!this.opening) this.openWith = () => {
      const seen: THREE.Object3D[] = [];
      this.scene.traverseVisible(o => { if ((o as THREE.Mesh).isMesh && (o as THREE.InstancedMesh).count !== 0 && o.userData.instances?.count !== 0 && !done.has(o)) { seen.push(o); done.add(o); } });
      return seen.map(o => compile(o, true));
    };
    const tile = this.tiles[0]?.mesh;
    if (tile) for (const mat of this.groundMats.values()) jobs.push(async () => {
      if (mat.userData.warm) return;
      mat.userData.warm = true;
      const was = tile.material;
      tile.material = mat;
      const built = compile(tile);
      tile.material = was;
      await built;
    });
    if (this.carriage) extra = [...extra, this.carriage.rain];
    if (this.crossing) extra = [...extra, this.crossing.water, ...(this.tunnel ? [this.tunnel.lining] : [])];
    if (this.house) extra = [...extra, this.house.hall];
    for (const o of extra) jobs.push(async () => {
      if (o.userData.warm) return;
      o.userData.warm = true;
      // Shown only to the compiler: shrunk to nothing, so the frames drawn while it builds
      // never see it (the far side's disco dome used to flash up over the start view).
      const was = o.visible, sc = o.scale.clone();
      o.scale.setScalar(1e-6);
      o.visible = true;
      const built = compile(o);
      o.visible = was;
      o.scale.copy(sc);
      await built;
    });
    this.warmJobs.push(...jobs);
    // And everything else there is, seen or not yet: whatever is left out here is built the moment it first shows.
    const special = new Set(extra);
    this.scene.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as any).isInstancedMesh || o.userData.instances || o.userData.warm || special.has(o)) return;
      this.warmObjects.push({ o, begin: () => {
        if (o.visible) return () => {};
        const sc = o.scale.clone();
        o.scale.setScalar(1e-6); o.visible = true;
        return () => { o.visible = false; o.scale.copy(sc); };
      } });
    });
  }
  private warmJobs: (() => Promise<void>)[] = [];
  private warmObjects: { o: THREE.Object3D; begin: () => () => void }[] = [];
  private warmBatch: ((n: number) => Promise<void>) | null = null;
  /** Builds in one go: many while the ride stands still (main.ts), few once it is moving. */
  warmTogether = 12;
  /** Shader builds still queued. */
  get warmPending() { return this.warmJobs.length + this.warmObjects.length + +this.warming[0] + +this.warming[1]; }
  private warming = [false, false];
  /** This ride is on its way out: drop what is still to build, and wait (ten seconds at most) for what is being built. */
  async stopWarmup() {
    const t0 = performance.now();
    do { this.warmJobs.length = this.warmObjects.length = 0; await new Promise(r => setTimeout(r, 15)); }
    while ((this.warming[0] || this.warming[1] || this.openLeft > 0) && performance.now() - t0 < 10000);
  }
  private building = 0;
  private lastStep = 0;
  /** Run the next warm-up job, if the last one has finished. Called once a frame. */
  private stepWarmup() {
    if (!this.pipeline && !this.pipelineFailed && this.fxEnabled) return; // (its targets come first)
    // Two lanes: the big one-off shaders (some take seconds), and beside them everything else.
    this.lane(0, () => this.warmJobs.shift());
    this.lane(1, () => this.warmObjects.length ? () => this.warmBatch!(this.warmTogether) : undefined);
  }
  private lane(i: number, next: () => (() => Promise<void>) | undefined) {
    if (this.warming[i]) return;
    const job = next();
    if (!job) return;
    this.warming[i] = true;
    const t0 = performance.now();
    void job().finally(() => {
      this.warming[i] = false;
      perf.mark(`warm-up ${Math.round(performance.now() - t0)} ms (${this.warmPending} left)`);
    });
  }

  /** Re-theme ground tiles (after a seek or when sections arrive). */
  invalidateGround() { for (const t of this.tiles) t.index = -999; }
  /** The song the branch lines follow (null at the station before any song). */
  setScore(score: Score | null) { this.weather?.setScore(score); if (this.branches) this.branches.score = score; this.crossing?.setScore(score); if (this.harbour) this.harbour.score = score; if (this.river) this.river.score = score; this.house?.setScore(score); this.deep?.setScore(score); }
  /** Water for the song's breaks, on a ride that has it and a sky to mirror. */
  addCrossing(rig: CameraRig) {
    if (this.pack.house && this.cart) { this.house = new House(this.pack, rig); this.scene.add(this.house.group); }
    if (this.pack.weather && this.phys && !new URLSearchParams(location.search).has('dry')) { this.weather = new Weather(this.pack, () => this.crossing?.list ?? [], () => this.crossing?.bore ?? null); this.train.add(this.weather.group); }
    if (!this.pack.crossing || !this.phys) return;
    this.crossing = new Crossing(rig, this.phys.mirrored, !!this.pack.river && !new URLSearchParams(location.search).has('noriver'));
    this.scene.add(this.crossing.water);
    this.harbour = new Harbour(this.crossing, rig);
    this.scene.add(this.harbour.pools.group);
    if (this.pack.tunnel && !new URLSearchParams(location.search).has('notunnel')) { this.tunnel = this.crossing.tunnel = new Tunnel(rig); this.scene.add(this.tunnel.group); }
    if (this.pack.river) { this.river = new River(this.crossing, rig); this.scene.add(this.river.pools.group); }
  }
  weather: Weather | null = null;
  private wasWeather = false;
  private lastS = -1e9;
  branches: BranchLines | null = null;
  /** Where the eyes have settled, when they are known (ui/eyes.ts): the points are laid for them. */
  eye: EyeRest | null = null;

  /** Renders through the effects pipeline; falls back to a plain render if it cannot be built. */
  render() {
    if (!this.open()) return;
    this.stepWarmup();
    const now = performance.now();
    this.phys?.step(this.renderer, Math.min(0.1, (now - this.lastStep) / 1000), f => this.toScreen(f));
    this.lastStep = now;
    this.toScreen(() => this.draw());
  }
  /** Shaders the first picture still waits for (the board in index.html says so), and whether it has been drawn. */
  openLeft = 0;
  opened = false;
  private opening = 0;
  private openWith: (() => Promise<void>[]) | null = null;
  /** Holds the first picture until its shaders are built, side by side, for up to 25 s. Asked once a frame. */
  private open() {
    if (this.opened) return true;
    // (WebGL can only build out of sight where the browser has the extension for it, as most do.)
    const back = this.renderer.backend as any;
    if (!this.openWith || !(back.isWebGPUBackend || back.parallel)) return this.opened = true;
    // (three builds the text of a shader in slices, to keep a moving picture smooth. Slices of many at once get
    // in each other's way and come out in another order, and the shader is then built again when it is drawn.)
    const nodes = (this.renderer as any)._nodes;
    if (!this.opening) {
      this.opening = performance.now();
      // An empty picture first: it settles the targets that the shaders are built for, and builds the effects.
      const all = this.scene.children;
      this.scene.children = [];
      try { this.draw(); } finally { this.scene.children = all; }
      nodes.getForRenderAsync = async (o: unknown) => nodes.getForRender(o);
    }
    // Whatever has come into view since the last frame joins in.
    for (const job of this.openWith()) { this.openLeft++; void job.finally(() => { this.openLeft--; }); }
    if (this.openLeft && performance.now() - this.opening < 25000) return false;
    delete nodes.getForRenderAsync; // (back to the class's own)
    perf.mark(`first picture ready ${Math.round(performance.now() - this.opening)} ms`);
    return this.opened = true;
  }
  private makePipeline() {
    try { this.pipeline = makePipeline(this.renderer, this.scene, this.camera, { ao: FLAGS.ao ?? false, inks: this.pack.spawnMode === 'visualise' }); } catch (e) { console.warn('effects off:', e); this.pipelineFailed = true; }
  }
  /** A warm-up build in progress has the renderer pointed at its own targets: step round it to draw. */
  private toScreen(f: () => void) {
    const r = this.renderer, rt = r.getRenderTarget(), mrt = r.getMRT();
    if (!rt && !mrt) { f(); return; }
    r.setRenderTarget(null); r.setMRT(null as any);
    try { f(); } finally { r.setRenderTarget(rt); r.setMRT(mrt as any); }
  }
  private draw() {
    if (!this.pipeline && !this.pipelineFailed && this.fxEnabled) this.makePipeline();
    if (this.renderer.xr?.isPresenting) { this.renderer.render(this.scene, this.camera); return; } // no post in a headset
    if (this.pipeline && this.fxEnabled) {
      try { this.pipeline.render(); return; } catch (e) { console.warn('effects off:', e); this.pipelineFailed = true; this.pipeline = null; }
    }
    this.renderer.render(this.scene, this.camera);
  }
  fxEnabled = true;
  pixelRatio = 1;
  private slowFor = 0;
  private fastFor = 0;
  /** Dynamic resolution: trade pixels for frame rate on slower machines (never below 0.5x). */
  /**
   * The governor: watches the frame rate and trades resolution and detail for smoothness. Slow
   * for 1.5 s: the resolution steps down to 0.75, then the detail level (render/quality.ts: fewer
   * particles, thinner background scenery), then the resolution again down to 0.5. Fast for 6 s:
   * the same steps back up in reverse, detail before sharpness, no further than `detailCap`.
   */
  adaptQuality(fps: number, dt: number) {
    // Too slow is three quarters of the aim (45 of 60, or 27 of 30); room to spare is a full 60, or 44 when
    // aiming for 30. In between, leave well alone: a picture that keeps changing is worse than either.
    const slow = this.aim === 60 ? 45 : 27, fast = this.aim === 60 ? 58 : 44;
    if (fps < slow) { this.slowFor += dt; this.fastFor = 0; } else if (fps > fast) { this.fastFor += dt; this.slowFor = 0; } else { this.slowFor = this.fastFor = 0; }
    this.sinceRaise += dt;
    // The stage (the Minterator) is one big shader over the whole sky: soft patterns that need
    // no more than one pixel per CSS pixel, so it never goes above 1.
    const max = Math.min(window.devicePixelRatio, this.mode === 'stage' ? 1 : 1.5, this.ratioCap);
    let next = this.pixelRatio;
    if (this.slowFor > 1.5) {
      this.slowFor = 0;
      // What was just turned up was too much for this machine: not again on this ride.
      if (this.sinceRaise < 12) { if (this.raised === 'detail') this.detailCap = Math.max(0, QUALITY.level - 1); else if (this.raised === 'pixels') this.ratioCap = Math.max(0.5, this.pixelRatio - 0.1); }
      this.raised = null;
      // Trimmed this far and still not near 60: an average machine. Hold 30 instead, and look better for it.
      if (this.aim === 60 && this.pixelRatio <= 0.75 && QUALITY.level <= 1) { this.aim = 30; perf.mark('aiming for 30 fps'); return; }
      if (this.pixelRatio > 0.75) next = Math.max(0.75, this.pixelRatio - 0.15);
      else if (QUALITY.level > 0) { setQualityLevel(QUALITY.level - 1); perf.mark(`detail → ${QUALITY.level}`); }
      else next = Math.max(0.5, this.pixelRatio - 0.1);
    }
    if (next > max) next = max;
    if (this.fastFor > 6) {
      this.fastFor = 0;
      const raise = (what: 'detail' | 'pixels') => { this.raised = what; this.sinceRaise = 0; };
      if (this.pixelRatio < 0.75) { next = Math.min(0.75, max, this.pixelRatio + 0.1); raise('pixels'); }
      else if (QUALITY.level < this.detailCap) { setQualityLevel(QUALITY.level + 1); raise('detail'); perf.mark(`detail → ${QUALITY.level}`); }
      else if (this.pixelRatio < max) { next = Math.min(max, this.pixelRatio + 0.1); raise('pixels'); }
    }
    if (next !== this.pixelRatio) { this.pixelRatio = next; this.renderer.setPixelRatio(next); }
  }
  /** Frames a second to hold: 60 on a machine that can, 30 (and prettier for it) on an average one. */
  aim: 60 | 30 = 60;
  private ratioCap = 9;
  private raised: 'detail' | 'pixels' | null = null;
  private sinceRaise = 1e9;
  /**
   * Set out as this machine should: from the station's rehearsal of the ride's busiest moment
   * (`fps`, at full detail and the present resolution).
   */
  setOut(fps: number) {
    if (!fps) return;
    this.aim = fps >= 46 ? 60 : 30;
    if (fps >= 46) return;
    setQualityLevel(fps >= 36 ? 2 : fps >= 24 ? 1 : 0);
    // (Never more pixels than one to the point here, and three quarters if it would crawl.)
    const px = Math.min(this.pixelRatio, fps >= 30 ? 1 : 0.75);
    if (px !== this.pixelRatio) { this.pixelRatio = px; this.renderer.setPixelRatio(px); }
  }
  /** The most detail the governor will climb back to (lower on a light machine). */
  detailCap = 3;
  blurScale = 1;
  private baseFov = 50;
  readonly sunDir = new THREE.Vector3(0, 1, 0);
}

/** The departure strip's words on the starship's launch screen. */
function launchText(text: string, countdown: number | null) {
  if (countdown !== null) return countdown > 0 ? `T-MINUS 00:${String(Math.min(99, countdown)).padStart(2, '0')}` : 'IGNITION';
  if (text === 'Departing') return 'IGNITION';
  return /line/i.test(text) ? 'AWAITING LAUNCH WINDOW' : text.toUpperCase();
}

/** The departures strip's words on the ghost train's sign. */
function spookyText(text: string, countdown: number | null) {
  if (countdown !== null) return countdown > 0 ? `DOORS CLOSE IN ${countdown}` : 'NO TURNING BACK';
  if (text === 'Departing') return 'NO TURNING BACK';
  return /line/i.test(text) ? 'THE DEAD ARE BOARDING' : text.toUpperCase();
}
