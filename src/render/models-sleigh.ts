// @ts-nocheck -- loose geometry juggling, like the other model files' kits.
// The Christmas ride's models: the village and its trees, the sleigh, the team and the reins (render/sleigh.ts).
// The `mat` number says what a part is: a window, a lamp, fairy lights, gold, paint, fur...

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { T, box, cyl, cone, sphere, roof, lathe } from './model-kit';

export const BIG = 89, WINDOW = 90, LAMP = 91, BULBS = 92, GOLD = 93, PAINT = 94, FUR = 95, STAR = 96, CLOTH = 97;
export const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const SNOW = 0xe9f0fb;
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function paint(g: THREE.BufferGeometry, hex: number) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.setAttribute('mat', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
}
const tube = (c: THREE.Curve<THREE.Vector3>, r: number, hex: number, n = 24, seg = 7) => paint(new THREE.TubeGeometry(c, n, r, seg), hex);
const through = (pts: number[][]) => new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => V3(x, y, z)));
/** One geometry from many (with or without an index, and no texture coordinates). */
function fuse(parts: THREE.BufferGeometry[]) {
  return mergeGeometries(parts.map(p => {
    if (!p.index) p.setIndex([...Array(p.attributes.position.count).keys()]);
    for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'color', 'mat', 'aLeg'].includes(k)) p.deleteAttribute(k);
    p.morphAttributes = {};
    return p;
  }))!;
}

