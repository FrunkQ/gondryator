// The cast of the three drawn worlds out of the train's other window (packs/other-side.ts, render/craft.ts):
// a colouring book, a comic and a cardboard town. All cut with the pop-up book's scissors (models-paper.ts):
// what makes them crayon, print or marker pen is the surface id.

import * as THREE from 'three/webgpu';
import { merge, type Part } from './model-kit';
import { card, rect, blob, scallop, tree, house, range, flower, inStock, type Pt } from './models-paper';

// (Written out rather than imported from craft.ts, which is all shaders.)
const CRAYON = 22, COMIC = 23, KRAFT = 24, KRAFT_PRINT = 25, COMIC_PRINT = 26;
const crayon = (f: () => Part[]) => () => inStock(CRAYON, 1, () => merge(f()));
const comic = (f: () => Part[]) => () => inStock(COMIC, 1, () => merge(f()));
/** Card thick enough to show its flutes. */
const kraft = (f: () => Part[]) => () => inStock(KRAFT, 3.2, () => merge(f()));

/** A square of the printed sheet, w by h, facing +z at (x, y, z); `slot` picks a different one for each on a model. */
function print(id: number, w: number, h: number, x: number, y: number, z: number, slot = 0, turn = 0): Part {
  const g = new THREE.PlaneGeometry(w, h).toNonIndexed(), uv = g.getAttribute('uv'), n = uv.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([uv.getX(i), uv.getY(i), slot], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('mat', new THREE.BufferAttribute(new Float32Array(n).fill(id), 1));
  return g.rotateY(turn).translate(x, y, z);
}
const move = (parts: Part[], x: number, y: number, z = 0, rz = 0, ry = 0) => { for (const p of parts) p.rotateZ(rz).rotateY(ry).translate(x, y, z); return parts; };
const ring = (n: number, r: (i: number) => number, x = 0, y = 0): Pt[] => Array.from({ length: n }, (_, i) => { const a = i / n * 6.28318; return [x + Math.cos(a) * r(i), y + Math.sin(a) * r(i)]; });
/** A line drawn with something thick: a ribbon along the points. */
function stroke(pts: Pt[], w: number, color: number, z = 0): Part {
  const L: Pt[] = [], R: Pt[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * w / 2, ny = (b[0] - a[0]) / l * w / 2;
    L.push([p[0] + nx, p[1] + ny]); R.push([p[0] - nx, p[1] - ny]);
  });
  return card([...R, ...L.reverse()], color, z, 0, [0, 0], w * 0.22);
}
const wave = (n: number, f: (t: number) => Pt): Pt[] => Array.from({ length: n }, (_, i) => f(i / (n - 1)));

// ---------------------------------------------------------------- the colouring book
const C = { red: 0xe8262b, orange: 0xf58a1f, yellow: 0xffd21f, green: 0x2fa84a, lime: 0x8fd12f, blue: 0x2a6fe0, sky: 0x55bdf0, purple: 0x8a3fc0, pink: 0xff79b0, brown: 0x9a5a2c, skin: 0xffc79a, grey: 0x9aa0a8, black: 0x222222, white: 0xffffff };
const face = (x: number, y: number, s: number, z: number): Part[] => [
  card(blob(0.09 * s, 0.13 * s, x - 0.3 * s, y + 0.15 * s, 1, 8, 0), C.black, z, 0, [0, 0], 0.01), card(blob(0.09 * s, 0.13 * s, x + 0.3 * s, y + 0.15 * s, 1, 8, 0), C.black, z, 0, [0, 0], 0.01),
  stroke(wave(9, t => [x + (t - 0.5) * 1.0 * s, y - 0.12 * s - Math.sin(t * Math.PI) * 0.32 * s]), 0.1 * s, C.red, z)];
