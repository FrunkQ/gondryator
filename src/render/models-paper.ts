// The pop-up book's cast (the train's other window, packs/other-side.ts): everything cut from card.
// A card is a flat shape with a little thickness. Its surface id runs from SURF.card in the middle to
// SURF.card + 0.4 at the cut edge, so the shader knows how near the edge it is: it leaves a white rim
// there, and draws the outline in pencil when the colour has gone (render/shaders.ts).

import * as THREE from 'three/webgpu';
import { SURF, merge, colorize, type Part } from './model-kit';

const CREAM = 0xf4ead2, INK = 0x35466b, TOMATO = 0xe2543e, MOSS = 0x5f8f4e, FERN = 0x86ad58, MUSTARD = 0xe9b23c, SKY = 0x7fb9cc, PLUM = 0x8a5a86, BARK = 0x9a6b48;
export type Pt = [number, number];
/** What the cards are cut from just now: SURF.card, or another craft (models-craft.ts). Corrugated board is thick, and shows its flutes. */
let stock: number = SURF.card, thicker = 1;
export function inStock<A>(id: number, thick: number, f: () => A): A { const was = [stock, thicker]; stock = id; thicker = thick; try { return f(); } finally { [stock, thicker] = was; } }

/** A piece of card: an outline (anticlockwise, x across, y up), `rim` m of edge, stood at z and turned by `turn` about its own upright. */
export function card(pts: Pt[], color: number, z = 0, turn = 0, at: [number, number] = [0, 0], rim = 0.12, thick = 0.05): Part {
  thick *= thicker;
  const n = pts.length, v = pts.map(p => new THREE.Vector2(...p));
  // Step in from the edge by the rim, along the mitre of each corner.
  const inn = v.map((p, i) => {
    const a = v[(i + n - 1) % n], b = v[(i + 1) % n], e = p.clone().sub(a).normalize(), f = b.clone().sub(p).normalize();
    const m = new THREE.Vector2(-e.y - f.y, e.x + f.x), k = m.lengthSq() < 1e-4 ? 0 : 2 / m.lengthSq();
    return p.clone().addScaledVector(m, rim * Math.min(k, 1.6));
  });
  const P: number[] = [], M: number[] = [];
  const put = (p: THREE.Vector2, zz: number, m: number) => { P.push(p.x, p.y, zz); M.push(stock + m); };
  const tris = THREE.ShapeUtils.triangulateShape(inn, []);
  for (const s of [1, -1]) {
    const zz = s * thick / 2;
    for (const t of tris) for (const k of s > 0 ? t : [...t].reverse()) put(inn[k], zz, 0);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, q: [THREE.Vector2, number][] = [[v[i], 0.4], [v[j], 0.4], [inn[j], 0], [v[i], 0.4], [inn[j], 0], [inn[i], 0]];
      for (const [p, m] of s > 0 ? q : q.reverse()) put(p, zz, m);
    }
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, h = thick / 2;
    for (const [p, zz] of [[v[i], h], [v[i], -h], [v[j], -h], [v[i], h], [v[j], -h], [v[j], h]] as [THREE.Vector2, number][]) put(p, zz, thicker > 1 ? (zz > 0 ? 0.49 : 0.41) : 0.4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  g.rotateY(turn).translate(at[0], at[1], z);
  colorize(g, color, 0.94);
  g.setAttribute('mat', new THREE.Float32BufferAttribute(M, 1));
  return g;
}
export const rect = (w: number, h: number, x = 0, y = 0): Pt[] => [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y + h], [x - w / 2, y + h]];
/** A wobbly round, as if cut freehand. */
export const blob = (rx: number, ry: number, x: number, y: number, seed: number, n = 14, bump = 0.09): Pt[] => Array.from({ length: n }, (_, i) => {
  const a = i / n * 6.283, r = 1 + bump * Math.sin(i * 2.4 + seed) + bump * 0.6 * Math.sin(i * 4.1 + seed * 3);
  return [x + Math.cos(a) * rx * r, y + Math.sin(a) * ry * r];
});
/** A scalloped top on straight sides: hedges, awnings, clouds. */
export const scallop = (w: number, h: number, bumps: number, r: number): Pt[] => {
  const p: Pt[] = [[-w / 2, 0], [w / 2, 0]];
  for (let i = bumps - 1; i >= 0; i--) for (let k = 0; k < 5; k++) { const a = k / 4 * Math.PI, c = -w / 2 + (i + 0.5) * w / bumps; p.push([c + Math.cos(a) * w / bumps / 2 * 0.98, h + Math.sin(a) * r]); }
  return p;
};
const tab = (w: number, z = 0.5): Part => card(rect(w, 0.9, 0, -0.45), CREAM, z, 0, [0, 0], 0.06, 0.03).rotateX(-Math.PI / 2).translate(0, 0.03, 0);

