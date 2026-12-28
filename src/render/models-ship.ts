// The starship's scenery: hulls lofted from cross-sections, cratered rocks, planets with real rings, and the
// creatures of the reef. Everything floats around an eye height of 4 m, and wears render/shipyard.ts.

import * as THREE from 'three/webgpu';
import { SURF, T1, box, colorize, cyl, merge, sphere, type Part } from './model-kit';
import { STAR, YARD } from './shipyard';

const rnd = (seed: number) => { let s = (seed * 7919 + 13) % 2147483647; return () => (s = (s * 48271) % 2147483647) / 2147483647; };

/** A hull: one outline (z, y), swept along x through stations [x, width, height, lift]. Faceted, or smooth for living things. */
function loft(outline: [number, number][], stations: [number, number, number, number?][], color: number, smooth = false, shade = 0.75): Part {
  const n = outline.length, pos: number[] = [], idx: number[] = [];
  for (const [x, w, h, up = 0] of stations) for (const [z, y] of outline) pos.push(x, y * h + up, z * w);
  for (let s = 0; s + 1 < stations.length; s++) for (let i = 0; i < n; i++) {
    const a = s * n + i, b = s * n + (i + 1) % n, c = a + n, d = b + n;
    idx.push(a, b, c, b, d, c);
  }
  for (const [s, flip] of [[0, true], [stations.length - 1, false]] as const) for (let i = 1; i + 1 < n; i++) { const o = s * n; idx.push(o, ...(flip ? [o + i + 1, o + i] : [o + i, o + i + 1])); }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  if (!smooth) g = g.toNonIndexed();
  g.computeVertexNormals();
  return colorize(g, color, shade);
}
/** Outlines, about 1 across: a slab with bevelled edges, a keeled hull, and a circle. */
const SLAB: [number, number][] = [[-0.5, -0.32], [-0.42, -0.5], [0.42, -0.5], [0.5, -0.32], [0.5, 0.34], [0.4, 0.5], [-0.4, 0.5], [-0.5, 0.34]];
const KEEL: [number, number][] = [[-0.5, 0.05], [-0.34, -0.32], [-0.12, -0.5], [0.12, -0.5], [0.34, -0.32], [0.5, 0.05], [0.42, 0.34], [0.22, 0.5], [-0.22, 0.5], [-0.42, 0.34]];
const ROUND = (n: number): [number, number][] => Array.from({ length: n }, (_, i) => [Math.cos(-i / n * 6.2832) * 0.5, Math.sin(-i / n * 6.2832) * 0.5]);
/** Pipes, hatches, vents and tanks, scattered over a deck. */
function clutter(seed: number, n: number, x0: number, x1: number, y: number, z: number, big = 1): Part[] {
  const r = rnd(seed);
  return Array.from({ length: n }, () => {
    const x = x0 + (x1 - x0) * r(), zz = (r() * 2 - 1) * z, k = r(), h = (0.12 + r() * 0.35) * big;
    return k < 0.6 ? T1(SURF.metal, box((0.3 + r() * 1.3) * big, h, (0.2 + r() * 0.7) * big, x, y + h / 2, zz, [0x8e949b, 0x70777f, 0xa8adb2][Math.floor(r() * 3)]))
      : k < 0.85 ? T1(SURF.metal, colorize(new THREE.CylinderGeometry(0.1 * big, 0.1 * big, (0.8 + r() * 2) * big, 8).rotateZ(Math.PI / 2).translate(x, y + 0.14 * big, zz), 0x7b8188))
        : T1(SURF.metal, cyl(0.03 * big, 0.05 * big, 1.6 * big * r() + 0.4, x, y + 0.6 * big, zz, 0xb0b5ba, 5));
  });
}
/** A drive: bell, throat of light. Points back along -x. */
const engine = (r: number, x: number, y: number, z: number): Part[] => [
  T1(SURF.metal, colorize(new THREE.CylinderGeometry(r * 0.72, r, r * 1.5, 20, 1, true).rotateZ(-Math.PI / 2).translate(x, y, z), 0x4a4f56)),
  T1(SURF.metal, colorize(new THREE.TorusGeometry(r, r * 0.09, 6, 20).rotateY(Math.PI / 2).translate(x - r * 0.75, y, z), 0x9aa0a8)),
  T1(YARD.engine, colorize(new THREE.SphereGeometry(r * 0.78, 16, 10).scale(0.5, 1, 1).translate(x - r * 0.1, y, z), 0xffffff)),
];
const lamp = (r: number, x: number, y: number, z: number, c: number) => T1(SURF.glow, sphere(r, x, y, z, c, 1, 1, 1, 8));
const torus = (R: number, r: number, c: number, seg = 48, arc = Math.PI * 2, tube = 10) => colorize(new THREE.TorusGeometry(R, r, tube, seg, arc), c);