/** Head, triangle or trousers, stick arms in the air. */
const child = (dress: number, hair: number, skirt: boolean, h = 1): Part[] => {
  const p = [
    card(skirt ? [[-0.42, 0.55], [0.42, 0.55], [0.1, 1.2], [-0.1, 1.2]] : rect(0.42, 0.68, 0, 0.52), dress, 0, 0, [0, 0], 0.04),
    stroke([[-0.13, 0], [-0.12, 0.55]], 0.09, C.black, -0.03), stroke([[0.13, 0], [0.12, 0.55]], 0.09, C.black, -0.03),
    stroke([[0.12, 1.05], [0.5, 1.4]], 0.08, C.skin, -0.02), stroke([[-0.12, 1.05], [-0.52, 1.25]], 0.08, C.skin, -0.02),
    card(blob(0.33, 0.33, 0, 1.5, 2, 14, 0.04), C.skin, 0.02, 0, [0, 0], 0.04),
    card([[-0.36, 1.55], [0.36, 1.55], [0.34, 1.75], [0.2, 1.93], [0.08, 1.84], [0, 1.98], [-0.12, 1.85], [-0.24, 1.95], [-0.34, 1.75]], hair, -0.01, 0, [0, 0], 0.03),
    ...face(0, 1.47, 0.36, 0.06),
  ];
  for (const q of p) q.scale(h, h, 1);
  return p;
};
const smoke = (x: number, y: number): Part => stroke(wave(26, t => [x + t * 1.5 + Math.cos(t * 19) * (0.12 + 0.34 * t), y + t * 2.1 + Math.sin(t * 19) * (0.12 + 0.34 * t)]), 0.09, C.grey, -0.8);
const lollipop = (h: number, w: number, leaf: number, fruit: number): Part[] => [
  card([[-0.24, 0], [0.28, 0], [0.17, h * 0.5], [-0.15, h * 0.5]], C.brown, 0, 0, [0, 0], 0.08), card(ring(34, i => w * (0.5 + 0.022 * Math.cos(i * 0.55) + 0.018 * Math.cos(i * 1.3 + 1)), 0, h * 0.68), leaf, 0.06),
  ...(fruit ? [[-0.5, 0.2], [0.35, 0.5], [0.55, -0.25], [-0.15, -0.45], [-0.1, 0.75]].map(([x, y], i) => card(blob(0.2, 0.2, x * w * 0.5, h * 0.68 + y * w * 0.45, i, 9, 0.05), fruit, 0.13, 0, [0, 0], 0.05)) : [])];

