// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The sky, the air and the sunlight, as one thing. The colour of the sky in any direction is a small
// formula (zenith to horizon, warmer and brighter towards the sun), and the haze that thickens with
// distance is that same formula looked up at the horizon, so far hills melt into the sky behind them
// and glow on the sunny side. The clouds are real volumes: ray-marched once into a panorama, a strip
// per frame while nobody is waiting, then drawn with a single texture lookup. As the sun moves
// through the song a new panorama is painted behind the scenes and faded in.
//
// Sunlight itself is a function of where it lands: soft cloud shadows drift over the fields, and the
// song can send the edge of the sunlight sweeping in (`sunEdges`).

import * as THREE from 'three/webgpu';
import { QUALITY } from './quality';
import { blueNoise } from './grain';
import {
  Fn, uniform, uv, vec2, vec3, vec4, float, mix, max, min, abs, exp, pow, dot, sin, cos, atan, asin, sqrt, normalize, length, fract,
  smoothstep, clamp, step, normalWorldGeometry, cameraViewMatrix, positionWorld, positionLocal, cameraPosition, texture, texture3D, Loop, output, screenCoordinate, mx_noise_float,
} from 'three/tsl';

/** The state of the air, shared by the sky, the haze and anything that wants to know where the sun is. */
export const AIR = {
  sunDir: uniform(new THREE.Vector3(0, 1, 0)),
  /** Sunlight on a surface facing the sun (colour times strength). */
  sun: uniform(new THREE.Color(4, 3.8, 3.4)),
  zenith: uniform(new THREE.Color(0.08, 0.19, 0.45)),
  horizon: uniform(new THREE.Color(0.55, 0.66, 0.78)),
  /** The glow round the sun. */
  glow: uniform(new THREE.Color(1, 0.8, 0.5)),
  /** Light from all round, for cheap materials: from above, and off the ground. (The dear ones read the baked sky.) */
  above: uniform(new THREE.Color(0.3, 0.4, 0.55)),
  below: uniform(new THREE.Color(0.1, 0.12, 0.06)),
  /** Haze per metre at ground level. */
  haze: uniform(0.0012),
  /** 0..1: how much of the haze is lifted out of the far window (render/farworld.ts). */
  clear: uniform(0),
  /** 0..1: how far the stars are out. */
  stars: uniform(0),
  /** 0: clear sky, 1: every cloud there is. */
  clouds: uniform(1),
  /** Where the wind has blown the cloud shadows to (m), and how much of the ground is in shade. */
  wind: uniform(new THREE.Vector2()),
  cover: uniform(0.45),
  /** How dark a cloud shadow is: 1 no shadow at all, 0 no sun at all. */
  shade: uniform(0.3),
  /**
   * The edge of the sunlight: up to four, each (x where it meets the line, metres it runs ahead per
   * metre of depth, light before it, light after it), in the order they pass.
   */
  edges: [0, 1, 2, 3].map(() => uniform(new THREE.Vector4(1e9, 0, 1, 1))),
};

/** Seconds, for things that shimmer. */
export const U_TIME = uniform(0);
/** Light from the clear sky in direction `d`. */
const clearSky = Fn(([d]) => {
  const e = d.y.max(0);
  const mu = dot(d, AIR.sunDir).max(0);
  const low = exp(e.mul(-5.5));                 // 1 at the horizon
  const base = mix(AIR.zenith, AIR.horizon, low.mul(0.85).add(exp(e.mul(-1.6)).mul(0.15)));
  const halo = pow(mu, 5.0).mul(0.22).mul(low.mul(0.8).add(0.2)).add(pow(mu, 40.0).mul(0.5)).add(pow(mu, 300.0).mul(1.6)).add(pow(mu, 2500.0).mul(6));
  return base.add(AIR.glow.mul(halo));
});
/**
 * Stars: mostly faint points near the limit of sight, a handful bright, gathered in drifts. Two layers, the
 * finer one thinned where the drifts are not. Each has its own slow twinkle.
 */