// ------------------------------------------------------------------ the village (+z is the front)
/** A gable roof with a thick quilt of snow on it, rounded at the eaves. */
function snowy(w: number, d: number, h: number, y: number, tile: number) {
  const s = new THREE.Shape(), e = d / 2 + 0.55, g = 0.42;
  s.moveTo(-e, -0.12); s.quadraticCurveTo(-e - 0.24, 0.14, -e + 0.1, g * 0.9); s.lineTo(-0.3, h + g); s.quadraticCurveTo(0, h + g + 0.2, 0.3, h + g);
  s.lineTo(e - 0.1, g * 0.9); s.quadraticCurveTo(e + 0.24, 0.14, e, -0.12); s.lineTo(0, h); s.lineTo(-e, -0.12);
  const q = new THREE.ExtrudeGeometry(s, { depth: w + 0.7, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.1, bevelSegments: 2, curveSegments: 5 });
  q.translate(0, 0, -(w + 0.7) / 2).rotateY(Math.PI / 2).translate(0, y, 0);
  return [...T(0, paint(q, SNOW)), ...T(0, roof(w, d, h, 0, y - 0.03, 0, tile))];
}
/** A lit window with its bars, and snow on the sill. `side`: in an end wall. */
const pane = (w: number, h: number, x: number, y: number, z: number, side = false) => [
  ...T(WINDOW, side ? box(0.06, h, w, x, y, z, 0x222222) : box(w, h, 0.06, x, y, z, 0x222222)),
  ...T(0, ...(side
    ? [box(0.1, h, 0.07, x, y, z, 0x2a1c14), box(0.1, 0.07, w, x, y, z, 0x2a1c14), box(0.26, 0.12, w + 0.3, x, y - h / 2 - 0.05, z, SNOW)]
    : [box(0.07, h, 0.1, x, y, z, 0x2a1c14), box(w, 0.07, 0.1, x, y, z, 0x2a1c14), box(w + 0.3, 0.12, 0.26, x, y - h / 2 - 0.05, z, SNOW)])),
];
/** Cottages: plaster and beams, red boards, or stone. */
export function cottage(k: number) {
  const [w, d, h, wall, tile] = [[7.5, 6, 3.6, 0x9a8468, 0x4a2c20], [6.2, 5.6, 4.6, 0x6e2018, 0x33262a], [8.6, 5.8, 3.2, 0x5e5d62, 0x2c3038]][k];
  const P: THREE.BufferGeometry[] = [], rh = [3.4, 3.9, 2.9][k], door = k === 2 ? 0.8 : 0;
  P.push(...T(0, box(w, h + 1.5, d, 0, h / 2 - 0.75, 0, wall)), ...snowy(w, d, rh, h, tile));
  const gable = new THREE.Shape(); gable.moveTo(-d / 2, 0); gable.lineTo(d / 2, 0); gable.lineTo(0, rh * 0.94);
  P.push(...T(0, paint(new THREE.ExtrudeGeometry(gable, { depth: w - 0.02, bevelEnabled: false }).translate(0, 0, -w / 2 + 0.01).rotateY(Math.PI / 2).translate(0, h - 0.01, 0), wall)));
  for (const x of k === 2 ? [-2.9, -1.2, 2.7] : [-w * 0.29, w * 0.29]) P.push(...pane(1.15, 1.25, x, h * 0.52, d / 2 + 0.03), ...pane(1.05, 1.15, x, h * 0.52, -d / 2 - 0.03));
  for (const s of [-1, 1]) P.push(...pane(1.0, 1.2, s * (w / 2 + 0.03), h * 0.5, s, true), ...pane(0.8, 0.95, s * (w / 2 + 0.03), h + 0.95, 0, true));
  P.push(...T(0, box(1.0, 1.95, 0.1, door, 0.95, d / 2 + 0.05, [0x24452c, 0xd8d0c0, 0x7a1c1c][k]), box(1.5, 0.14, 0.7, door, 2.2, d / 2 + 0.3, SNOW)));
  P.push(...T(0, box(0.85, 2.7, 0.85, w * 0.28, h + rh * 0.72, 0, k === 1 ? 0x6a4a40 : 0x5a5048), box(1.05, 0.3, 1.05, w * 0.28, h + rh * 0.72 + 1.45, 0, SNOW)));
  if (k === 0) {
    for (const x of [-w / 2 + 0.08, -w * 0.12, w * 0.12, w / 2 - 0.08]) P.push(...T(0, box(0.17, h, 0.1, x, h / 2, d / 2 + 0.03, 0x2e1e14)));
    P.push(...T(0, box(w, 0.17, 0.1, 0, h - 0.1, d / 2 + 0.03, 0x2e1e14), box(w, 0.15, 0.1, 0, h * 0.26, d / 2 + 0.03, 0x2e1e14)));
  }
  // A dormer over the door.
  if (k !== 1) P.push(...T(0, box(1.5, 1.3, 1.4, -w * 0.12, h + 0.95, d * 0.27, wall)), ...pane(0.8, 0.8, -w * 0.12, h + 0.95, d * 0.27 + 0.73), ...snowy(1.5, 1.2, 0.7, 0, tile).map(g => g.rotateY(Math.PI / 2).translate(-w * 0.12, h + 1.6, d * 0.24)));
  // Snow drifted against the walls.
  P.push(...T(0, sphere(1, 0, -0.15, 0, SNOW, w * 0.66, 0.6, d * 0.72, 16)));
  return fuse(P);
}
export function churchModel() {
  const st = 0x6c6a70, P: THREE.BufferGeometry[] = [...T(0, box(8, 8.5, 15, 0, 2.75, 0, st), box(5, 19, 5, 0, 8, 9, st)), ...snowy(15, 8, 5, 7, 0x2c3038).map(g => g.rotateY(Math.PI / 2))];
  P.push(...T(0, cone(3.9, 13, 0, 24, 9, 0x39424e, 4), box(5.6, 0.5, 5.6, 0, 17.6, 9, SNOW)), ...T(STAR, sphere(0.42, 0, 31, 9, 0xffe0a0)));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) P.push(...pane(1.1, 3.4, s * 4.03, 4, -5.5 + i * 3.2, true));
    P.push(...pane(1.2, 2.4, s * 2.53, 14.6, 9, true));
  }
  P.push(...pane(1.2, 2.4, 0, 14.6, 11.53), ...pane(1.6, 3.6, 0, 8, 11.53), ...T(0, box(1.9, 3, 0.2, 0, 1.5, 11.5, 0x3a2418), sphere(1, 0, -0.2, 1.5, SNOW, 7, 0.7, 13, 16)));
  return fuse(P);
}
export function lampModel() {
  const iron = 0x14181c;
  return fuse([
    ...T(0, cyl(0.07, 0.11, 4, 0, 2, 0, iron, 8), cyl(0.2, 0.26, 0.5, 0, 0.25, 0, iron, 8), box(0.9, 0.06, 0.06, 0, 3.6, 0, iron), cone(0.42, 0.3, 0, 4.85, 0, iron, 6), sphere(0.36, 0, 4.98, 0, SNOW, 1, 0.45, 1), sphere(0.7, 0, 0, 0, SNOW, 1, 0.3, 1)),
    ...T(LAMP, cyl(0.27, 0.18, 0.62, 0, 4.4, 0, 0xffd9a0, 6)),
  ]);
}
/** A fir under snow: skirts of branches, each with a white shoulder. `lit`: the kind with lights on. */
export function fir(lit: boolean) {
  const P: THREE.BufferGeometry[] = [...T(0, cyl(0.2, 0.3, 1.6, 0, 0.6, 0, 0x2e1e14, 6))], N = 5;
  for (let i = 0; i < N; i++) {
    const y = 1.4 + i * 1.75, r = 2.9 * (1 - i / (N + 0.6)), seg = lit ? 14 : 9, g = new THREE.ConeGeometry(r, 3, seg, 2, true), p = g.attributes.position;
    // The hem droops, and is tattered.
    for (let k = 0; k < p.count; k++) {
      const yy = p.getY(k), rim = (1.5 - yy) / 3, a = Math.round(Math.atan2(p.getX(k), p.getZ(k)) * 10), f = 1 + (rnd(a + i * 7) - 0.5) * 0.3 * rim;
      p.setXYZ(k, p.getX(k) * f, yy - rim * rim * 0.5 - rnd(a + i) * 0.35 * rim, p.getZ(k) * f);
    }
    g.computeVertexNormals(); g.translate(0, y + 1.1, 0);
    const s = new THREE.ConeGeometry(r * 0.8, 2.2, seg, 1, true); s.translate(0, y + 1.72, 0);
    P.push(...T(lit ? BULBS : 0, paint(g, 0x16301f), paint(s, i % 2 ? 0xc9d6ea : 0xdce6f4)));
  }
  if (lit) P.push(...T(STAR, sphere(0.34, 0, 11.4, 0, 0xffe0a0)));
  return fuse(P);
}
/** The village tree: fifty-odd metres of it. */
export function greatTree() {
  const P: THREE.BufferGeometry[] = [...T(0, cyl(1.5, 2.2, 8, 0, 3, 0, 0x2e1e14, 12))], N = 11;
  for (let i = 0; i < N; i++) {
    const y = 4 + i * 4.5, r = 16.5 * (1 - i / (N + 0.5)), g = new THREE.ConeGeometry(r, 8.4, 40, 4, true), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const yy = p.getY(k), rim = (4.2 - yy) / 8.4, w = Math.sin(Math.atan2(p.getX(k), p.getZ(k)) * 13 + i * 2), f = 1 + w * 0.09 * rim;
      p.setXYZ(k, p.getX(k) * f, yy - rim * rim * 1.8 + w * 0.5 * rim, p.getZ(k) * f);
    }
    g.computeVertexNormals(); g.translate(0, y + 4, 0);
    const s = new THREE.ConeGeometry(r * 0.74, 5.4, 40, 1, true); s.translate(0, y + 5.7, 0);
    P.push(...T(BIG, paint(g, 0x14301d), paint(s, 0xcdd9ec)));
  }
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 1.1 : 2.9; star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  P.push(...T(STAR, paint(new THREE.ExtrudeGeometry(star, { depth: 0.5, bevelEnabled: true, bevelSize: 0.2, bevelThickness: 0.3, bevelSegments: 1 }).translate(0, 57.5, -0.25), 0xffd060)));
  return fuse(P);
}