const CRAYON_MODELS = {
  'cray-tree': crayon(() => lollipop(5, 2.5, C.green, 0)),
  'cray-apple': crayon(() => lollipop(4.6, 2.6, C.lime, C.red)),
  'cray-fir': crayon(() => tree(5.4, 2.8, C.green, C.green, 0, true).slice(0, 2)),
  'cray-bush': crayon(() => [card(scallop(2.4, 0.7, 3, 0.45), C.green)]),
  'cray-flower': crayon(() => [stroke([[0, 0], [0.05, 0.6], [0, 1.2]], 0.09, C.green), card(blob(0.22, 0.1, 0.22, 0.5, 1, 9, 0), C.lime, 0.02, 0, [0, 0], 0.03), ...flower(C.pink, C.yellow, 1.35)]),
  'cray-tulip': crayon(() => [stroke([[0, 0], [-0.04, 0.5], [0, 1]], 0.09, C.green), card(blob(0.1, 0.32, -0.17, 0.4, 1, 9, 0), C.green, 0.02, 0, [0, 0], 0.03), card([[-0.12, 0.95], [0.12, 0.95], [0.26, 1.2], [0.24, 1.55], [0.1, 1.32], [0, 1.58], [-0.1, 1.32], [-0.24, 1.55], [-0.26, 1.2]], C.red, 0.04, 0, [0, 0], 0.04)]),
  'cray-girl': crayon(() => child(C.pink, C.orange, true, 0.9)),
  'cray-boy': crayon(() => child(C.blue, C.brown, false, 0.8)),
  'cray-house': crayon(() => [...house(5.4, 3.6, C.yellow, C.red, C.blue).filter((_, i, a) => i !== 1 && i !== 2 && i < a.length - 1), smoke(1.6, 7)]),
  'cray-cottage': crayon(() => [...house(4.6, 3, C.sky, C.purple, C.orange).filter((_, i, a) => i !== 1 && i !== 2 && i < a.length - 1), smoke(1.3, 5.8)]),
  'cray-cat': crayon(() => [card(blob(1.5, 1.1, 0, 1.6, 3, 16, 0.04), C.orange), stroke(wave(12, t => [1.3 + t * 1.1, 1.4 + Math.sin(t * 4.2) * 1.2]), 0.28, C.orange, -0.05), ...[-0.9, -0.4, 0.5, 1].map(x => stroke([[x, 0], [x, 0.9]], 0.26, C.orange, -0.05)),
    card([[-2, 2.3], [-1.9, 3.6], [-1.35, 3.1], [-0.75, 3.1], [-0.2, 3.6], [-0.1, 2.3], [-0.5, 1.75], [-1.6, 1.75]], C.orange, 0.08), ...face(-1.05, 2.5, 0.8, 0.14), ...[-0.12, 0.1].flatMap(d => [stroke([[-1.5, 2.35 + d], [-2.6, 2.4 + d * 3]], 0.05, C.black, 0.15), stroke([[-0.6, 2.35 + d], [0.5, 2.4 + d * 3]], 0.05, C.black, 0.15)])]),
  // The bass: a caterpillar as long as its note.
  'cray-caterpillar': crayon(() => [...Array.from({ length: 8 }, (_, i) => card(blob(0.62, 0.95, -3.4 + i * 0.93, 1.05 + 0.14 * Math.sin(i * 1.9), i, 14, 0.03), [C.green, C.lime][i % 2], i * 0.02)), ...Array.from({ length: 7 }, (_, i) => stroke([[-3.4 + i * 0.93, 0.3], [-3.5 + i * 0.93, -0.05]], 0.14, C.black, -0.05)),
    card(blob(0.6, 1.1, 3.35, 1.4, 1, 14, 0.03), C.red, 0.25), ...face(3.35, 1.4, 0.75, 0.32), stroke([[3.2, 2.4], [3, 3.2]], 0.08, C.black), stroke([[3.5, 2.4], [3.75, 3.2]], 0.08, C.black)]),
  'cray-bus': crayon(() => [card([[-4, 0.5], [4, 0.5], [4, 2.3], [3.6, 3.3], [-4, 3.3]], C.red), ...[-3, -1.6, -0.2, 1.2, 2.6].map(x => card(rect(1, 1, x, 1.9), C.sky, 0.07, 0, [0, 0], 0.08)), ...[-2.4, 2.4].flatMap(x => [card(blob(0.75, 0.75, x, 0.7, 1, 14, 0.02), C.black, 0.1), card(blob(0.3, 0.3, x, 0.7, 1, 10, 0), C.yellow, 0.16, 0, [0, 0], 0.05)])]),
  // The tune: rockets and castle towers, as tall as the note is high.
  'cray-rocket': crayon(() => [card([[-1.1, 2], [1.1, 2], [1.35, 5], [0.95, 8], [0, 10.4], [-0.95, 8], [-1.35, 5]], C.sky, 0, 0, [0, 0], 0.2), card([[1.1, 2], [2.4, 0.6], [2.3, 2.6], [1.3, 4.4]], C.red, -0.06), card([[-1.1, 2], [-1.3, 4.4], [-2.3, 2.6], [-2.4, 0.6]], C.red, -0.06), card([[-1, 8], [1, 8], [0, 10.7]], C.red, 0.07), card(blob(0.66, 0.66, 0, 6, 1, 14, 0.02), C.yellow, 0.08), card([[-0.8, 2], [-0.95, 0.9], [-0.5, 1.3], [0, 0], [0.5, 1.3], [0.95, 0.9], [0.8, 2]], C.orange, 0.05)]),
  'cray-tower': crayon(() => [card([[-1.5, 0], [1.5, 0], [1.4, 8.2], [1.9, 8.2], [1.9, 9.6], [1.2, 9.6], [1.2, 9], [0.4, 9], [0.4, 9.6], [-0.4, 9.6], [-0.4, 9], [-1.2, 9], [-1.2, 9.6], [-1.9, 9.6], [-1.9, 8.2], [-1.4, 8.2]], C.grey, 0, 0, [0, 0], 0.2), card([[-0.5, 0], [0.5, 0], [0.5, 1.4], [0, 2], [-0.5, 1.4]], C.brown, 0.07), ...[3.6, 6].map((y, i) => card([[-0.35, 0], [0.35, 0], [0.35, 0.9], [0, 1.3], [-0.35, 0.9]], C.yellow, 0.07, 0, [i ? 0.4 : -0.4, y])), stroke([[0, 9], [0, 12]], 0.12, C.black, -0.05), card([[0.05, 12], [0.05, 10.8], [1.7, 11.5]], C.pink, -0.04)]),
  'cray-hills': crayon(() => [card(scallop(64, 14, 3, 11), C.green, 0, 0, [0, 0], 0.8), card(scallop(48, 8, 2, 12), C.lime, 5, 0, [8, 0], 0.7), ...face(-4, 14, 7, 5.6)]),
  // Once in a while: the best drawing in the book.
  'cray-dinosaur': crayon(() => [card([[-7, 1.5], [-3.4, 2.2], [-3.2, 0], [-2, 0], [-1.7, 1.8], [0.8, 1.8], [1, 0], [2.2, 0], [2.3, 3], [3.2, 6], [4.6, 6.6], [5.8, 6.7], [6.1, 7.6], [5, 8.4], [3.4, 8.4], [2.2, 7.2], [1.4, 5], [0, 4.6], [-2.4, 4.4], [-4.6, 2.8]], C.green, 0, 0, [0, 0], 0.16), ...[[-4.4, 2.9], [-3, 3.9], [-1.4, 4.5], [0.2, 4.7], [1.5, 5.6]].map(([x, y]) => card([[-0.6, 0], [0.6, 0], [-0.1, 1.3]], C.orange, -0.06, 0, [x, y - 0.1])), ...face(4.3, 7.5, 1.1, 0.08), ...[[-1, 3], [0.6, 3.4], [-2.6, 3.2], [2, 5]].map(([x, y], i) => card(blob(0.4, 0.34, x, y, i, 10, 0.05), C.purple, 0.06, 0, [0, 0], 0.07))]),
  'cray-swell': crayon(() => [card(scallop(9.4, 6.4, 1, 2), C.lime, 0, 0, [0, 0], 0.3)]),
};