const starLight = Fn(([d]) => {
  const lat = asin(clamp(d.y, -1, 1)), squeeze = cos(lat).max(0.2), lon = atan(d.x, d.z.negate());
  const drift = mx_noise_float(d.mul(3.1).add(3)).mul(0.5).add(0.5);
  const layer = (cells: number, size: number, keep: any, power: number, gain: number) => {
    const q = vec2(lon, lat).mul(cells), c = q.floor();
    const h = fract(sin(dot(c, vec2(127.1, 311.7))).mul(43758.55)), g = fract(h.mul(91.7)), k = fract(h.mul(713.3));
    const off = length(q.fract().sub(vec2(g, k).mul(0.8).add(0.1)).mul(vec2(squeeze, 1))).div(cells);
    const twinkle = sin(U_TIME.mul(g.mul(2).add(0.8)).add(k.mul(40))).mul(0.2).add(0.8);
    return mix(vec3(0.75, 0.85, 1.15), vec3(1.15, 0.95, 0.75), k).mul(smoothstep(size, size * 0.25, off)).mul(step(keep, h)).mul(pow(fract(h.mul(37.3)), power).mul(gain).add(0.12)).mul(twinkle);
  };
  const band = pow(drift, 2).mul(exp(abs(dot(d, normalize(vec3(0.5, 0.45, 0.74)))).mul(-4)));
  return layer(46, 0.00115, float(0.6), 11, 7).add(layer(130, 0.0008, float(0.97).sub(drift.mul(0.5)).sub(band), 5, 0.9)).add(vec3(0.05, 0.06, 0.1).mul(band)).mul(smoothstep(0.0, 0.22, d.y)).mul(AIR.stars).mul(0.6);
});

/** The colour distance fades to, looking along `v`: the sky just above the horizon there. */
export const airColour = Fn(([v]) => clearSky(normalize(vec3(v.x, 0.015, v.z))));

/** How much haze a line of sight this long collects: next to none close by, so the near fields keep their bite. */
export const hazeRun = (D: any) => D.sub(float(1).sub(exp(D.div(-110))).mul(85));

/** Haze for scene.fogNode: thicker near the ground, and blue light scatters first. */
export const hazeNode = Fn(() => {
  const V = positionWorld.sub(cameraPosition), D = length(V);
  const h = exp(positionWorld.y.max(0).mul(-1 / 70)).mul(0.7).add(0.3);
  // (The far window's paper country and open space are clear: they have no weather.)
  const T = exp(hazeRun(D).mul(AIR.haze).mul(AIR.clear.mul(step(0, V.z)).oneMinus()).mul(h).negate().mul(vec3(0.8, 1.0, 1.25)));
  return vec4(output.rgb.mul(T).add(airColour(V.div(D)).mul(vec3(1).sub(T))), output.a);
})();

/** The clouds' shadows from above: soft noise that repeats every 1840 m, made once (every lit pixel reads it). */
let shadows: THREE.DataTexture | null = null;
function shadowMap() {
  if (shadows) return shadows;
  const N = 256, data = new Uint8Array(N * N * 4);
  const value = (cells: number, seed: number) => {
    const g = new Float32Array(cells * cells);
    let s = seed;
    for (let i = 0; i < g.length; i++) { s = (s * 48271) % 2147483647; g[i] = s / 2147483647; }
    const ease = (t: number) => t * t * (3 - 2 * t), at = (x: number, y: number) => g[(x % cells) + cells * (y % cells)];
    return (u: number, v: number) => {
      const x = u * cells, y = v * cells, i = Math.floor(x), j = Math.floor(y), a = ease(x - i), b = ease(y - j);
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
  };
  const big = value(11, 101), mid = value(23, 202), fine = value(47, 303);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N;
    data.fill(255 * Math.min(1, big(u, v) * 0.62 + mid(u, v) * 0.27 + fine(u, v) * 0.11), (i + j * N) * 4, (i + j * N) * 4 + 4);
  }
  shadows = new THREE.DataTexture(data, N, N);
  shadows.wrapS = shadows.wrapT = THREE.RepeatWrapping;
  shadows.minFilter = shadows.magFilter = THREE.LinearFilter;
  shadows.needsUpdate = true;
  return shadows;
}