/** A rock that has been hit a great many times: lumps, then craters with raised rims. */
export function rock(r: number, seed: number, color: number, x: number, y: number, z: number, stretch: [number, number, number] = [1.2, 0.85, 1], craters = 9, detail = 7): Part {
  const rand = rnd(seed), g = new THREE.IcosahedronGeometry(1, detail), p = g.getAttribute('position'), nor = g.getAttribute('normal');
  const pits = Array.from({ length: craters }, () => { const a = rand() * 6.283, u = rand() * 2 - 1, k = Math.sqrt(1 - u * u); return { d: new THREE.Vector3(Math.cos(a) * k, u, Math.sin(a) * k), w: 0.13 + rand() ** 2 * 0.42 }; });
  const waves = Array.from({ length: 9 }, (_, i) => { const f = 1.3 + i * 0.62; return { k: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(f * 1.6), o: rand() * 6.283, a: 0.2 / (1 + i * 0.75) }; });
  const height = (d: THREE.Vector3) => {
    let h = 1;
    for (const w of waves) h += w.a * Math.sin(d.dot(w.k) + w.o);
    for (const c of pits) { const q = Math.acos(THREE.MathUtils.clamp(d.dot(c.d), -1, 1)) / c.w; if (q < 1.5) h += c.w * (q < 1 ? -0.34 * (1 - q * q) + 0.07 * q ** 6 : 0.07 * Math.exp(-(q - 1) * 7)); }
    return h;
  };
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), bt = new THREE.Vector3(), S = new THREE.Vector3(...stretch), at = (d: THREE.Vector3) => d.normalize().multiplyScalar(height(d)).multiply(S);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    t.set(v.z, 0.3, -v.x).cross(v).normalize(); bt.crossVectors(v, t);
    a.copy(v).addScaledVector(t, 0.03); b.copy(v).addScaledVector(bt, 0.03);
    const P = at(v.clone()), A = at(a).sub(P), B = at(b).sub(P), N = A.cross(B).normalize();
    if (N.dot(v) < 0) N.negate();
    p.setXYZ(i, P.x * r + x, P.y * r + y, P.z * r + z); nor.setXYZ(i, N.x, N.y, N.z);
  }
  return T1(SURF.rock, colorize(g, color, 0.8));
}

