// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The meadow beside the line: tufts of real blades, seed heads and wild flowers, in tiles that leapfrog
// as the train moves. Blades are solid triangles lit like leaves (the sun shines through them) and take
// the colour of the ground they stand on, so the meadow runs into the fields beyond with no edge.

import * as THREE from 'three/webgpu';
import { Fn, attribute, vec3, vec4, float, mix, sin, dot, normalize, smoothstep, positionWorld, normalWorldGeometry, cameraViewMatrix, normalLocal, step, fract, mx_noise_float, varying, modelWorldMatrix } from 'three/tsl';
import { Instances, instancePosition, instanceSeed, instanceTint } from './instancing';
import { leafLit } from './sky';
import { U } from './shaders';
import { paved } from './crossing';
import { QUALITY } from './quality';

export const TILE = 48;
const NEAR = 5.85, LANES = [8, 16], FAR = 34;

/** The meadow's own tint at a spot: lush, or dry and strawy. Shared with the ground beneath (shaders.ts). */
export const meadow = (xz: any) => mx_noise_float(xz.mul(0.045)).mul(0.6).add(mx_noise_float(xz.mul(0.21).add(7)).mul(0.4)).mul(0.5).add(0.5);
export const LUSH = vec3(0.075, 0.135, 0.028), DRY = vec3(0.25, 0.21, 0.085);

export function makeBladeMaterial(dark = 1): THREE.MeshLambertNodeMaterial {
  const h = attribute('tip', 'float'), kind = attribute('head', 'float');
  const bend = Fn(() => {
    const at = instancePosition().toVar();
    // (Mostly the ground's own normal: a field of blades is shaded as one surface.)
    normalLocal.assign(normalize(normalLocal.mul(0.55).add(vec3(0, 0.75, 0))));
    const wx = at.x.add(instanceTint.x);
    const gust = sin(U.showTime.mul(1.3).add(wx.mul(0.11)).add(at.z.mul(0.2))).mul(0.5).add(0.5);
    const lean = sin(U.showTime.mul(3.1).add(wx.mul(0.9)).add(instanceSeed.mul(6))).mul(0.05).add(gust.mul(0.12)).add(U.kick.mul(U.trip).mul(0.2)).mul(h.mul(h));
    // (None grows in the water of a crossing, nor on its quays.)
    return at.add(vec3(lean.negate(), lean.abs().mul(-0.3), lean.mul(0.4))).mul(vec3(1, paved(modelWorldMatrix.mul(vec4(at, 1)).xyz).oneMinus(), 1));
  })();
  const t = meadow(positionWorld.xz);
  const green = varying(mix(LUSH, DRY, smoothstep(0.42, 0.75, t.add(instanceSeed.sub(0.5).mul(0.35)))), 'vGreen');
  const blade = green.mul(mix(0.5, 1.65, h));
  // Seed heads in straw; flowers in poppy, daisy, cornflower and buttercup.
  const f = fract(instanceSeed.mul(43));
  const petal = mix(mix(vec3(0.5, 0.03, 0.02), vec3(0.62, 0.6, 0.52), step(0.35, f)), mix(vec3(0.1, 0.13, 0.5), vec3(0.6, 0.42, 0.03), step(0.82, f)), step(0.68, f)).mul(0.72);
  const m = leafLit(mix(blade, mix(vec3(0.26, 0.2, 0.1), petal, step(1.5, kind)), step(0.5, kind)).mul(dark), vec3(1.7, 1.6, 0.85));
  m.positionNode = bend;
  return m;
}