/** 0..1: how much sun reaches this spot, through the clouds and past the edge of the light. */
export const sunReaching = Fn(([p]) => {
  const n = texture(shadowMap(), p.xz.add(AIR.wind).div(1840)).level(0).r;
  const cloud = mix(AIR.shade, float(1), smoothstep(AIR.cover.sub(0.09), AIR.cover.add(0.09), n));
  let edge: any = float(1);
  const depth = abs(p.z);
  AIR.edges.forEach((e, i) => {
    const soft = depth.mul(0.09).add(2.5);
    const k = smoothstep(soft.negate(), soft, p.x.sub(e.x.add(depth.mul(e.y))));
    edge = i === 0 ? mix(e.z, e.w, k) : mix(edge, e.w, k);
  });
  return cloud.mul(edge);
});
/** Sunlight for a DirectionalLight's colorNode. */
export const sunlightNode = () => AIR.sun.mul(sunReaching(positionWorld));

// ------------------------------------------------------------------ clouds
/** The painting is done in tiles: this many across, and up. */
const STRIPS = 64, BANDS = 4, TILES = STRIPS * BANDS;
const BASE = 1200, TOP = 2150;

/** Tiling 3D noise for the clouds: r billows (inverted Worley over Perlin), g finer billows. */
function cloudNoise(size = 64): THREE.Data3DTexture {
  const data = new Uint8Array(size ** 3 * 4);
  let s = 20011;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const worley = (cells: number) => {
    const pts = new Float32Array(cells ** 3 * 3).map(() => rnd());
    return (x: number, y: number, z: number) => {
      const fx = x * cells, fy = y * cells, fz = z * cells, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
      let best = 9;
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
        const cx = (ix + a + cells) % cells, cy = (iy + b + cells) % cells, cz = (iz + c + cells) % cells, o = (cx + cells * (cy + cells * cz)) * 3;
        const dx = ix + a + pts[o] - fx, dy = iy + b + pts[o + 1] - fy, dz = iz + c + pts[o + 2] - fz;
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
      return Math.max(0, 1 - Math.sqrt(best));
    };
  };
  const w4 = worley(4), w8 = worley(8), w16 = worley(16);
  for (let z = 0, o = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++, o += 4) {
    const u = x / size, v = y / size, w = z / size;
    const a = w4(u, v, w), b = w8(u, v, w), c = w16(u, v, w);
    data[o] = 255 * Math.min(1, a * 0.6 + b * 0.28 + c * 0.12);
    data[o + 1] = 255 * Math.min(1, b * 0.55 + c * 0.45);
    data[o + 2] = data[o]; data[o + 3] = 255;
  }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** The whole sky: a dome to draw, a plain one for reflections, and the painter of clouds. */
export class Sky {
  readonly dome: THREE.Mesh;
  /** The sky in direction `d`, a little more simply: what still water shows. */
  readonly mirrored: (d: any) => any;
  /** The cloudless sky over a patch of ground, for baking the light that comes from all round. */
  readonly envDome: THREE.Mesh;
  readonly ground = uniform(new THREE.Color(0.1, 0.12, 0.06));
  private pans: THREE.RenderTarget[];
  private makePans = () => [0, 1].map(() => {
    const t = new THREE.RenderTarget(this.w, this.h, { depthBuffer: false });
    t.texture.wrapS = THREE.RepeatWrapping;
    t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
    t.texture.generateMipmaps = false;
    return t;
  });
  private fade = uniform(0);         // which panorama shows: 0 or 1, and between them the crossfade
  private front = 0;
  private painted = false;
  private strip = -1;                // the next strip to paint, or -1
  private wanted = new THREE.Vector3();
  private bakedDir = new THREE.Vector3(0, -1, 0);
  private bakeSun = uniform(new THREE.Vector3(0, 1, 0));
  private x0 = uniform(0);
  private y0 = uniform(0);
  private quad: THREE.QuadMesh;
  /** 0..1, how much of the sky has cloud in it (a pack's haze sets it). */
  readonly amount = uniform(0.5);
  /** How far the clouds have blown since the start of the song (m); taken up at each repaint. */
  readonly drift = uniform(0);
  private bakeDrift = uniform(0);
  /** How much cloud the next painting should have; `hurry` paints it at once (after a seek). */
  want = 0.5;
  hurry = false;

  private w: number;
  private h: number;

  /** `detail`: 2 the full painting, 1 a quarter of the pixels, 0 a thumbnail for machines that draw in software. */
  constructor(detail = 2) {
    this.w = [512, 2048, 4096][detail]; this.h = this.w / 4;
    this.pans = this.makePans();
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: true });
    const look = (d: any, sharp: boolean) => {
      const clear = clearSky(d);
      // (A glow in the sky puts the stars out.)
      let c: any = clear.add(starLight(d).mul(smoothstep(0.3, 0.05, dot(clear, vec3(0.3, 0.5, 0.2)))));
      const el = asin(clamp(d.y, 0, 1)).div(Math.PI / 2);
      const at = vec2(atan(d.x, d.z.negate()).div(2 * Math.PI).add(0.5), pow(el, 1 / 1.6));
      // (Four soft taps smooth away the painter's dithering.)
      const soft = (i: number) => (sharp ? [[0, 0]] : [[-0.75, -0.3], [0.3, -0.75], [0.75, 0.3], [-0.3, 0.75]]).map(([x, y]) => texture(this.pans[i].texture, at.add(vec2(x / this.w, y / this.h))).level(0)).reduce((p: any, q: any) => p.add(q)).div(sharp ? 1 : 4);
      const k = mix(soft(0), soft(1), this.fade);
      const mu = dot(d, AIR.sunDir).max(0);
      // Bright where the sun gets in, sky-coloured in the shade, and a shining rim near the sun.
      const lit = AIR.sun.mul(k.g).mul(float(0.48).add(pow(mu, 6.0).mul(0.45).mul(smoothstep(-0.06, 0.04, AIR.sunDir.y))));
      const shade = mix(AIR.horizon, AIR.zenith, 0.35).mul(k.b.mul(0.62).add(0.26));
      const cover = k.r.mul(AIR.clouds).mul(smoothstep(0.012, 0.07, d.y));
      const far = exp(d.y.max(0.01).pow(-1).mul(-0.035));        // distant clouds sink into the haze
      const cloud = mix(airColour(d), lit.add(shade), far);
      if (sharp) return mix(c, cloud, cover);
      // High cirrus, combed by the wind.
      const hi = d.xz.div(d.y.add(0.12)), comb = mx_noise_float(vec2(hi.x.mul(0.55).add(hi.y.mul(0.2)), hi.y.mul(2.1)).add(mx_noise_float(hi.mul(1.3)).mul(0.5)));
      const wisp = smoothstep(0.02, 0.75, comb.add(mx_noise_float(vec2(hi.x.mul(2.2), hi.y.mul(9))).mul(0.3))).mul(smoothstep(0.03, 0.25, d.y)).mul(0.5);
      c = mix(c, AIR.sun.mul(float(0.2).add(pow(mu, 8.0).mul(0.3))).add(AIR.horizon.mul(0.3)), wisp.mul(AIR.clouds));
      c = mix(c.add(AIR.sun.mul(smoothstep(0.99994, 0.99997, dot(d, AIR.sunDir))).mul(12)), cloud, cover);
      return c;
    };
    mat.colorNode = Fn(() => look(normalize(positionWorld.sub(cameraPosition)), false))();
    this.mirrored = Fn(([d]) => look(d, true));
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(3400, 48, 24), mat);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;

    const env = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false });
    env.colorNode = Fn(() => {
      const d = normalize(positionLocal);
      return mix(this.ground, clearSky(d), smoothstep(-0.03, 0.03, d.y));
    })();
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), env);

    // The painter: marches through the cloud layer for each direction of the panorama.
    const noise = cloudNoise();
    const steps = [14, 34, 56][detail];
    const cloudAt = (close: boolean) => Fn(([p0]) => {
      const p = p0.add(vec3(this.bakeDrift, 0, this.bakeDrift.mul(0.4))).toVar();
      const h = p.y.sub(BASE).div(TOP - BASE);
      // Where the clouds are, and how big: banks that merge, gaps, and scraps on their own between.
      const big = texture3D(noise, vec3(p.x.div(17000), 0.37, p.z.div(12000))).level(0).r;
      const mid = texture3D(noise, vec3(p.x.div(4300), 0.71, p.z.div(3900))).level(0).r;
      const mass = smoothstep(float(0.56).sub(this.amount.mul(0.3)), float(0.98).sub(this.amount.mul(0.3)), big.mul(0.93).add(mid.mul(0.25))).toVar();
      // The wind pulls every shape about, so none is a ball.
      const pull = texture3D(noise, p.div(1500)).level(0).rg.sub(0.4).mul(330);
      p.addAssign(vec3(pull.x, 0, pull.y));
      const bump = p.add(vec3(0, 0, h.mul(180)));
      const billow = texture3D(noise, bump.div(vec3(2300, 1700, 2300))).level(0).r;
      const small = texture3D(noise, bump.div(690)).level(0).r;
      // One flat base for all of them, heaped tops: the thicker the cloud, the higher it climbs.
      const top = mass.mul(0.95).add(0.08);
      const shape = smoothstep(0, 0.018, h).mul(float(1).sub(smoothstep(top.mul(0.3), top, h)));
      const body = mass.mul(1.3).add(billow.mul(0.8)).sub(0.76).mul(shape).toVar();
      if (!close) return smoothstep(0, 0.25, body.sub(float(1).sub(small).mul(0.34))).mul(body.add(0.35));
      const fine = texture3D(noise, bump.div(235)).level(0).g, finest = texture3D(noise, bump.div(92)).level(0).g;
      // Torn and wispy low down, crisp cauliflower at the tops.
      const nibble = float(1).sub(small).mul(0.34).add(float(1).sub(fine).mul(0.2)).add(float(1).sub(finest).mul(0.1));
      return smoothstep(0, mix(0.3, 0.12, h.clamp(0, 1)), body.sub(nibble)).mul(body.add(0.35));
    });
    const density = cloudAt(true), shadeOf = cloudAt(false); // (towards the sun, the finest curls make no odds)
    const paint = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
    paint.toneMapped = false;
    paint.fragmentNode = Fn(() => {
      const az = this.x0.add(uv().x.div(STRIPS)).sub(0.5).mul(2 * Math.PI);
      const el = pow(this.y0.add(uv().y.div(BANDS)), 1.6).mul(Math.PI / 2);
      const d = vec3(sin(az).mul(cos(el)), sin(el), cos(az).mul(cos(el)).negate()).toVar();
      const up = d.y.max(0.02);
      const t0 = float(BASE).div(up), t1 = float(TOP).div(up), ds = t1.sub(t0).min(14000).div(steps).toVar();
      const t = t0.add(ds.mul(blueNoise(screenCoordinate.xy).r)).toVar();
      const T = float(1).toVar(), sun = float(0).toVar(), amb = float(0).toVar();
      Loop(steps, () => {
        const p = d.mul(t).toVar();
        const den = density(p).toVar();
        // How much sun reaches here: six longer and longer steps towards it.
        const od = float(0).toVar();
        const s = this.bakeSun;
        (detail ? [40, 110, 210, 360, 600] : [70, 340]).forEach((r, i) => od.addAssign(shadeOf(p.add(s.mul(r))).mul((detail ? [60, 80, 110, 170, 260] : [160, 420])[i])));
        const a = float(1).sub(exp(den.mul(ds.min(160)).mul(-0.03)));
        // (The second, slower term stands in for light bounced about inside the cloud.)
        const light = max(exp(od.mul(-0.022)), exp(od.mul(-0.005)).mul(0.42));
        const h = p.y.sub(BASE).div(TOP - BASE).clamp(0, 1);
        sun.addAssign(T.mul(a).mul(light));
        amb.addAssign(T.mul(a).mul(h.mul(0.75).add(0.25)));
        T.mulAssign(a.oneMinus());
        t.addAssign(ds);
      });
      const cov = T.oneMinus(), k = float(1).div(max(cov, 0.001));
      return vec4(smoothstep(0.02, 0.96, cov), sun.mul(k), amb.mul(k), 1);
    })();
    this.quad = new THREE.QuadMesh(paint);
  }

  /** Point the sun; clouds are repainted for it when it has moved far enough to show. */
  setSun(dir: THREE.Vector3) {
    // (A sun that moves this far at once is a seek or a cut; a quick sunset is not.)
    if (this.wanted.dot(dir) < 0.985) this.leapt = true;
    AIR.sunDir.value.copy(dir);
    this.wanted.copy(dir);
  }

  /** The clouds have been painted at least once. */
  get ready() { return this.painted; }

  /** Called once a frame: paint a strip if there is painting to do. `render` steps round a warm-up. */
  step(renderer: THREE.WebGPURenderer, dt: number, render: (f: () => void) => void) {
    const target = this.front;
    const f = this.fade.value;
    const turned = this.bakedDir.dot(this.wanted), changed = Math.abs(this.want - this.amount.value) > 0.05;
    // (Nine seconds from one sky to the next, or one if the sun is getting away from it.)
    const pace = dt / (turned > 0.97 ? 9 : 1);
    if (this.strip < 0 && f !== target) this.fade.value = target > f ? Math.min(target, f + pace) : Math.max(target, f - pace);
    if (this.strip < 0) {
      const jump = !this.painted || (this.leapt && turned < 0.94) || (changed && this.hurry);
      if (!changed && turned > 0.9965) return;
      // Never paint on a picture that still shows: let the fade end, or end it now if the sun has jumped.
      if (this.fade.value !== target) { if (!jump) return; this.fade.value = target; }
      this.strip = 0;
      this.jump = jump;
      this.hurry = this.leapt = false;
      this.amount.value = this.want;
      this.bakeDrift.value = this.drift.value;
      this.bakeSun.value.copy(this.wanted);
      this.bakedDir.copy(this.wanted);
    }
    // Two tiles a frame (three while the sun is moving fast), or one on a machine with less to spare; after a seek (or at the very start) many,
    // so the sky is never stale for long.
    const rt = this.pans[1 - this.front], n = QUALITY.level >= 3 ? (this.jump ? 32 : turned > 0.97 ? 2 : 3) : this.jump ? 8 : 1;
    render(() => {
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(rt);
      for (let i = 0; i < n && this.strip < TILES; i++, this.strip++) {
        const col = Math.floor(this.strip / BANDS), row = this.strip % BANDS;
        rt.viewport.set(col * this.w / STRIPS, row * this.h / BANDS, this.w / STRIPS, this.h / BANDS);
        rt.scissor.copy(rt.viewport); rt.scissorTest = true;
        this.x0.value = col / STRIPS;
        this.y0.value = row / BANDS;
        this.quad.render(renderer);
      }
      renderer.setRenderTarget(null);
      renderer.autoClear = auto;
    });
    if (this.strip >= TILES) {
      this.strip = -1;
      this.front = 1 - this.front;
      if (this.jump) this.fade.value = this.front;
      this.painted = true;
    }
  }
  private jump = true;
  private leapt = false;

  dispose() { for (const p of this.pans) p.dispose(); }
}

/**
 * Leaves and grass: one light material for millions of tiny triangles. The scenery's own shader works out
 * brick, glass and moss for every pixel; a leaf needs its colour, the sun (through it as well as on it) and
 * the light of the sky, which here comes from two colours instead of the baked reflections.
 */
export function leafLit(albedo: any, through: any): THREE.MeshLambertNodeMaterial {
  const m = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
  const n = normalWorldGeometry, sun = dot(n, AIR.sunDir);
  const behind = smoothstep(0.12, -0.3, sun);
  m.colorNode = albedo.mul(mix(vec3(1), through, behind));
  // With the sun behind it, a leaf is lit from behind.
  m.normalNode = cameraViewMatrix.mul(vec4(normalize(n.sub(AIR.sunDir.mul(sun.min(0).mul(2)))), 0)).xyz;
  m.emissiveNode = albedo.mul(mix(AIR.below, AIR.above, n.y.mul(0.5).add(0.5)));
  (m as any).setupEnvironment = () => null;
  return m;
}