// ---------------------------------------------------------------- the comic
const K = { red: 0xe0201c, yellow: 0xffd400, blue: 0x1e4fb8, cyan: 0x3fb0dc, night: 0x28305e, tan: 0xe8b77a, green: 0x2f9a4a, plum: 0x7a2f7a, steel: 0x8fa0b4, brick: 0xb8452c, cream: 0xf6ead0, orange: 0xf08020 };
const spiky = (n: number, a: number, b: number, sx = 1, x = 0, y = 0): Pt[] => ring(n * 2, i => (i % 2 ? a : b * (0.86 + 0.24 * Math.abs(Math.sin(i * 1.93))))).map(([p, q]) => [x + p * sx, y + q] as Pt);
const windows = (w: number, y0: number, y1: number, cols: number, lit: number): Part[] => {
  const out: Part[] = [];
  for (let y = y0, r = 0; y < y1; y += 1.35, r++) for (let k = 0; k < cols; k++) out.push(card(rect(w / cols * 0.5, 0.8), (r * 7 + k * 5) % 4 === 0 ? lit : K.night, 0.05, 0, [(k + 0.5 - cols / 2) * w / cols, y], 0.05, 0.02));
  return out;
};
const slab = (w: number, h: number, side: number, c: number, dark: number): Part[] => [card(rect(w, h), c, 0, 0, [0, 0], 0.12), card(rect(side, h), dark, -side / 2 * 0.95, Math.PI / 2 - 0.35, [w / 2 + side * 0.17, 0], 0.12)];
const burst = (r: number, c: number): Part[] => [card(spiky(12, r * 0.66, r * 1.12, 1.45), c, 0, 0, [0, 0], 0.12), card(spiky(12, r * 0.58, r * 0.92, 1.45), K.yellow, 0.1, 0, [0, 0], 0.09)];
const COMIC_MODELS = {
  'comic-hydrant': comic(() => [card([[-0.22, 0], [0.22, 0], [0.2, 0.55], [0.34, 0.55], [0.34, 0.75], [0.2, 0.75], [0.2, 0.85], [0, 1.05], [-0.2, 0.85], [-0.2, 0.75], [-0.34, 0.75], [-0.34, 0.55], [-0.2, 0.55]], K.red, 0, 0, [0, 0], 0.05)]),
  'comic-post': comic(() => [card(rect(0.12, 1), K.steel, 0, 0, [0, 0], 0.03), card(ring(8, () => 0.34, 0, 1.3), K.yellow, 0.04, 0, [0, 0], 0.05)]),
  'comic-lamp': comic(() => [card([[-0.14, 0], [0.14, 0], [0.09, 5.2], [-0.09, 5.2]], K.night, 0, 0, [0, 0], 0.05), stroke(wave(9, t => [t * 1.3, 5.1 + Math.sin(t * 2.4) * 0.6]), 0.15, K.night), card([[1, 5.1], [1.7, 5.1], [1.5, 5.5], [1.2, 5.5]], K.yellow, 0.04, 0, [0, 0], 0.05)]),
  'comic-tree': comic(() => [card([[-0.3, 0], [0.3, 0], [0.14, 2.2], [-0.14, 2.2]], K.brick), card(ring(40, i => 1.2 + 0.18 * Math.abs(Math.cos(i * 0.55)), 0, 3.4), K.green, 0.05), card(ring(28, i => 0.6 + 0.11 * Math.abs(Math.cos(i * 0.56)), -0.35, 3.85), 0x7cc04a, 0.1)]),
  // The snare is a noise, so it is drawn as one.
  'comic-pow': comic(() => [...move([...burst(2.1, K.red), print(COMIC_PRINT, 3.5, 1.75, 0, 0, 0.16)], 0, 4.2, 0, 0.05), card([[-0.25, 0], [0.12, 2.6], [0.8, 2.8]], K.red, -0.05)]),
  'comic-zap': comic(() => [...move([...burst(1.8, K.blue), print(COMIC_PRINT, 3.0, 1.5, 0, 0, 0.16, 0.5)], 0, 4.8, 0, -0.06), card([[0.1, 0], [-0.75, 2.2], [-0.15, 2.1], [-0.5, 3.8], [0.75, 1.6], [0.1, 1.75]], K.yellow, -0.05)]),
  'comic-shop': comic(() => [...slab(5, 4.2, 2.6, K.tan, K.brick), card(scallop(5.4, 0.35, 1, 0).map(([x, y]) => [x, y] as Pt), K.red, 0.5, 0, [0, 2.3]), ...[-2, -1, 0, 1, 2].map((x, i) => card(rect(0.95, 0.55, x, 0), i % 2 ? K.cream : K.red, 0.6, 0, [0, 1.85], 0.05)), card(rect(2.6, 1.5), K.cyan, 0.06, 0, [-0.9, 0.35], 0.08), card(rect(1, 1.8), K.blue, 0.06, 0, [1.6, 0], 0.08), ...windows(5, 3, 3.9, 4, K.yellow)]),
  // The bass: the longest car in town, as long as its note.
  'comic-limo': comic(() => [card([[-4, 0.55], [4, 0.55], [4, 1.35], [2.7, 1.6], [2, 2.45], [-2.6, 2.45], [-3.2, 1.6], [-4, 1.5]], K.plum, 0, 0, [0, 0], 0.1), card([[-2.9, 1.6], [2.4, 1.6], [1.8, 2.28], [-2.45, 2.28]], K.cyan, 0.06, 0, [0, 0], 0.07), ...[-2.6, 2.7].flatMap(x => [card(ring(16, () => 0.62, x, 0.6), K.night, 0.08, 0, [0, 0], 0.1), card(ring(10, () => 0.28, x, 0.6), K.cream, 0.13, 0, [0, 0], 0.05)]), card(rect(8, 0.12, 0, 1.1), K.yellow, 0.05, 0, [0, 0], 0.03)]),
  'comic-wall': comic(() => [card(rect(8, 2.6), K.brick, 0, 0, [0, 0], 0.1), card(rect(8.2, 0.3), K.cream, 0.05, 0, [0, 2.6], 0.06), ...Array.from({ length: 14 }, (_, i) => card(rect(0.62, 0.24), K.orange, 0.04, 0, [-3.5 + (i * 2.63) % 7.2, 0.3 + (i * 0.71) % 2], 0.04, 0.02))]),
  // The tune: the skyline.
  'comic-block': comic(() => [...slab(3.8, 11, 2.4, K.cyan, K.blue), ...windows(3.6, 1.2, 10.2, 4, K.yellow), card(rect(0.14, 1.4), K.night, -0.8, 0, [-1, 11], 0.03), card(rect(0.14, 1.4), K.night, -0.8, 0, [0.6, 11], 0.03), card([[-1.4, 12.2], [1, 12.2], [1, 13.6], [-0.2, 14.5], [-1.4, 13.6]], K.brick, -0.75)]),
  'comic-spire': comic(() => [...slab(3.6, 7, 2, K.orange, K.brick), ...windows(3.4, 1.2, 6.4, 4, K.yellow), card(rect(2.6, 3.4), K.orange, -0.1, 0, [0, 7]), ...move(windows(2.4, 0.5, 3, 3, K.yellow), 0, 7, -0.08), card([[-1, 0], [1, 0], [0.16, 3.4], [0, 5], [-0.16, 3.4]], K.cream, -0.15, 0, [0, 10.4])]),
  'comic-skyline': comic(() => [0, 1].flatMap(r => { const p: Pt[] = [[-34, 0], [34, 0]]; for (let i = 11; i >= 0; i--) { const h = (r ? 11 : 19) + 11 * Math.abs(Math.sin(i * 2.3 + r * 4)), x = -34 + i * 68 / 12; p.push([x + 68 / 12, h], [x + 0.05, h]); } return [card(p, r ? K.plum : K.blue, r * 6, 0, [0, 0], 0.5)]; })),
  // Now and then somebody in a cape, up to no harm at all.
  'comic-hero': comic(() => move([card([[-3.2, -0.5], [-1, 0.1], [0.3, 0.4], [-0.4, 0.95], [-3.6, 1.1], [-3, 0.3]], K.red, -0.06), card([[-2.6, -0.45], [-0.6, -0.4], [0.9, -0.2], [0.9, 0.55], [-0.6, 0.35], [-2.6, -0.05]], K.blue, 0, 0, [0, 0], 0.07), stroke([[0.7, 0.2], [2.5, 0.5]], 0.32, K.blue, 0.05), card(blob(0.26, 0.22, 2.6, 0.52, 1, 9, 0), K.tan, 0.08, 0, [0, 0], 0.05), card(blob(0.42, 0.4, 1.2, 0.72, 1, 12, 0.02), K.tan, 0.08, 0, [0, 0], 0.06), card([[0.8, 0.78], [1.6, 0.76], [1.5, 1.12], [1, 1.2]], K.night, 0.1, 0, [0, 0], 0.05), card(rect(0.9, 0.26, 0, -0.42), K.yellow, 0.06, 0, [-0.6, 0.25], 0.05)], 0, 7.5, 0, 0.14)),
  'comic-swell': comic(() => [card([[-4.8, 0], [4.8, 0], [4.8, 6.6], [3.2, 6.6], [3.2, 8.4], [0.6, 8.4], [0.6, 5.8], [-1.8, 5.8], [-1.8, 7.4], [-4.8, 7.4]], K.night, 0, 0, [0, 0], 0.3)]),
};