/** One tuft: `n` bent blades, with a few heads on stalks (1 seed heads, 2 flowers). */
function tuft(n: number, spread: number, tall: number, wide: number, heads: number, kind: number, seed: number, plain = false): THREE.BufferGeometry {
  let k = seed * 7919 + 3;
  const rnd = () => ((k = (k * 48271) % 2147483647) / 2147483647);
  const P: number[] = [], N: number[] = [], H: number[] = [], K: number[] = [];
  const v = (x: number, y: number, z: number, nx: number, nz: number, h: number, kd: number) => { P.push(x, y, z); N.push(nx, 0.5, nz); H.push(h); K.push(kd); };
  for (let i = 0; i < n + heads; i++) {
    const head = i >= n;
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * spread, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = tall * (head ? 0.82 + rnd() * 0.36 : 0.45 + rnd() * 0.65), out = (0.12 + rnd() * 0.45) * h * (head ? 0.4 : 1), b = a + (rnd() - 0.5) * 2;
    const lx = Math.cos(b) * out, lz = Math.sin(b) * out, f = rnd() * 6.283, w = wide * (head ? 0.4 : 0.7 + rnd() * 0.6), sx = Math.cos(f) * w / 2, sz = Math.sin(f) * w / 2;
    const nx = -Math.sin(f), nz = Math.cos(f), mx = x + lx * 0.32, my = h * 0.58, mz = z + lz * 0.32, tx = x + lx, tz = z + lz;
    if (plain) { v(x - sx, 0, z - sz, nx, nz, 0, 0); v(x + sx, 0, z + sz, nx, nz, 0, 0); v(tx, h, tz, nx, nz, 1, 0); }
    else {
    v(x - sx, 0, z - sz, nx, nz, 0, 0); v(x + sx, 0, z + sz, nx, nz, 0, 0); v(mx + sx * 0.8, my, mz + sz * 0.8, nx, nz, 0.55, 0);
    v(x - sx, 0, z - sz, nx, nz, 0, 0); v(mx + sx * 0.8, my, mz + sz * 0.8, nx, nz, 0.55, 0); v(mx - sx * 0.8, my, mz - sz * 0.8, nx, nz, 0.55, 0);
    v(mx - sx * 0.8, my, mz - sz * 0.8, nx, nz, 0.55, 0); v(mx + sx * 0.8, my, mz + sz * 0.8, nx, nz, 0.55, 0); v(tx, h, tz, nx, nz, 1, 0);
    }
    if (!head) continue;
    const s = kind === 2 ? 0.035 : 0.016, up = kind === 2 ? 0.03 : 0.1;
    for (const q of plain ? [0] : [0, 1.57]) {
      const cx = Math.cos(f + q) * s, cz = Math.sin(f + q) * s;
      v(tx - cx, h, tz - cz, nx, nz, 1, kind); v(tx + cx, h, tz + cz, nx, nz, 1, kind); v(tx, h + up, tz, nx, nz, 1, kind);
      v(tx + cx, h, tz + cz, nx, nz, 1, kind); v(tx - cx, h, tz - cz, nx, nz, 1, kind); v(tx, h - up, tz, nx, nz, 1, kind);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('tip', new THREE.Float32BufferAttribute(H, 1));
  g.setAttribute('head', new THREE.Float32BufferAttribute(K, 1));
  return g;
}

interface Patch { inst: Instances; full: number; lane: boolean; spots: number[][] }
export class Meadow {
  readonly group = new THREE.Group();
  private tiles: { index: number; group: THREE.Group; patches: Patch[] }[] = [];

  /** `lanesAt(x)`: do the branch lines run here? The meadow keeps off their ballast. `bedAt`, if given, says so exactly, tuft by tuft. */
  constructor(private lanesAt: (x: number) => boolean, dark = 1, private bedAt?: (x: number, d: number) => boolean) {
    const mat = makeBladeMaterial(dark), tint = new THREE.Color();
    const kinds: [THREE.BufferGeometry, number, number][] = [[tuft(11, 0.3, 0.42, 0.026, 0, 0, 1), 260, 0], [tuft(8, 0.24, 0.6, 0.022, 3, 1, 2), 80, 0], [tuft(5, 0.2, 0.36, 0.022, 4, 2, 3), 34, 0],
      [tuft(9, 0.45, 0.46, 0.052, 0, 0, 4, true), 1150, 1], [tuft(6, 0.35, 0.62, 0.04, 3, 1, 5, true), 340, 1], [tuft(3, 0.25, 0.36, 0.04, 4, 2, 6, true), 140, 1]];
    for (let t = 0; t < 4; t++) {
      const group = new THREE.Group(), patches: Patch[] = [];
      let seed = 1234 + t * 77;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (const [geo, count, away] of kinds) for (const lane of [false, true]) {
        const n = Math.round(count * (lane ? 0.6 : 1)), inst = new Instances(geo, mat, n);
        // Thick by the line, thinning into the field; nearest first, so that the card can skip whatever is
        // hidden behind blades already drawn. (Thinning for lighter machines drops blades, not tufts.)
        const deep = Array.from({ length: n }, () => lane
          ? (away ? 10 + rnd() * (LANES[1] - 10) : LANES[0] + rnd() * (10 - LANES[0]))
          : (away ? LANES[1] + Math.pow(rnd(), 1.4) * (FAR - LANES[1]) : NEAR + rnd() * (LANES[0] - NEAR))).sort((a, b) => a - b);
        const spots: number[][] = [];
        deep.forEach((d, i) => {
          const s = (0.7 + rnd() * 0.75) * (1 + Math.max(0, d - 14) * 0.03);
          tint.setRGB(t * TILE, 1, 1);
          const x = rnd() * TILE; spots.push([x, d]);
          inst.set(i, x, 0, -d, s, s * (0.75 + rnd() * 0.6), s, rnd() * 6.283, tint, rnd());
        });
        inst.count = n; inst.flush();
        inst.mesh.receiveShadow = true;
        group.add(inst.mesh);
        patches.push({ inst, full: n, lane, spots });
      }
      this.tiles.push({ index: -999, group, patches });
      this.group.add(group);
    }
  }

  private view = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private box = new THREE.Box3();
  update(x: number, camera: THREE.Camera) {
    const g0 = Math.floor((x - 55) / TILE), k = QUALITY.grass;
    this.view.setFromProjectionMatrix(this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (let j = 0; j < this.tiles.length; j++) {
      const idx = g0 + j, n = this.tiles.length, tile = this.tiles[((idx % n) + n) % n];
      if (tile.index !== idx) {
        tile.index = idx; tile.group.position.x = idx * TILE;
        // (Out of sight, for the ones a track runs over.)
        if (this.bedAt) for (const p of tile.patches) { p.inst.count = p.full; p.spots.forEach(([tx, d], i) => { p.inst.array[i * 16 + 7] = this.bedAt!(idx * TILE + tx, d) ? -50 : 0; }); p.inst.flush(); }
      }
      this.box.min.set(idx * TILE - 1, 0, -FAR); this.box.max.set((idx + 1) * TILE + 1, 1.2, -NEAR);
      tile.group.visible = this.view.intersectsBox(this.box);
      const busy = !this.bedAt && (this.lanesAt(idx * TILE - 60) || this.lanesAt(idx * TILE + TILE / 2) || this.lanesAt(idx * TILE + TILE + 60));
      for (const p of tile.patches) { p.inst.count = p.lane && busy ? 0 : p.full; p.inst.thin(k); }
    }
  }
}