// ------------------------------------------------------------------ the sleigh (you sit at the origin, facing -z)
export function sleighModel() {
  const red = 0xb01018, dark = 0x5a0a10, gold = 0xe8b040, P: THREE.BufferGeometry[] = [];
  // Each side is one sweeping line: a tall back, a low waist, and a scroll in front.
  const line = [[1.9, 0.55], [1.35, -0.12], [0.5, -0.52], [-0.5, -0.62], [-1.4, -0.5], [-2.1, -0.24], [-2.45, 0], [-2.38, 0.24], [-2.14, 0.22], [-2.08, 0.05], [-2.22, 0.01]];
  for (const sx of [-0.98, 0.98]) {
    const rim = through(line.map(([z, y]) => [sx, y, z])), top = rim.getPoints(60).slice(0, 44), s = new THREE.Shape();
    s.moveTo(-top[0].z, top[0].y); for (const p of top) s.lineTo(-p.z, p.y);
    s.lineTo(2.42, -0.25); s.quadraticCurveTo(2.3, -1.2, 1.5, -1.38); s.lineTo(-1.5, -1.35); s.quadraticCurveTo(-2.0, -0.9, -1.9, 0.55);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: false }); g.rotateY(Math.PI / 2); g.translate(sx - 0.035, 0, 0);
    P.push(...T(PAINT, paint(g, red)), ...T(GOLD, tube(rim, 0.045, gold, 90, 8)));
    // A gilt vine along the panel, and berries.
    const vine = through(Array.from({ length: 15 }, (_, i) => [sx * 0.955, -0.92 + Math.sin(i * 1.5) * 0.09 + (i > 10 ? (i - 10) * 0.09 : 0), 1.2 - i * 0.22]));
    P.push(...T(GOLD, tube(vine, 0.014, gold, 90, 5)));
    for (let i = 0; i < 12; i++) P.push(...T(GOLD, sphere(0.03, sx * 0.95, -0.92 - Math.sin(i * 1.5) * 0.1, 1.1 - i * 0.22, gold)));
    const skate = through([[1.9, -1.8], [0.6, -1.86], [-1.6, -1.84], [-2.6, -1.6], [-3.1, -1.05], [-2.95, -0.62], [-2.66, -0.74], [-2.74, -0.98]].map(([z, y]) => [sx * 1.05, y, z]));
    P.push(...T(GOLD, tube(skate, 0.05, gold, 60, 7)));
  }
  // The dash curls away from you; the floor; the bench.
  const dash = through([[-1.55, -1.3], [-1.9, -0.85], [-2.2, -0.35], [-2.42, -0.08], [-2.42, 0.1], [-2.26, 0.14]].map(([z, y]) => [0, y, z])).getPoints(24), dg = new THREE.PlaneGeometry(1.92, 1, 1, 24), dp = dg.attributes.position;
  for (let i = 0; i <= 24; i++) for (const k of [0, 1]) dp.setXYZ(i * 2 + k, k ? 0.96 : -0.96, dash[i].y, dash[i].z);
  dg.computeVertexNormals();
  P.push(...T(PAINT, paint(dg, red)), ...T(GOLD, tube(new THREE.LineCurve3(V3(-0.96, 0.14, -2.26), V3(0.96, 0.14, -2.26)), 0.04, gold, 2, 8)));
  P.push(...T(PAINT, box(1.92, 0.06, 3.4, 0, -1.34, 0, 0x3a2014)), ...T(CLOTH, box(1.86, 0.3, 0.8, 0, -0.95, 0.62, dark), box(1.86, 0.9, 0.2, 0, -0.5, 1.05, dark)));
  // The lantern on the dash.
  P.push(...T(GOLD, cyl(0.1, 0.12, 0.04, 0, 0.18, -2.26, gold), cone(0.12, 0.09, 0, 0.46, -2.26, gold)), ...T(LAMP, cyl(0.065, 0.075, 0.2, 0, 0.3, -2.26, 0xffd090)));
  for (let i = 0; i < 4; i++) P.push(...T(GOLD, cyl(0.009, 0.009, 0.24, Math.cos(i * 1.571 + 0.8) * 0.095, 0.3, -2.26 + Math.sin(i * 1.571 + 0.8) * 0.095, gold, 5)));
  // (You sit up high, so that the river shows over the dash.)
  for (const g of P) g.translate(0, -1.05, 0);
  // Your own arms, in red with white cuffs, and mittens on the reins. A rug over your knees.
  for (const s of [-1, 1]) {
    const arm = through([[s * 0.36, -0.62, 0.12], [s * 0.44, -0.72, -0.3], [s * 0.27, -0.56, -0.78]]);
    P.push(...T(CLOTH, tube(arm, 0.115, 0xc01820, 14, 14), sphere(0.142, s * 0.268, -0.558, -0.8, 0xf4f1ea, 1, 1, 0.62, 16), sphere(0.098, s * 0.24, -0.53, -0.95, 0x2c5a34, 0.95, 0.9, 1.25, 16), sphere(0.045, s * 0.17, -0.47, -0.96, 0x2c5a34, 1, 1, 1.5, 10)));
  }
  const rug = new THREE.CylinderGeometry(0.8, 0.8, 1.7, 28, 6, true, 0, Math.PI); rug.rotateZ(Math.PI / 2); rug.rotateX(-Math.PI / 2);
  { const p = rug.attributes.position; rug.computeBoundingBox(); if (rug.boundingBox!.max.y < 0.5) for (let i = 0; i < p.count; i++) p.setY(i, -p.getY(i)); }
  rug.scale(1, 0.45, 0.95); rug.translate(0, -1.75, -0.42); rug.computeVertexNormals();
  P.push(...T(CLOTH, paint(rug, 0x27502e)));
  // Behind you: the sack, bursting, and parcels tied with ribbon.
  P.push(...T(CLOTH, lathe([[0, -0.9], [0.8, -0.85], [1.0, -0.2], [0.95, 0.5], [0.72, 1.05], [0.42, 1.22], [0.6, 1.42], [0.5, 1.46]], 0x7a4a26, 22).translate(0, 0, 2.35)));
  P.push(...T(GOLD, tube(through(Array.from({ length: 9 }, (_, i) => [Math.cos(i * 0.785) * 0.45, 1.22, 2.35 + Math.sin(i * 0.785) * 0.45])), 0.035, gold, 30, 6)));
  for (const [x, y, z, s, c, r] of [[-0.72, 0.62, 1.5, 0.42, 0x1f6a8a, 0.3], [0.7, 0.55, 1.45, 0.5, 0x2f7a3a, -0.4], [0.12, 0.42, 1.36, 0.34, 0xc8a030, 0.7], [-0.5, 1.5, 2.2, 0.4, 0xb02040, 0.2], [0.35, 1.62, 2.4, 0.46, 0x5a3a90, 0.9]]) {
    const M = new THREE.Matrix4().makeRotationY(r).setPosition(x, y, z), rib = 0xf2e6c8;
    const bow = [box(s * 1.02, s * 1.02, s * 0.16, 0, 0, 0, rib), box(s * 0.16, s * 1.02, s * 1.02, 0, 0, 0, rib), sphere(s * 0.16, s * 0.15, s * 0.58, 0, rib, 1.4, 0.7, 0.6), sphere(s * 0.16, -s * 0.15, s * 0.58, 0, rib, 1.4, 0.7, 0.6)];
    for (const g of [...T(PAINT, box(s, s, s, 0, 0, 0, c)), ...T(CLOTH, ...bow)]) P.push(g.applyMatrix4(M));
  }
  return fuse(P);
}