// ---------------------------------------------------------------- the cardboard town
const PLAIN = 0x000000, M = { black: 0x101010, red: 0xd8342a, blue: 0x2a5fd0, green: 0x2f9a48, yellow: 0xf2c21a, purple: 0x7a3fb0, orange: 0xf07a22 };
/** A carton standing at (x, y, z): front, back, sides and lid; `open` turns its flaps up. Its maker's name on the front. */
const carton = (w: number, h: number, d: number, x: number, y: number, z: number, slot: number, turn = 0, open = false, name = true): Part[] => {
  const p = [card(rect(w, h), PLAIN, d / 2), card(rect(w, h), PLAIN, -d / 2), card(rect(d, h), PLAIN, 0, Math.PI / 2, [w / 2, 0]), card(rect(d, h), PLAIN, 0, -Math.PI / 2, [-w / 2, 0])];
  if (open) for (const s of [1, -1]) p.push(card(rect(w * 0.96, d * 0.48), PLAIN).rotateX(s * 0.7).translate(0, h, s * d / 2), card(rect(d * 0.9, w * 0.3), PLAIN).rotateX(0.5).rotateY(s * Math.PI / 2).translate(s * w / 2, h, 0));
  else p.push(card(rect(w, d, 0, -d / 2), PLAIN).rotateX(-Math.PI / 2).translate(0, h, 0));
  if (name) { const lw = Math.min(w * 0.84, h * 1.55); p.push(print(KRAFT_PRINT, lw, lw / 2, 0, h * 0.5, d / 2 + 0.1, slot)); }
  return move(p, x, y, z, 0, turn);
};
/** A window or a door drawn on with a pen. */
const pane = (x: number, y: number, w: number, h: number, z: number, c = M.blue): Part[] => [card(rect(w, h), c, z, 0, [x, y], 0.09, 0.006), stroke([[x, y], [x, y + h]], 0.09, M.black, z + 0.02), stroke([[x - w / 2, y + h / 2], [x + w / 2, y + h / 2]], 0.09, M.black, z + 0.02)];
const slot = (pts: Pt[], c: number): Part[] => [card(pts, c), card(pts, c, 0, Math.PI / 2)];
const KRAFT_MODELS = {
  'kraft-flag': kraft(() => [card(rect(0.09, 1.7), PLAIN, 0, 0, [0, 0], 0.02), card([[0.05, 1], [1, 1.32], [0.05, 1.7]], M.red, 0.03, 0, [0, 0], 0.07, 0.02)]),
  'kraft-bloom': kraft(() => [card(rect(0.1, 1.1), M.green, 0, 0, [0, 0], 0.02), card(ring(16, i => 0.3 + 0.09 * Math.cos(i * 6.28318 * 5 / 16), 0, 1.3), M.yellow, 0.05, 0, [0, 0], 0.07, 0.02)]),
  'kraft-tree': kraft(() => [...slot([[-0.3, 0], [0.3, 0], [0.26, 1.6], [-0.26, 1.6]], PLAIN), ...slot(ring(14, i => 1.5 + 0.13 * Math.cos(i * 2.7), 0, 3.1), M.green)]),
  'kraft-fir': kraft(() => slot([[-0.22, 0], [0.22, 0], [0.22, 0.9], [1.5, 0.9], [0.75, 2.3], [1.1, 2.3], [0.5, 3.7], [0.75, 3.7], [0, 5.2], [-0.75, 3.7], [-0.5, 3.7], [-1.1, 2.3], [-0.75, 2.3], [-1.5, 0.9], [-0.22, 0.9]], M.green)),
  'kraft-bush': kraft(() => slot(scallop(2, 0.6, 3, 0.34), M.green)),
  // The snare: boxes, dropped off by somebody in a hurry.
  'kraft-stack': kraft(() => [...carton(4.4, 2.9, 3, 0, 0, 0, 0.1, 0.06), ...carton(3.4, 2.3, 2.4, -0.4, 3.05, 0, 0.45, -0.12), ...carton(2.1, 1.6, 1.8, 0.4, 5.45, 0, 0.8, 0.2, true)]),
  'kraft-pair': kraft(() => [...carton(5, 3.6, 3, 0, 0, 0, 0.25, -0.05, true), ...carton(2.6, 2, 2, 3.7, 0, 0.8, 0.6, 0.25)]),
  'kraft-house': kraft(() => [...carton(5, 3.4, 3.4, 0, 0, 0, 0.3, 0, false, false), ...[1, -1].map(s => card(rect(5.7, 2.75), M.red).rotateX(-s * 0.93).translate(0, 3.35, s * 2.25)), ...[-1, 1].map(s => card([[-1.7, 0], [1.7, 0], [0, 1.5]], PLAIN, 0, Math.PI / 2, [s * 2.5, 3.4])), ...pane(-1.5, 1.2, 1.1, 1.2, 1.88), ...pane(1.5, 1.2, 1.1, 1.2, 1.88), card(rect(1.1, 2.1), M.orange, 1.88, 0, [0, 0], 0.09, 0.006), print(KRAFT_PRINT, 2.2, 1.1, 0, 2.72, 1.9, 0.7).scale(1, 1, 1)]),
  // The bass: a goods train of cartons, stretched to its note.
  'kraft-goods': kraft(() => [-2.75, 0, 2.75].flatMap((x, i) => [...carton(2.5, 2.1, 2, x, 0.6, 0, 0.2 + i * 0.3), ...[-0.75, 0.75].map(o => card(ring(14, () => 0.45, x + o, 0.45), M.black, 1.12, 0, [0, 0], 0.08))])),
  'kraft-wall': kraft(() => [card([[-4, 0], [4, 0], [4, 2.8], [3, 2.8], [3, 2.2], [2, 2.2], [2, 2.8], [1, 2.8], [1, 2.2], [0, 2.2], [0, 2.8], [-1, 2.8], [-1, 2.2], [-2, 2.2], [-2, 2.8], [-3, 2.8], [-3, 2.2], [-4, 2.2]], PLAIN), print(KRAFT_PRINT, 3.4, 1.7, -1.7, 1.05, 0.12, 0.15), print(KRAFT_PRINT, 3.4, 1.7, 2, 1.05, 0.12, 0.55)]),
  // The tune: tower blocks, a carton to a floor and windows in blue pen.
  'kraft-tower': kraft(() => [0, 1, 2].flatMap(i => { const w = 4 - i * 0.55, y = i * 3.7; return [...carton(w, 3.6, 3 - i * 0.4, (i % 2) * 0.3, y, 0, 0, (i % 2 ? -1 : 1) * 0.07, i === 2, false), ...[-1, 0, 1].flatMap(k => [0.5, 2].map(v => card(rect(0.62, 0.95), i % 2 ? M.yellow : M.blue, 1.72 - i * 0.2, 0, [k * w * 0.29 + (i % 2) * 0.3, y + v], 0.07, 0.006)))]; })),
  'kraft-castle': kraft(() => [card(ring(4, () => 1).map((_, i) => [[-1.5, 0], [1.5, 0], [1.5, 8.6], [-1.5, 8.6]][i] as Pt), PLAIN, 1.2), ...carton(3, 8.6, 2.4, 0, 0, 0, 0, 0, false, false), card([[-1.9, 0], [1.9, 0], [1.9, 1.4], [1.1, 1.4], [1.1, 0.8], [0.4, 0.8], [0.4, 1.4], [-0.4, 1.4], [-0.4, 0.8], [-1.1, 0.8], [-1.1, 1.4], [-1.9, 1.4]], M.purple, 1.4, 0, [0, 8.2]), card([[-0.5, 0], [0.5, 0], [0.5, 1.3], [0, 1.9], [-0.5, 1.3]], M.black, 1.34, 0, [0, 0], 0.07, 0.006), ...[3.4, 5.8].map(y => card([[-0.3, 0], [0.3, 0], [0.3, 0.9], [0, 1.3], [-0.3, 0.9]], M.blue, 1.34, 0, [0, y], 0.06, 0.006)), card(rect(0.1, 2.6), PLAIN, 0, 0, [0, 8.6], 0.02), card([[0.05, 10], [1.5, 10.6], [0.05, 11.2]], M.orange, 0.03)]),
  'kraft-range': kraft(() => [0, 1, 2].map(i => card(range(i * 1.9 + 1, 66 - i * 8, 32 - i * 8), i === 1 ? M.green : PLAIN, i * 7, 0, [Math.sin(i * 2) * 5, 0], 0.7, 0.3))),
  // Rare: somebody's robot.
  'kraft-robot': kraft(() => [...carton(3.6, 3.4, 2.2, 0, 2.6, 0, 0.35), ...carton(2.4, 1.9, 1.8, 0, 6.2, 0, 0, 0, false, false), ...[-1, 1].flatMap(s => [...carton(1.1, 2.6, 1.3, s * 1, 0, 0, 0, 0, false, false), ...carton(0.8, 3, 0.9, s * 2.4, 3.2 + (s > 0 ? 1.2 : 0), 0, 0, 0, false, false), card(ring(14, () => 0.38, s * 0.55, 7.35), M.yellow, 1.02, 0, [0, 0], 0.08), card(ring(8, () => 0.13, s * 0.55, 7.35), M.black, 1.12, 0, [0, 0], 0.02)]), stroke(wave(9, t => [(t - 0.5) * 1.4, 6.75 - Math.sin(t * Math.PI) * 0.22]), 0.12, M.black, 1.02), stroke([[0, 8.1], [0.15, 9.3]], 0.12, PLAIN), card(blob(0.28, 0.28, 0.17, 9.4, 1, 10, 0), M.red, 0.05, 0, [0, 0], 0.07)]),
  'kraft-swell': kraft(() => [card(scallop(9.4, 6.6, 1, 2), PLAIN, 0, 0, [0, 0], 0.3)]),
};

export const CRAFT_MODELS: Record<string, () => THREE.BufferGeometry> = { ...CRAYON_MODELS, ...COMIC_MODELS, ...KRAFT_MODELS };
/** Which material a model wears, if not the scenery's own. */
export const craftOf = (model: string) => (model.startsWith('cray-') || model.startsWith('comic-') ? 'flat' : model.startsWith('kraft-') ? 'kraft' : null);