export const tree = (h: number, w: number, a: number, b: number, seed: number, pointed = false): Part[] => {
  const crown: Pt[] = pointed ? [[-w / 2, h * 0.24], [w / 2, h * 0.24], [w * 0.2, h * 0.5], [w * 0.36, h * 0.5], [w * 0.13, h * 0.76], [w * 0.22, h * 0.76], [0, h], [-w * 0.22, h * 0.76], [-w * 0.13, h * 0.76], [-w * 0.36, h * 0.5], [-w * 0.2, h * 0.5]] : blob(w / 2, h * 0.34, 0, h * 0.64, seed);
  return [0, 1, 2].flatMap(k => [card(crown, k % 2 ? b : a, 0, k * Math.PI / 3), card(rect(0.3, h * (pointed ? 0.24 : 0.34)), BARK, 0, k * Math.PI / 3, [0, 0], 0.05)]).concat(tab(w * 0.75));
};
export const house = (w: number, h: number, wall: number, roof: number, door: number): Part[] => {
  const gable: Pt[] = [[-w / 2, 0], [w / 2, 0], [w / 2, h], [0, h + w * 0.36], [-w / 2, h]];
  const win = (x: number, y: number) => [card(rect(0.95, 1.1), CREAM, 0.08, 0, [x, y], 0.1, 0.03), card(rect(0.66, 0.82), INK, 0.11, 0, [x, y + 0.14], 0.04, 0.02), card(rect(0.06, 0.82), CREAM, 0.135, 0, [x, y + 0.14], 0.01, 0.01)];
  const side = (s: number) => card(rect(3, h), wall, -1.2, s * -1.05, [s * (w / 2 + 0.72), 0]);
  // The roof: two sheets hung from the ridge, out past the walls.
  const n = Math.hypot(1, 0.72), c = 1 / n, d = 0.72 / n, len = w / 2 * n + 0.45, M = new THREE.Matrix4();
  return [card(gable, wall), side(1), side(-1),
    ...[-1, 1].map(s => card(rect(2.6, len), roof).applyMatrix4(M.makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(s * c, -d, 0), new THREE.Vector3(d, s * c, 0)).setPosition(0, h + w * 0.36 + 0.05, -0.85))),
    card(rect(1.05, 1.9), door, 0.08, 0, [0, 0], 0.08, 0.03), card(blob(0.07, 0.07, 0.3, 0.95, 1, 8, 0), MUSTARD, 0.11, 0, [0, 0], 0.01, 0.02),
    ...win(-w * 0.31, 0.9), ...win(w * 0.31, 0.9), ...win(0, h * 0.72), card(rect(0.7, 1.5), TOMATO, -0.8, 0, [w * 0.27, h + w * 0.12], 0.07), tab(w * 0.8, 1)];
};
export const storeys = (n: number, body: number, trim: number): Part[] => Array.from({ length: n }, (_, i) => {
  const w = 4 - i * 0.32, y = i * 2.35, z = -i * 0.25;
  return [card(rect(w, 2.5), i % 2 ? trim : body, z, 0, [0, y], 0.1), ...Array.from({ length: 3 }, (_, k) => card([[-0.26, 0], [0.26, 0], [0.26, 0.85], [0, 1.2], [-0.26, 0.85]], INK, z + 0.06, 0, [(k - 1) * w * 0.29, y + 0.6], 0.05, 0.03))];
}).flat();
export const range = (seed: number, w: number, h: number): Pt[] => {
  const p: Pt[] = [[-w / 2, 0], [w / 2, 0]], n = 12;
  for (let i = n - 1; i > 0; i--) p.push([(i / n - 0.5) * w, h * Math.sin(i / n * Math.PI) ** 0.8 * (0.55 + 0.45 * Math.abs(Math.sin(i * 2.7 + seed)))]);
  return p;
};
export const flower = (petal: number, eye: number, y: number): Part[] => [
  card(Array.from({ length: 24 }, (_, i) => { const a = i / 24 * 6.283, r = 0.26 + 0.1 * Math.cos(a * 6); return [Math.cos(a) * r, y + Math.sin(a) * r] as Pt; }), petal, 0.03, 0, [0, 0], 0.03, 0.03), card(blob(0.1, 0.1, 0, y, 2, 10, 0), eye, 0.06, 0, [0, 0], 0.015, 0.02)];