/** The reins from your mittens, the traces from the shafts, and the lantern the leader wears. */
export function reinsModel() {
  const P: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    P.push(...T(PAINT, tube(through([[0.24, -0.53, -1.0], [0.3, -0.72, -2.4], [0.5, -0.85, -5.6], [0.5, -0.65, -9], [0.48, -0.45, -12.2], [0.45, -0.25, -15.4], [0.16, 0.1, -19.6]].map(([x, y, z]) => [x * s, y, z])), 0.016, 0x5a1a12, 60, 5)));
    P.push(...T(PAINT, tube(through([[0.9, -1.9, -2.3], [1.25, -1.5, -5.5], [1.22, -1.1, -9], [1.2, -0.9, -12], [1.18, -0.75, -15.2]].map(([x, y, z]) => [x * s, y, z])), 0.022, 0x7a1418, 40, 5)));
  }
  P.push(...T(LAMP, sphere(0.13, 0, -0.92, -20.1, 0xffd090, 1, 1.15, 1, 12)), ...T(GOLD, cone(0.13, 0.12, 0, -0.74, -20.1, 0xe8b040)));
  return fuse(P);
}

/** One reindeer, standing (+z is its tail). `aLeg` says how a part swings: its hip's height and depth, its place in the stride, and 1 for a foreleg, 2 for a hind leg. */
export function reindeerModel() {
  const coat = 0x7a5236, pale = 0xcdb79c, dark = 0x3a2418, horn = 0xb59a78, P: THREE.BufferGeometry[] = [];
  const add = (leg: number[], ...parts: THREE.BufferGeometry[]) => {
    for (const g of parts) {
      const n = g.attributes.position.count, a = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) a.set(leg, i * 4);
      g.setAttribute('aLeg', new THREE.BufferAttribute(a, 4)); P.push(g);
    }
  };
  const still = [0, 0, 0, 0];
  add(still, ...T(FUR, sphere(0.36, 0, 1.18, 0.02, coat, 0.85, 0.95, 1.95, 18), sphere(0.34, 0, 1.2, -0.42, coat, 0.88, 1.05, 1.0, 16), sphere(0.33, 0, 1.22, 0.5, coat, 0.88, 0.98, 1.0, 16), sphere(0.13, 0, 1.36, 0.86, pale, 0.8, 1.2, 0.9, 10), sphere(0.24, 0, 1.12, -0.7, pale, 0.8, 1.15, 0.8, 14)));
  add(still, ...T(FUR, tube(through([[0, 1.25, -0.58], [0, 1.55, -0.86], [0, 1.82, -1.0]]), 0.155, coat, 8, 12), sphere(0.15, 0, 1.9, -1.1, coat, 0.85, 0.95, 1.25, 14), sphere(0.1, 0, 1.83, -1.32, coat, 0.85, 0.8, 1.45, 12), sphere(0.055, 0, 1.84, -1.47, dark, 1.1, 0.9, 0.8, 8)));
  for (const s of [-1, 1]) {
    const beam = through([[0.06, 2.0, -1.04], [0.2, 2.22, -0.92], [0.36, 2.5, -0.86], [0.36, 2.78, -0.98], [0.28, 2.94, -1.12]].map(([x, y, z]) => [x * s, y, z]));
    add(still, ...T(FUR, sphere(0.07, s * 0.16, 1.98, -1.0, coat, 1.7, 0.55, 0.8, 8), tube(beam, 0.022, horn, 14, 6)));
    for (const [k, dx, dy, dz] of [[0.18, 0.02, 0.16, -0.2], [0.45, 0.1, 0.2, 0.06], [0.62, 0.12, 0.2, 0.04], [0.8, 0.1, 0.18, 0.02]]) {
      const a = beam.getPoint(k);
      add(still, ...T(FUR, tube(through([[a.x, a.y, a.z], [a.x + dx * s * 0.6, a.y + dy * 0.45, a.z + dz * 0.6], [a.x + dx * s, a.y + dy, a.z + dz]]), 0.014, horn, 5, 5)));
    }
    for (const [z, hip, ph] of [[-0.5, 1.1, s * 0.05], [0.56, 1.12, 0.5 + s * 0.05]]) {
      const hind = z > 0, b = hind ? 0.14 : 0;
      add([hip, z, ph, hind ? 2 : 1], ...T(FUR,
        tube(through([[s * 0.17, 1.15, z], [s * 0.17, 0.82, z + (hind ? 0.1 : -0.02)], [s * 0.16, 0.56, z + b]]), 0.075, coat, 6, 8),
        tube(through([[s * 0.16, 0.58, z + b], [s * 0.16, 0.3, z + b * 0.4], [s * 0.16, 0.08, z]]), 0.042, dark, 5, 7),
        cyl(0.045, 0.062, 0.1, s * 0.16, 0.05, z - 0.02, 0x15100c, 8)));
    }
  }
  // Harness: red bands, with gold bells.
  const band = (z: number, r: number, y: number) => tube(through(Array.from({ length: 17 }, (_, i) => [Math.cos(i * 0.3927) * r * 0.87, y + Math.sin(i * 0.3927) * r, z])), 0.026, 0xb01018, 32, 6);
  add(still, ...T(PAINT, band(-0.42, 0.375, 1.2), band(0.2, 0.365, 1.19)));
  for (let i = 0; i < 7; i++) { const a = 0.2 + i * 0.457; add(still, ...T(GOLD, sphere(0.04, Math.cos(a) * 0.34, 1.2 + Math.sin(a) * 0.39, -0.42, 0xf0c050, 1, 1, 1, 8))); }
  return fuse(P);
}