/** Rings as they are: hundreds of ringlets with gaps between, dark where the planet's shadow falls. */
function rings(planet: number, r0: number, r1: number, tilt: THREE.Euler, y: number, color: number, seed: number): Part {
  const rand = rnd(seed), turn = new THREE.Matrix4().makeRotationFromEuler(tilt), pos: number[] = [], col: number[] = [], c = new THREE.Color(color), v = new THREE.Vector3(), N = 46, A = 144;
  const gaps = [0.36, 0.63, 0.66, 0.9];
  let grain = 0.6;
  for (let i = 0; i < N; i++) {
    const u = i / N, a = r0 + (r1 - r0) * u, b = r0 + (r1 - r0) * (i + 0.94) / N;
    grain = THREE.MathUtils.clamp(grain + (rand() - 0.5) * 0.5, 0.14, 1);
    if (gaps.some(g => Math.abs(u - g) < 0.014)) continue;
    const light = (R: number, k: number) => {
      const t = k / A * 6.28318;
      v.set(Math.cos(t) * R, 0, Math.sin(t) * R).applyMatrix4(turn);
      const along = v.dot(STAR), off = Math.sqrt(Math.max(0, v.lengthSq() - along * along));
      const sh = along < 0 ? THREE.MathUtils.smoothstep(off, planet * 0.96, planet * 1.05) : 1;
      pos.push(v.x, v.y + y, v.z);
      const g = grain * (0.03 + 0.97 * sh);
      col.push(c.r * g, c.g * g * (0.94 + 0.06 * u), c.b * g * (0.85 + 0.15 * u));
    };
    for (let k = 0; k < A; k++) { light(a, k); light(b, k + 1); light(b, k); light(a, k); light(a, k + 1); light(b, k + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  colorize(g, color);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return T1(YARD.ring, g);
}

const CARGO = [0xb8532c, 0x55788f, 0xc79a38, 0x66754a, 0x8b3f47, 0xb9b4a8];

export const SHIP_MODELS: Record<string, () => THREE.BufferGeometry> = {
  // Hats: a navigation light on its little gyro frame.
  'sh-nav': () => merge([lamp(0.085, 0, 1.9, 0, 0x8fe8ff), T1(SURF.metal, torus(0.36, 0.018, 0xb8bec5, 24, Math.PI * 2, 5).translate(0, 1.9, 0)), T1(SURF.metal, torus(0.36, 0.018, 0x8a9097, 24, Math.PI * 2, 5).rotateX(Math.PI / 2).translate(0, 1.9, 0)), T1(SURF.metal, cyl(0.012, 0.012, 1.3, 0, 1.9, 0, 0x8a9097, 4))]),
  // Kick: a pylon of the shipping lane, a light ring at eye level.
  'sh-strut': () => {
    const p: Part[] = [];
    for (const [x, z] of [[-0.4, 0.3], [0.4, 0.3], [0, -0.4]]) p.push(T1(SURF.metal, cyl(0.075, 0.075, 36, x, 3, z, 0x9aa1a9, 8)));
    for (let y = -14; y < 20; y += 1.5) for (const [a, b] of [[[-0.4, 0.3], [0.4, 0.3]], [[0.4, 0.3], [0, -0.4]], [[0, -0.4], [-0.4, 0.3]]]) {
      const A = new THREE.Vector3(a[0], y, a[1]), B = new THREE.Vector3(b[0], y + 1.5, b[1]), d = B.clone().sub(A), g = new THREE.CylinderGeometry(0.028, 0.028, d.length(), 5);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
      p.push(T1(SURF.metal, colorize(g, 0x747b83)));
    }
    for (let k = 0; k < 12; k++) p.push(T1(SURF.metal, box(0.05, 0.7, 0.09, Math.cos(k * 0.5236) * 0.84, 4.4, Math.sin(k * 0.5236) * 0.84, 0x6b727a, [0, -k * 0.5236, 0])));
    for (const y of [4.1, 4.7]) p.push(T1(SURF.metal, torus(0.84, 0.07, 0x585e66, 36).rotateX(Math.PI / 2).translate(0, y, 0)));
    p.push(T1(SURF.glow, colorize(new THREE.CylinderGeometry(0.8, 0.8, 0.12, 36, 1, true).translate(0, 4.4, 0), 0x3fb4f0, 1)));
    for (const y of [-6, 13]) p.push(T1(SURF.metal, box(1.5, 0.9, 1.1, 0, y, 0, 0xa4aab0)), T1(SURF.paint, box(1.54, 0.2, 1.14, 0, y, 0, 0xd0662c)), lamp(0.09, 0.6, y + 0.55, 0.45, 0xff4f5b));
    return merge(p);
  },
  // Snare: a tug-drawn pod, a satellite, a rock.
  'sh-pod': () => merge([
    T1(SURF.paint, loft(SLAB, [[-2.1, 1.7, 1.7, 3.4], [-1.8, 2.3, 2.3, 3.4], [1.8, 2.3, 2.3, 3.4], [2.1, 1.7, 1.7, 3.4]], 0xcfc9bb)),
    ...[-1.2, 0, 1.2].map(x => T1(SURF.metal, loft(SLAB, [[x - 0.09, 2.44, 2.44, 3.4], [x + 0.09, 2.44, 2.44, 3.4]], 0x666c73))),
    T1(SURF.paint, box(0.9, 1.5, 0.05, 0.6, 3.4, 1.15, 0xc9602c)), ...clutter(4, 6, -1.6, 1.6, 4.5, 0.6, 0.6), ...engine(0.42, -2.5, 3.4, 0),
    ...[-1, 1].map(s => T1(SURF.metal, colorize(new THREE.SphereGeometry(0.5, 14, 10).translate(2.35, 3.4 + s * 0.45, 0), 0xa88a4a))), lamp(0.09, 1.7, 4.75, 0.6, 0x6fff9a), lamp(0.09, -1.7, 4.75, 0.6, 0xff4f5b),
  ]),
  'sh-satellite': () => merge([
    T1(SURF.paint, loft(ROUND(8), [[-0.9, 1.5, 1.5, 7], [0.9, 1.5, 1.5, 7]], 0xc99a3e)), ...clutter(8, 5, -0.6, 0.6, 7.7, 0.3, 0.5),
    ...[-1, 1].flatMap(s => [T1(SURF.metal, cyl(0.05, 0.05, 1.6, 0, 7 + s * 1.4, 0, 0xb0b5ba, 6)), ...[0, 1, 2].map(k => T1(YARD.cells, box(1.9, 1.9, 0.06, 0, 7 + s * (3 + k * 2.02), 0, 0x26356a, [0, 0.5, 0]))), T1(SURF.metal, box(2.05, 0.06, 0.1, 0, 7 + s * 1.98, 0, 0xc0c4c8, [0, 0.5, 0]))]),
    T1(SURF.paint, colorize(new THREE.SphereGeometry(1.1, 24, 8, 0, Math.PI * 2, 0, 0.95).rotateZ(Math.PI / 2 + 0.5).translate(2.1, 6.7, 0.4), 0xe6e2d8)), T1(SURF.metal, box(1.2, 0.05, 0.05, 1.3, 7, 0.3, 0xb0b5ba)), lamp(0.09, -1.05, 7.4, 0, 0xff4f5b),
  ]),
  'sh-rock-big': () => merge([rock(3.3, 3, 0x857a6e, 0, 6, 0, [1.15, 0.85, 1], 12, 9), rock(0.8, 11, 0x8d8376, 4.8, 9.4, 1, [1, 0.9, 1.1], 5, 5), rock(0.4, 17, 0x7a7065, -4.4, 4.1, 1.4, [1.2, 0.9, 1], 3, 4)]),
  'sh-rock': () => merge([rock(1.7, 7, 0x8c8276, 0, 3.2, 0)]),
  'sh-rock-high': () => merge([rock(2.3, 5, 0x877c70, 0, 15, 0, [1, 0.8, 1.1])]),
  'sh-rock-low': () => merge([rock(2.7, 9, 0x746b61, 0, -7, 0, [0.9, 1, 1.15])]),
  // Bass: a freighter, as long as the note. Bridge aft, a spine of containers, a blunt bow.
  'sh-freighter': () => {
    const p: Part[] = [
      T1(SURF.metal, loft(KEEL, [[-11, 4.2, 3.4, 6.2], [-10, 6.2, 5, 6], [-4.5, 6.2, 5, 6], [-4, 4.6, 3.2, 5.4], [8, 4.6, 3.2, 5.4], [8.4, 6, 4.4, 5.8], [10.2, 5.2, 3.8, 5.6], [11.4, 2.6, 2, 5.2]], 0xa3a9af)),
      T1(SURF.paint, loft(KEEL, [[8.7, 6.08, 4.48, 5.8], [9.3, 5.8, 4.3, 5.75]], 0xc2562b)),
      T1(SURF.metal, loft(SLAB, [[-9.6, 4.4, 1.6, 9], [-6, 4.4, 1.6, 9]], 0xb5bac0)), T1(SURF.metal, loft(SLAB, [[-9, 3.2, 1.5, 10.4], [-6.8, 3.6, 1.5, 10.4], [-6.3, 3, 1, 10.2]], 0xc6cace)),
      T1(SURF.glow, box(0.08, 0.34, 2.5, -6.5, 10.7, 0, 0xffdca0)), T1(SURF.glow, box(1.9, 0.3, 0.06, -7.8, 10.7, 1.72, 0xffdca0)),
      ...clutter(21, 16, -10, -5, 8.4, 2), ...clutter(22, 7, 8.6, 10.6, 7.7, 1.6), ...engine(1.25, -11.6, 6.4, 1.5), ...engine(1.25, -11.6, 6.4, -1.5), ...engine(0.6, -11.3, 8, 0),
      T1(SURF.metal, cyl(0.04, 0.07, 3.4, -8.6, 12.6, 0, 0xc0c4c8, 5)), lamp(0.12, -8.6, 14.3, 0, 0xff4f5b), lamp(0.12, 11.3, 5.4, 0, 0xffffff),
    ];
    const r = rnd(5);
    for (let k = 0; k < 5; k++) for (const [y, z] of [[7.9, -1.25], [7.9, 1.25], [9.9, 1.25], [9.9, -1.25], [3.4, 1.1]]) if (r() > 0.2) p.push(T1(SURF.paint, loft(SLAB, [[-3.6 + k * 2.4, 2.3, 1.9, y], [-1.4 + k * 2.4, 2.3, 1.9, y]], CARGO[Math.floor(r() * 6)]).translate(0, 0, z)));
    return merge(p);
  },
  'sh-dock': () => merge([
    T1(SURF.metal, colorize(new THREE.LatheGeometry([[0.1, 1], [1.6, 1.6], [2.2, 3], [2.2, 6], [3.1, 6.8], [3.1, 9], [1.9, 10], [1.9, 14.5], [3.6, 15.4], [3.9, 17], [3.2, 18.4], [1.4, 19.2], [0.9, 21], [0.05, 21.2]].map(([a, b]) => new THREE.Vector2(a, b)), 20), 0xb6bbc1)),
    T1(SURF.metal, torus(9.4, 0.95, 0xc3c7cc, 64, Math.PI * 2, 8).rotateX(Math.PI / 2).translate(0, 12, 0)), T1(SURF.glow, torus(9.4, 0.07, 0x7fdcff, 64, Math.PI * 2, 5).rotateX(Math.PI / 2).translate(0, 13, 0)),
    ...[0, 1, 2, 3, 4, 5].flatMap(k => { const a = k * Math.PI / 3; return [T1(SURF.metal, box(8.4, 0.5, 0.7, Math.cos(a) * 5, 12, -Math.sin(a) * 5, 0x8c9299, [0, a, 0])), lamp(0.16, Math.cos(a + 0.5) * 10.4, 12, Math.sin(a + 0.5) * 10.4, k % 2 ? 0xffc36a : 0xff4f5b)]; }),
    ...[0, 1, 2].map(k => T1(SURF.paint, loft(KEEL, [[-1.7, 0.7, 0.6, 0], [-1.2, 1.1, 1, 0], [1, 1.1, 1, 0], [2, 0.4, 0.4, 0]], [0xc2562b, 0xcfc9bb, 0x55788f][k]).rotateY(k * 2.1).translate(Math.cos(k * 2.1 + 0.4) * 11.6, 12, -Math.sin(k * 2.1 + 0.4) * 11.6))),
    T1(SURF.metal, cyl(0.05, 0.08, 4, 0, 23, 0, 0xc0c4c8, 5)), lamp(0.18, 0, 25.1, 0, 0xff4f5b),
  ]),
  'sh-station': () => {
    const p: Part[] = [], lean = (g: Part) => g.rotateX(1.15).translate(0, 16, 0);
    for (const z of [-1.5, 1.5]) p.push(T1(SURF.metal, lean(torus(6.4, 0.62, 0xc3c7cc, 64, Math.PI * 2, 8).translate(0, 0, z))), T1(SURF.glow, lean(torus(6.4, 0.05, 0xffc36a, 64, Math.PI * 2, 5).translate(0, 0, z * 1.42))));
    for (let k = 0; k < 6; k++) p.push(T1(SURF.metal, lean(box(5.4, 0.3, 0.3, 3.4, 0, 0, 0x8c9299).rotateZ(k * Math.PI / 3))), T1(SURF.metal, lean(box(1.4, 1.1, 3.4, 6.4, 0, 0, 0xa3a9af).rotateZ(k * Math.PI / 3))));
    p.push(T1(SURF.metal, lean(colorize(new THREE.CylinderGeometry(1.3, 1.3, 8, 18).rotateX(Math.PI / 2), 0xb6bbc1))), T1(SURF.paint, lean(colorize(new THREE.CylinderGeometry(1.34, 1.34, 0.8, 18).rotateX(Math.PI / 2).translate(0, 0, 2.6), 0xc2562b))), T1(SURF.metal, lean(colorize(new THREE.SphereGeometry(1.7, 20, 12).translate(0, 0, -4.4), 0xcfd3d7))));
    for (const s of [-1, 1]) p.push(T1(YARD.cells, lean(box(2.6, 7, 0.08, 0, s * 5.2, 5.4, 0x26356a))), T1(SURF.metal, lean(box(0.12, 17, 0.12, 0, 0, 5.4, 0xb0b5ba))));
    return merge(p);
  },
  // Melody: a blade of living light in a gilded collar, as tall as the note is high.
  'sh-spire': () => {
    const g = (r: number, h: number, x: number, z: number, y: number) => T1(SURF.glass, colorize(new THREE.LatheGeometry([[0.01, -h * 0.45], [r * 0.7, -h * 0.16], [r, 0], [r * 0.62, h * 0.3], [0.01, h * 0.75]].map(([a, b]) => new THREE.Vector2(a, b)), 6).toNonIndexed(), 0x7fd0ff, 0.55).translate(x, y, z));
    const parts = [g(1.0, 22, 0, 0, 3), g(0.5, 11, 1.3, 0.5, 2.2), g(0.4, 8, -1.2, 0.6, 3.6), g(0.36, 7, 0.3, -1.2, 1.4)];
    for (const q of parts) q.computeVertexNormals();
    return merge([...parts, T1(SURF.glow, colorize(new THREE.CylinderGeometry(0.07, 0.07, 20, 6).translate(0, 5.5, 0), 0xe8fbff, 0.7)), T1(SURF.metal, torus(1.75, 0.14, 0xc99a3e, 40).rotateX(Math.PI / 2).translate(0, 3, 0)), T1(SURF.metal, torus(2.3, 0.07, 0xc99a3e, 40).rotateX(1.25).translate(0, 3, 0)), lamp(0.42, 0, 19.6, 0, 0xffffff)]);
  },
  'sh-crystal': () => {
    const r = rnd(12), p: Part[] = [];
    for (let i = 0; i < 9; i++) {
      const h = i ? 3 + r() * 5 : 12, w = i ? 0.5 + r() * 0.7 : 1.7, g = new THREE.CylinderGeometry(w * 0.72, w, h, 6).toNonIndexed(), tip = new THREE.ConeGeometry(w * 0.72, w * 1.7, 6).translate(0, h / 2 + w * 0.85, 0).toNonIndexed();
      for (const q of [g, tip]) { q.computeVertexNormals(); q.translate(0, h / 2, 0); if (i) q.rotateZ((r() - 0.5) * 1.7).rotateY(i * 2.4); q.translate(i ? (r() - 0.5) * 1.6 : 0, 3.6, i ? (r() - 0.5) * 1.6 : 0); p.push(T1(SURF.glass, colorize(q, i % 3 ? 0x86b4ff : 0xb48cff, 0.35))); }
    }
    return merge([...p, rock(2.3, 41, 0x4d4652, 0, 3, 0, [1.3, 0.7, 1.2], 4, 5)]);
  },
  // Pads: worlds.
  'sh-giant': () => merge([T1(SURF.gas, sphere(38, 0, 75, 0, 0xd9a877, 1, 0.94, 1, 72)), rock(2.4, 23, 0xb8b0a6, 56, 88, 18, [1, 1, 1], 14, 7)]),
  'sh-ringed': () => { const e = new THREE.Euler(0.42, 0, 0.3); return merge([T1(SURF.gas, sphere(26, 0, 0, 0, 0xd8c49a, 1, 0.94, 1, 64).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(e)).translate(0, 85, 0)), rings(26, 33, 60, e, 85, 0xd9c8a8, 4)]); },
  'sh-moon': () => merge([rock(14, 31, 0xb5b0a8, 0, 45, 0, [1, 1, 1], 46, 17)]),
  'sh-ocean': () => merge([T1(YARD.ocean, sphere(24, 0, 62, 0, 0xffffff, 1, 1, 1, 72)), rock(3, 37, 0xa9a49c, -40, 74, 14, [1, 1, 1], 16, 7)]),
  // A comet: a bright head, a fan of dust and a straight blue tail.
  'sh-comet': () => {
    const p: Part[] = [rock(0.9, 51, 0x6a6460, 0, 42, 0, [1.2, 1, 1], 4, 4), lamp(1.25, 0, 42, 0, 0xcfefff)];
    for (let i = 0; i < 16; i++) { const L = 22 + (i * 7 % 11) * 3, a = i * 2.4; p.push(T1(SURF.glow, colorize(new THREE.ConeGeometry(0.16, L, 5, 1, true).rotateZ(-Math.PI / 2).translate(-L / 2, 0, 0).rotateZ(-0.03 - (i % 4) * 0.035).translate(0, 42 + Math.sin(a) * 0.7, Math.cos(a) * 0.7), i % 4 < 2 ? 0x2a6c9a : 0x8a6a44))); }
    return merge(p);
  },
  'sh-halo': () => merge([
    T1(SURF.metal, torus(4.3, 0.42, 0xb0b6bd, 64, Math.PI * 2, 6).translate(0, 7, 0)), T1(SURF.glow, torus(3.86, 0.07, 0x7fe0ff, 64, Math.PI * 2, 6).translate(0, 7, 0)),
    ...[0, 1, 2, 3, 4, 5].flatMap(k => { const a = k * Math.PI / 3; return [T1(SURF.paint, box(1.1, 0.7, 1.2, 4.4, 0, 0, 0xc2562b).rotateZ(a).translate(0, 7, 0)), lamp(0.13, Math.cos(a) * 5.05, 7 + Math.sin(a) * 5.05, 0.3, 0xff6fd8)]; }),
  ]),
  'sh-ribbon': () => merge([T1(SURF.glow, colorize(new THREE.CylinderGeometry(0.1, 0.1, 9.6, 8, 1).rotateZ(Math.PI / 2), 0xd8f2ff, 1)), T1(SURF.glass, colorize(new THREE.CylinderGeometry(0.3, 0.3, 9.6, 12, 1, true).rotateZ(Math.PI / 2), 0x7fc4ff, 1)), T1(SURF.metal, torus(0.36, 0.04, 0xc99a3e, 20, Math.PI * 2, 5).rotateY(Math.PI / 2))]),
  // Section change: a jump gate the ship flies straight through.
  'sh-ring-gate': () => {
    const p: Part[] = [], put = (g: Part) => g.rotateY(Math.PI / 2).translate(0, 4, 0);
    p.push(T1(SURF.metal, put(torus(12.4, 1.1, 0xa9afb6, 96, Math.PI * 2, 6))), T1(SURF.glow, put(torus(11.2, 0.12, 0x7fe0ff, 96, Math.PI * 2, 6))), T1(SURF.glow, put(torus(11.6, 0.05, 0xff8fe0, 96, Math.PI * 2, 6).translate(0, 0, 1))));
    for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12, big = i % 3 === 0; p.push(T1(big ? SURF.paint : SURF.metal, put(box(big ? 3 : 1, big ? 1.8 : 0.7, big ? 3.2 : 2.7, 12.7, 0, 0, big ? 0xc2562b : 0x7b8188).rotateZ(a)))); if (big) p.push(T1(SURF.glow, put(box(0.2, 0.9, 1.6, 11, 0, 0, 0xffd08a).rotateZ(a)))); }
    return merge(p);
  },
  // Breakdown: liners in convoy, promenade decks lit, close enough to see in.
  'sh-liner': () => merge([
    T1(SURF.paint, loft(ROUND(20), [[-11.6, 0.9, 0.9, 4.3], [-10.6, 2.3, 2.3, 4.2], [-7, 3.3, 3.2, 4.2], [6, 3.3, 3.2, 4.2], [9.4, 2.5, 2.4, 4.1], [11.4, 1, 1, 3.9], [12, 0.1, 0.1, 3.8]], 0xe4e1d9, true)),
    T1(SURF.metal, loft(ROUND(20), [[-7, 3.36, 3.26, 4.2], [-6.4, 3.36, 3.26, 4.2]], 0xc99a3e)), T1(SURF.metal, loft(ROUND(20), [[5.4, 3.36, 3.26, 4.2], [6, 3.36, 3.26, 4.2]], 0xc99a3e)),
    ...Array.from({ length: 22 }, (_, i) => T1(SURF.glow, box(0.34, 0.5, 3.36, -5.9 + i * 0.53, 4.35, 0, i % 7 === 3 ? 0x8fdcff : 0xffd596))), ...Array.from({ length: 30 }, (_, i) => T1(SURF.glow, box(0.16, 0.16, 3.1, -5.9 + i * 0.39, 5.05, 0, 0xffc87a))),
    T1(SURF.paint, loft(SLAB, [[-9, 0.2, 2.2, 6.6], [-6, 0.2, 0.6, 5.8]], 0x2a6f84)), ...clutter(33, 7, -5, 5, 5.72, 0.5, 0.5), ...engine(0.62, -11.9, 4.3, 0), lamp(0.09, 11.7, 4.2, 0, 0xffffff),
  ]),
  // Rare finds.
  'sh-derelict': () => {
    const p: Part[] = [T1(SURF.metal, loft(KEEL, [[-11, 3.6, 3, 8], [-9.6, 5.6, 4.6, 7.8], [-1, 5.8, 4.8, 8], [1.4, 5.2, 4.4, 8.2]], 0x5b6066).rotateZ(0.1)), ...clutter(61, 12, -9, 0, 10.2, 1.8), lamp(0.1, -6, 9, 2.85, 0xff5a3a)];
    for (let i = 0; i < 6; i++) p.push(T1(SURF.metal, torus(2.6 - i * 0.12, 0.13, 0x4d5257, 20, Math.PI * (1.5 - i * 0.13), 5).rotateZ(i * 0.35).rotateY(Math.PI / 2).translate(3 + i * 1.6, 8.6 + i * 0.25, 0)));
    const r = rnd(9); for (let i = 0; i < 16; i++) p.push(T1(SURF.metal, box(0.2 + r() * 1.3, 0.06, 0.2 + r(), 3 + r() * 12, 5 + r() * 8, r() * 6 - 3, 0x6d7278, [r() * 3, r() * 3, r() * 3])));
    return merge(p);
  },
  'sh-dishes': () => {
    const p: Part[] = [T1(SURF.metal, loft(SLAB, [[-6, 2.6, 1, 6], [-5, 4, 1.6, 6], [5, 4, 1.6, 6], [6, 2.6, 1, 6]], 0x9aa0a7)), ...clutter(71, 12, -5, 5, 6.8, 1.6, 0.8)];
    for (const x of [-3.7, 0, 3.7]) p.push(T1(SURF.metal, cyl(0.2, 0.34, 2, x, 7.7, 0, 0x7d8286, 8)), T1(SURF.paint, colorize(new THREE.SphereGeometry(2.3, 32, 8, 0, Math.PI * 2, 0, 0.9).translate(0, -2.3, 0).rotateX(-2.1).translate(x, 9.4, 0), 0xe9e6de, 0.85)), T1(SURF.metal, cyl(0.03, 0.03, 1.9, 0, 0.95, 0, 0xb0b5ba, 5).rotateX(1.04).translate(x, 9.4, 0)), lamp(0.1, x, 10.4, 1.65, 0xff5a3a));
    return merge(p);
  },
  'sh-sail': () => merge([
    ...[0, 1, 2, 3].map(k => { const g = new THREE.PlaneGeometry(1, 1, 10, 10), q = g.getAttribute('position'); for (let i = 0; i < q.count; i++) { const u = q.getX(i) + 0.5, v = q.getY(i) + 0.5, r = 0.6 + (u + v) * 8.6; q.setXYZ(i, r * (u - v) / Math.max(0.2, u + v), r, Math.sin(Math.min(1, (u + v) / 2) * 3.14) * 1.8 * (1 - Math.abs(u - v))); } g.computeVertexNormals(); return T1(SURF.glass, colorize(g.rotateZ(k * Math.PI / 2).translate(0, 22, 0), 0xffcf8a, 1)); }),
    ...[0, 1].map(k => T1(SURF.metal, box(0.12, 36, 0.12, 0, 22, 0, 0xd0d0d0, [0, 0, Math.PI / 4 + k * Math.PI / 2]))), T1(SURF.paint, cyl(0.7, 0.7, 1.4, 0, 22, 0.7, 0xc99a3e, 10)), lamp(0.3, 0, 22, 1.7, 0xfff0c0),
  ]),

  // --- the other window: the reef -------------------------------------------------------------
  // Jellyfish: a domed bell with a frilled edge, light in its veins, arms and stingers trailing.
  'sh-jelly': () => {
    const bell = new THREE.LatheGeometry([[0.01, 2.1], [0.9, 1.98], [1.7, 1.55], [2.25, 0.85], [2.5, 0.1], [2.42, -0.25], [2.1, -0.12], [1.5, 0.35], [0.01, 0.8]].map(([a, b]) => new THREE.Vector2(a, b)), 32), q = bell.getAttribute('position');
    for (let i = 0; i < q.count; i++) { const a = Math.atan2(q.getZ(i), q.getX(i)), k = 1 + 0.05 * Math.sin(a * 8) * (q.getY(i) < 0.9 ? 1 : 0.2); q.setX(i, q.getX(i) * k); q.setZ(i, q.getZ(i) * k); }
    bell.computeVertexNormals();
    const p: Part[] = [T1(SURF.glass, colorize(bell.translate(0, 9, 0), 0xff8ad8, 0.8)), lamp(0.55, 0, 9.9, 0, 0xffc0ec)];
    const strand = (x: number, z: number, len: number, r: number, c: number, sway: number, mat: number) => { const pts = Array.from({ length: 7 }, (_, i) => new THREE.Vector3(x * (1 - i * 0.05) + Math.sin(i * 1.2 + sway) * 0.09 * i, 9 - len * i / 6, z * (1 - i * 0.05) + Math.cos(i * 1.1 + sway * 2) * 0.09 * i)); return T1(mat, colorize(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, r, 4), c, 0.15)); };
    for (let i = 0; i < 5; i++) p.push(strand(Math.cos(i * 1.257) * 0.6, Math.sin(i * 1.257) * 0.6, 5 + i % 3, 0.15, 0xffb8e8, i, SURF.glass));
    for (let i = 0; i < 16; i++) p.push(strand(Math.cos(i * 0.3927) * 2.2, Math.sin(i * 0.3927) * 2.2, 5.5 + (i * 5 % 7) * 0.8, 0.025, i % 2 ? 0x6ac8ff : 0xff7ad0, i * 1.7, SURF.glow));
    return merge(p);
  },
  // A whale the length of a street, throat pleated, lit from within; it swims (render/shipyard.ts).
  'sh-whale': () => {
    const R: [number, number][] = Array.from({ length: 26 }, (_, i) => { const a = -i / 26 * 6.2832, y = Math.sin(a), pleat = y < -0.25 ? 1 - 0.035 * (i % 2) : 1; return [Math.cos(a) * 0.5 * pleat, y * 0.5 * pleat * (y < 0 ? 1.12 : 0.9)]; });
    const p: Part[] = [T1(YARD.flesh, loft(R, [[13.6, 0.4, 0.5, 14.2], [13, 2.6, 2, 14.1], [11, 4.6, 3.8, 13.9], [7, 6.4, 5.8, 13.8], [2, 6.8, 6.3, 13.9], [-3, 5.6, 5.1, 14.2], [-8, 3.4, 3.2, 14.6], [-12, 1.6, 1.8, 14.9], [-15, 0.9, 1.0, 15], [-16, 0.2, 0.3, 15]], 0x8fa3c4, true))];
    const fin = (pts: [number, number][], thick: number) => { const s = new THREE.Shape(); s.moveTo(...pts[0]); s.splineThru(pts.slice(1).map(q => new THREE.Vector2(...q))); return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2, curveSegments: 20 }).rotateX(Math.PI / 2); };
    for (const s of [-1, 1]) {
      p.push(T1(YARD.flesh, colorize(fin([[0, 0], [2.2, 0.6], [1.2, 3.4], [-2.6, 7.6], [-3.4, 7.4], [-1.6, 3], [0, 0]], 0.2).scale(1, 1, s).rotateX(s * 0.42).translate(6, 12.2, s * 2.6), 0x8fa3c4)));
      p.push(T1(YARD.flesh, colorize(fin([[0, 0], [1.6, 0.2], [0.2, 2.6], [-2.4, 4.8], [-2.7, 4.4], [-1.4, 2], [-1.3, 0], [0, 0]], 0.16).scale(1, 1, s).translate(-15.2, 15.1, 0), 0x8fa3c4)));
      p.push(lamp(0.16, 10.4, 13.7, s * 2.42, 0xeaffff));
      for (let i = 0; i < 13; i++) p.push(lamp(0.1 + 0.05 * (i % 3 === 0 ? 1 : 0), 9 - i * 1.5, 14 + Math.sin(i * 0.7) * 0.25 + i * 0.04, s * [2.95, 3.2, 3.32, 3.4, 3.42, 3.36, 3.2, 3, 2.75, 2.4, 2.05, 1.7, 1.35][i], i % 3 ? 0x7ae4ff : 0xffd87a));
    }
    p.push(T1(YARD.flesh, colorize(fin([[0, 0], [-1.6, 1.3], [-2, 1.2], [-1.6, 0], [0, 0]], 0.14).rotateX(-Math.PI / 2).translate(-5, 16.1, 0), 0x8fa3c4)));
    return merge(p);
  },
  // Anemones and coral, rooted on drifting rock.
  'sh-anemone': () => {
    const p: Part[] = [rock(1.9, 21, 0x51445e, 0, 0.2, 0, [1.4, 0.6, 1.2], 4, 5)];
    for (let i = 0; i < 26; i++) {
      const a = i * 2.39996, r = 0.25 + Math.sqrt(i / 26) * 1.7, h = 3.2 - r * 0.6 + (i * 7 % 5) * 0.25, x = Math.cos(a), z = Math.sin(a), pts = [0, 1, 2, 3, 4].map(k => { const u = k / 4; return new THREE.Vector3(x * (r + u * u * r * 1.1) + Math.sin(i + u * 4) * 0.12 * u, 0.9 + h * u * (1 - 0.12 * u), z * (r + u * u * r * 1.1) + Math.cos(i * 2 + u * 4) * 0.12 * u); });
      p.push(T1(SURF.glass, colorize(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 9, 0.085, 6), 0x4fe0b4, 0.15)), lamp(0.14, pts[4].x, pts[4].y, pts[4].z, i % 3 ? 0xffe86a : 0xff6ac0));
    }
    return merge(p);
  },
  'sh-coral': () => {
    const p: Part[] = [rock(2, 27, 0x51445e, 0, 0, 0, [1.3, 0.55, 1.1], 4, 5)], r = rnd(14);
    const grow = (at: THREE.Vector3, dir: number, tilt: number, len: number, rad: number, n: number) => {
      const to = at.clone().add(new THREE.Vector3(Math.sin(dir), Math.cos(dir), tilt).normalize().multiplyScalar(len)), mid = at.clone().lerp(to, 0.5).add(new THREE.Vector3((r() - 0.5) * len * 0.2, 0, 0));
      p.push(T1(YARD.flesh, colorize(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([at, mid, to]), 4, rad, 6), 0xff8a6a, 1)));
      if (n === 0) { p.push(lamp(rad * 1.7, to.x, to.y, to.z, 0xffc890)); return; }
      for (const s of n > 3 ? [-1, 0, 1] : [-1, 1]) grow(to, dir + s * (0.36 + r() * 0.25), tilt + (r() - 0.5) * 0.5, len * (0.7 + r() * 0.15), rad * 0.72, n - 1);
    };
    grow(new THREE.Vector3(0, 0.6, 0), 0, 0, 2.3, 0.26, 4);
    return merge(p);
  },
  'sh-geode': () => {
    const g = rock(3.4, 31, 0x5e5560, 0, 4, 0, [1.25, 1.05, 0.95], 5, 9), q = g.getAttribute('position'), p: Part[] = [g], r = rnd(6);
    for (let i = 0; i < q.count; i++) if (q.getZ(i) > 0.3) { const d = Math.hypot(q.getX(i) / 4, (q.getY(i) - 4) / 3.5); q.setZ(i, 0.3 - Math.max(0, 1 - d * d) * 1.5 + (q.getZ(i) - 0.3) * 0.12); }
    g.computeVertexNormals();
    for (let i = 0; i < 46; i++) {
      const a = i * 2.39996, d = Math.sqrt(i / 46) * 2.9, s = 0.16 + r() * 0.26, L = s * (3 + r() * 4), c = new THREE.CylinderGeometry(s * 0.8, s, L, 6).toNonIndexed(), t = new THREE.ConeGeometry(s * 0.8, s * 1.5, 6).translate(0, L / 2 + s * 0.75, 0).toNonIndexed();
      for (const m of [c, t]) { m.computeVertexNormals(); m.rotateX(Math.PI / 2).rotateY(-Math.cos(a) * d * 0.13).rotateX(Math.sin(a) * d * 0.13).translate(Math.cos(a) * d * 1.1, 4 + Math.sin(a) * d * 0.9, -0.3 - (1 - (d / 3) ** 2) * 0.8); p.push(T1(i % 7 === 0 ? SURF.glow : SURF.glass, colorize(m, i % 2 ? 0xa86aff : 0x6ae0ff, 0.9))); }
    }
    return merge(p);
  },
  'sh-lantern': () => merge([lamp(0.16, 0, 2.6, 0, 0xffe0a0), T1(SURF.glass, colorize(new THREE.LatheGeometry([[0.12, -0.5], [0.4, -0.3], [0.46, 0], [0.4, 0.3], [0.12, 0.5]].map(([a, b]) => new THREE.Vector2(a, b)), 12).translate(0, 2.6, 0), 0xffb060, 0.9)), ...[-0.5, 0.5].map(y => T1(SURF.metal, cyl(0.15, 0.15, 0.07, 0, 2.6 + y, 0, 0xc99a3e, 10))), T1(SURF.glow, cyl(0.01, 0.01, 1.6, 0, 1.3, 0, 0x8a5a3a, 3))]),
};