export const PAPER_MODELS: Record<string, () => THREE.BufferGeometry> = {
  'card-tree': () => merge(tree(5, 2.7, MOSS, FERN, 1)),
  'card-poplar': () => merge(tree(5.6, 1.7, FERN, MOSS, 4)),
  'card-fir': () => merge(tree(5.4, 2.6, 0x3f7a62, 0x56947a, 0, true)),
  'card-bush': () => merge([card(scallop(2.4, 0.7, 3, 0.35), MOSS), card(scallop(1.8, 0.5, 2, 0.35), FERN, 0.35)]),
  'popup-house': () => merge(house(5.2, 3.6, MUSTARD, TOMATO, INK)),
  'popup-cottage': () => merge(house(4.4, 2.8, 0xf2d9c0, PLUM, MOSS)),
  'popup-barn': () => merge(house(6, 3.2, TOMATO, INK, CREAM)),
  'pull-tab': () => merge([card(rect(0.11, 1.2), FERN, 0, 0, [0, 0], 0.03, 0.03), card(blob(0.2, 0.09, 0.2, 0.5, 1, 9, 0), MOSS, 0.02, 0, [0, 0], 0.03, 0.03), ...flower(TOMATO, MUSTARD, 1.35)]),
  'pull-tab-blue': () => merge([card(rect(0.11, 1.05), MOSS, 0, 0, [0, 0], 0.03, 0.03), card(blob(0.2, 0.09, -0.2, 0.4, 1, 9, 0), FERN, 0.02, 0, [0, 0], 0.03, 0.03), ...flower(SKY, CREAM, 1.2)]),
  // A hedge folded like a concertina, 8 m long before it is stretched to its note.
  'concertina-hedge': () => merge(Array.from({ length: 10 }, (_, i) => card(scallop(0.94, 2.1 + 0.25 * Math.sin(i * 1.7), 1, 0.42), i % 2 ? MOSS : FERN, 0, (i % 2 ? 1 : -1) * 0.56, [-3.6 + i * 0.8, 0], 0.09))),
  'concertina-wave': () => merge([0, 1, 2].flatMap(r => [card(Array.from({ length: 34 }, (_, i) => i < 2 ? [i ? 4 : -4, 0] as Pt : [4 - (i - 2) / 31 * 8, 1.5 - r * 0.45 + 0.28 * Math.abs(Math.sin((i - 2) / 31 * 12.57 + r))] as Pt), [0x4f8fa8, SKY, 0xb5dbe2][r], r * 0.7, 0, [0, 0], 0.08)])),
  'card-tower': () => merge([...storeys(4, TOMATO, 0xf0c9a8), card([[-1.5, 0], [1.5, 0], [0, 2.2]], INK, -0.8, 0, [0, 9.4]), card(rect(0.08, 1.5), INK, -0.8, 0, [0, 11.5], 0.01), card([[0, 0], [1.2, 0.35], [0, 0.7]], MUSTARD, -0.8, 0, [0.04, 12.3], 0.06)]),
  'card-tower-blue': () => merge([...storeys(4, SKY, CREAM), card(blob(1.5, 1.4, 0, 0.6, 0, 14, 0), PLUM, -0.8, 0, [0, 9.2]), card(rect(0.08, 1.3), INK, -0.8, 0, [0, 11.1], 0.01), card(blob(0.2, 0.2, 0, 0, 0, 10, 0), MUSTARD, -0.8, 0, [0, 12.5], 0.04)]),
  'paper-range': () => merge([0, 1, 2, 3].map(i => card(range(i * 1.9, 66 - i * 7, 34 - i * 7.5), [0xb9c7d8, 0x93adc4, 0x7f9fa0, 0x7da36c][i], i * 7, 0, [Math.sin(i * 2) * 5, 0], 0.7, 0.2))),
  // For lines that glide: one wave of a paper hill.
  'paper-swell': () => merge([card(scallop(9.4, 7, 1, 2.2), 0x9dbb74, 0, 0, [0, 0], 0.3, 0.1), card(scallop(9.4, 5.2, 1, 1.6), 0x7da05a, 1.4, 0, [0, 0], 0.3, 0.1)]),
  // Rare: a folded-paper swan as big as a house.
  'paper-swan': () => {
    const f = (c: number, ...q: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(q, 3)); g.computeVertexNormals(); return colorize(g, c, 1); };
    const both = (c: number, a: number[], b: number[], d: number[]) => [f(c, ...a, ...b, ...d), f(c, a[0], a[1], -a[2], d[0], d[1], -d[2], b[0], b[1], -b[2])];
    const parts = [...both(0xf6efe0, [-3, 0, 0], [2.6, 0, 0], [3.8, 3, 0.9]), ...both(0xe6dcc8, [-3, 0, 0], [3.8, 3, 0.9], [-2.4, 2, 1.3]), ...both(0xf6efe0, [-3, 0, 0], [-2.4, 2, 1.3], [-3.6, 5.6, 0.05]), ...both(0xe0d4be, [-3, 0, 0], [-3.6, 5.6, 0.05], [-3.9, 5, 0]), ...both(TOMATO, [-3.6, 5.6, 0.12], [-5.1, 4.9, 0], [-3.8, 5.1, 0.1])];
    for (const p of parts) (p.getAttribute('mat').array as Float32Array).fill(SURF.card);
    return merge(parts);
  },
};
