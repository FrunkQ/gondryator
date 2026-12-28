// The breakfast table's models (render/table.ts): a drum kit in pieces, milk bottles, speakers, an accordion, a toaster
// and the breakfast things. The `mat` number says what a part is made of, and how it moves when it is played.
// `fine` false gives the same thing in far fewer triangles, for the hundreds that stand further off.

import * as THREE from 'three/webgpu';
import { T, box, colorize, cyl, lathe, merge, sphere, type Part } from './model-kit';

export const MATT = 0, SHELL = 1, CHROME = 2, SKIN = 3, CYMBAL = 4, CONE = 5, LIQUID = 6, COIL = 7, GLAZE = 8, TOLEX = 9, TOAST = 10, HOOP = 11, BELLOWS = 12;
const STEEL = 0xc8ccd2, HIDE = 0xf3ecdc, BRASS = 0xd9a63c;

/** A part turned to lie along z (cylinders stand along y). */
const lay = (g: Part, x: number, y: number, z: number, tip = 0): Part => { g.rotateX(Math.PI / 2 + tip); g.translate(x, y, z); return g; };
const ring = (R: number, r: number, hex: number, around: number, n = 6): Part => colorize(new THREE.TorusGeometry(R, r, n, around).rotateX(Math.PI / 2), hex, 1);
/** Something thrown on a wheel: a lathe through a smooth curve. */
const pot = (pts: [number, number][], hex: number, seg: number, up = 40): Part => colorize(new THREE.LatheGeometry(new THREE.SplineCurve(pts.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(up).map(p => p.set(Math.max(0.001, p.x), p.y)), seg), hex, 0.85);
/** A strut from a to b. */
function rod(a: number[], b: number[], r: number, hex: number, seg = 6): Part {
  const p = new THREE.Vector3(...a as [number, number, number]), d = new THREE.Vector3(...b as [number, number, number]).sub(p), g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  const m = p.addScaledVector(d, 0.5); g.translate(m.x, m.y, m.z);
  return colorize(g, hex, 1);
}
/** A drum standing upright: its shell, hoops, lugs and skin. */
function drum(r: number, h: number, fine: boolean): Part[] {
  const n = fine ? 30 : 12, P: Part[] = T(SHELL, colorize(new THREE.CylinderGeometry(r, r, h, n, 1, true), 0xffffff, 1));
  P.push(...T(SKIN, colorize(new THREE.CylinderGeometry(r * 0.97, r * 0.97, 0.01, n).translate(0, h / 2, 0), HIDE, 1)));
  if (!fine) return P;
  for (const e of [-1, 1]) P.push(...T(HOOP, ring(r * 1.03, 0.017, 0xffffff, n).translate(0, e * h * 0.48, 0)));
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; P.push(...T(CHROME, box(0.03, h * 0.46, 0.035, 0, 0, r + 0.014, STEEL).rotateY(a), rod([Math.sin(a) * (r + 0.03), -h * 0.48, Math.cos(a) * (r + 0.03)], [Math.sin(a) * (r + 0.03), h * 0.48, Math.cos(a) * (r + 0.03)], 0.006, STEEL, 4))); }
  return P;
}
const tripod = (y: number, r: number, x = 0, z = 0) => T(CHROME, ...[0, 1, 2].map(k => { const a = k * 2.094 + 0.4; return rod([x, y, z], [x + Math.sin(a) * r, 0.01, z + Math.cos(a) * r], 0.011, STEEL, 5); }));
/** A cymbal, grooved in the shader, bell and all. */
const cymbal = (r: number, y: number, fine: boolean, up = 1, x = 0, z = 0) => T(CYMBAL, lathe(([[0.001, 0.045], [0.12, 0.04], [0.2, 0.018], [0.6, 0.008], [1, -0.012], [1, -0.02], [0.2, 0.0]] as [number, number][]).map(([a, b]) => [a * r, b * up * (r / 0.3)] as [number, number]), BRASS, fine ? 36 : 12).translate(x, y, z));

/** A kick: the big drum with its face to you, two toms on top and a crash cymbal behind. */
export function kickDrum(fine: boolean) {
  const P = drum(0.5, 0.42, fine).map(g => lay(g, 0, 0.53, 0));
  for (const e of [-1, 1]) {
    P.push(...drum(0.17, 0.18, fine).map(g => g.rotateX(0.3).rotateZ(-e * 0.14).translate(e * 0.23, 1.2, -0.02)));
    if (fine) P.push(...T(CHROME, rod([0, 1.0, 0], [e * 0.1, 1.17, 0], 0.014, STEEL), rod([e * 0.44, 0.4, 0.05], [e * 0.6, 0.01, 0.2], 0.012, STEEL)));
  }
  if (fine) P.push(...tripod(0.35, 0.28, 0, -0.42), ...T(CHROME, sphere(0.03, 0, 1.6, -0.42, STEEL)));
  P.push(...T(CHROME, rod([0, 0.3, -0.42], [0, 1.62, -0.42], 0.013, STEEL, fine ? 6 : 3)), ...cymbal(0.38, 1.56, fine, 1, 0, -0.42));
  return merge(P);
}
export function snareDrum(fine: boolean) {
  const P = drum(0.3, 0.17, fine).map(g => g.rotateX(0.12).translate(0, 0.66, 0));
  P.push(...tripod(0.3, 0.3), ...T(CHROME, rod([0, 0.28, 0], [0, 0.56, 0], 0.016, STEEL, fine ? 6 : 3)));
  // A pair of sticks across it.
  if (fine) for (const e of [-1, 1]) P.push(...T(MATT, rod([e * 0.03, 0.79, 0.3], [e * 0.2, 0.75, -0.24], 0.011, 0xd9b483), sphere(0.018, e * 0.2, 0.75, -0.25, 0xd9b483)));
  return merge(P);
}
export function hiHat(fine: boolean) {
  return merge([...(fine ? tripod(0.28, 0.2) : []), ...T(CHROME, rod([0, 0.02, 0], [0, 1.02, 0], 0.011, STEEL, fine ? 6 : 3)), ...cymbal(0.23, 0.9, fine), ...(fine ? cymbal(0.23, 0.875, fine, -1) : [])]);
}
/** A little guitar-shop speaker: black cloth, brass corners, two cones. */
export function speaker(fine: boolean) {
  const P: Part[] = [...T(TOLEX, box(0.78, 0.9, 0.42, 0, 0.47, -0.02, 0x2a2622)), ...T(HOOP, box(0.7, 0.8, 0.012, 0, 0.47, 0.194, 0xffffff)), ...T(SHELL, box(0.63, 0.73, 0.012, 0, 0.47, 0.2, 0xffffff))];
  for (const [y, r] of [[0.33, 0.21], [0.67, 0.12]]) {
    P.push(...T(CONE, lay(lathe([[0.001, -0.02], [r * 0.32, -0.015], [r * 0.36, -0.045], [r * 0.9, 0.0], [r, 0.02]], 0x3a3634, fine ? 26 : 10), 0, y, 0.258)));
    if (fine) P.push(...T(CHROME, ring(r * 1.03, 0.012, STEEL, 28).rotateX(Math.PI / 2).translate(0, y, 0.222)));
  }
  if (fine) {
    for (const x of [-1, 1]) for (const y of [0.04, 0.9]) P.push(...T(CYMBAL, box(0.07, 0.07, 0.44, x * 0.365, y, -0.02, BRASS)));
    P.push(...T(TOLEX, rod([-0.16, 0.97, 0], [0.16, 0.97, 0], 0.02, 0x15120f)));
  }
  return merge(P);
}
const BOTTLE: [number, number][] = [[0.001, 0], [0.17, 0.004], [0.2, 0.035], [0.2, 0.52], [0.18, 0.62], [0.1, 0.8], [0.085, 0.92], [0.11, 0.95], [0.11, 1.0], [0.08, 1.0]];
export const bottleGlass = (fine: boolean) => merge(T(GLAZE, pot(BOTTLE, 0xffffff, fine ? 26 : 10, fine ? 34 : 10)));
/** What is in it: a metre's worth, squashed in the shader to the height of the note. */
export const bottleMilk = (fine: boolean) => merge(T(LIQUID, lathe([[0.001, 0.02], [0.16, 0.03], [0.182, 0.06], [0.182, 0.56], [0.001, 0.56]], 0xffffff, fine ? 22 : 10)));
/** An accordion a metre long (z from 0 to 1): the shader draws it out along the path for as long as its chord holds. */
export function accordion() {
  const n = 22, pos: number[] = [], idx: number[] = [], w = 0.3, h = 0.62, C = [[-w, 0.05], [w, 0.05], [w, h], [-w, h]];
  for (let i = 0; i <= n * 2; i++) for (let k = 0; k < 4; k++) for (const kk of [k, (k + 1) % 4]) { const out = i % 2 ? 1 : 0.84, [x, y] = C[kk]; pos.push(x * out, (y - 0.33) * out + 0.33, 0.06 + 0.88 * i / (n * 2)); }
  for (let i = 0; i < n * 2; i++) for (let k = 0; k < 4; k++) { const a = i * 8 + k * 2, b = a + 8; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const f = g.toNonIndexed(); f.computeVertexNormals();
  const P = T(BELLOWS, colorize(f, 0xffffff, 1));
  for (const z of [0.03, 0.97]) {
    P.push(...T(SHELL, box(0.7, 0.72, 0.06, 0, 0.36, z, 0xffffff)), ...T(CHROME, box(0.73, 0.03, 0.065, 0, 0.71, z, STEEL)));
    for (let k = 0; k < 7; k++) P.push(...T(GLAZE, box(0.1, 0.075, 0.02, 0.26, 0.09 + k * 0.09, z + (z > 0.5 ? 0.035 : -0.035), 0xfff8ea)));
  }
  return merge(P);
}

// ------------------------------------------------------------------ the breakfast things, many times life size
function slab(w: number, h: number, d: number, r: number, hex: number): Part {
  const s = new THREE.Shape(), x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return colorize(new THREE.ExtrudeGeometry(s, { depth: d - 0.3, bevelEnabled: true, bevelSize: 0.15, bevelThickness: 0.15, bevelSegments: 4, curveSegments: 10 }).translate(0, 0, -(d - 0.3) / 2), hex, 1);
}
export function toaster() {
  const P: Part[] = [...T(GLAZE, slab(6.2, 4.0, 3.6, 1.5, 0xd8402a).translate(0, 2.55, 0)), ...T(GLAZE, box(6.6, 0.5, 4.0, 0, 0.3, 0, 0x1d3f46), box(0.35, 1.9, 1.3, 3.2, 2.2, 0, 0x1d3f46), box(0.7, 0.3, 1.0, 3.55, 2.9, 0, 0xf2e3c0))];
  for (const z of [-0.75, 0.75]) P.push(...T(COIL, box(4.6, 0.06, 0.8, 0, 4.72, z, 0xff5a20)), ...T(MATT, box(4.9, 0.05, 0.1, 0, 4.73, z - 0.45, 0x1a1a1c), box(4.9, 0.05, 0.1, 0, 4.73, z + 0.45, 0x1a1a1c)));
  // A ribbon of brightwork round its middle.
  for (const y of [1.5, 1.8, 2.1]) P.push(...T(CHROME, box(5.4, 0.08, 0.1, 0, y, 1.83, STEEL), box(5.4, 0.08, 0.1, 0, y, -1.83, STEEL)));
  return merge(P);
}
export function toast() {
  const s = new THREE.Shape(); s.moveTo(-1.7, -1.7); s.lineTo(1.7, -1.7); s.lineTo(1.7, 0.7); s.bezierCurveTo(2.5, 1.0, 2.1, 2.0, 1.2, 1.9); s.lineTo(-1.2, 1.9); s.bezierCurveTo(-2.1, 2.0, -2.5, 1.0, -1.7, 0.7); s.lineTo(-1.7, -1.7);
  return merge(T(TOAST, colorize(new THREE.ExtrudeGeometry(s, { depth: 0.34, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, -0.17), 0xffffff, 1)));
}
/** What stands round the edge: a mug, a jam jar, an egg, books, oranges, a teapot, a pepper mill. */
export function breakfast(k: number) {
  const P: Part[] = [];
  const mug = (c: number, band: number) => [...T(GLAZE, lathe([[0.001, 0], [2.4, 0], [2.7, 0.3], [2.7, 6], [2.6, 6.2], [2.4, 6], [2.4, 0.6], [0.001, 0.6]], c, 40), cyl(2.73, 2.73, 1.1, 0, 3.6, 0, band, 40), colorize(new THREE.TorusGeometry(1.5, 0.38, 10, 26, Math.PI).rotateZ(-Math.PI / 2).translate(2.6, 3.2, 0), c, 1)), ...T(MATT, cyl(2.4, 2.4, 0.05, 0, 5.3, 0, 0x3a1f10, 36))];
  if (k === 0) P.push(...mug(0xf0e6d0, 0x2f7f86));
  else if (k === 1) P.push(...T(LIQUID, lathe([[0.001, 0.1], [2.5, 0.2], [2.6, 0.5], [2.6, 4.9], [0.001, 4.9]], 0xb3182a, 36)), ...T(GLAZE, lathe([[2.62, 5.0], [2.2, 5.6], [2.2, 6]], 0xd8d0c0, 36), cyl(2.45, 2.45, 0.9, 0, 6.3, 0, 0xe8b23c, 40)), ...T(MATT, cyl(2.66, 2.66, 2.2, 0, 2.6, 0, 0xf4ecd8, 40)));
  else if (k === 2) P.push(...T(GLAZE, pot([[0.001, 0], [1.7, 0], [1.6, 0.25], [0.6, 0.9], [0.6, 1.4], [1.6, 2.2], [1.85, 3.4], [1.7, 3.4], [1.4, 2.4], [0.001, 2.0]], 0x3f6fa8, 36)), ...T(MATT, sphere(1.6, 0, 3.6, 0, 0xe2b48c, 1, 1.32, 1, 30)));
  else if (k === 3) { let y = 0; for (const [w, d, h, c, r] of [[9, 6.6, 1.5, 0x27515c, 0.1], [8, 6, 1.1, 0xc9822b, -0.14], [8.4, 5.6, 1.7, 0x6a3558, 0.22]]) { P.push(...T(TOLEX, ...[box(w, 0.14, d, 0, y + 0.07, 0, c), box(w, 0.14, d, 0, y + h - 0.07, 0, c), box(0.16, h, d, -w / 2, y + h / 2, 0, c)].map(g => g.rotateY(r)))); P.push(...T(MATT, box(w - 0.4, h - 0.28, d - 0.4, 0, y + h / 2, 0, 0xeadfc6).rotateY(r))); y += h; } P.push(...mug(0xd96f4a, 0xf0e2c8).map(g => g.scale(0.7, 0.7, 0.7).translate(0.6, y, 0))); }
  else if (k === 4) for (const [x, z, y, r] of [[-1.9, 0, 1.9, 1.95], [2, 0.4, 1.9, 2.0], [0.1, 1.7, 1.8, 1.85], [0, 0.6, 4.8, 1.9]]) P.push(...T(MATT, sphere(r, x, y, z, 0xf08a1c, 1, 0.94, 1, 28)), ...T(MATT, cyl(0.12, 0.2, 0.14, x, y + r * 0.93, z, 0x4f6a28, 6)));
  else if (k === 5) P.push(...T(GLAZE, pot([[0.001, 0], [2.2, 0], [2.3, 0.4], [3.6, 2], [3.7, 3.2], [2.8, 4.8], [1.7, 5.4], [1.8, 5.6], [0.9, 6.2], [0.3, 6.4], [0.55, 6.9], [0.001, 7.2]], 0x8fc7b6, 44), colorize(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[3, 1.9, 0], [4.6, 2.5, 0], [5.0, 4.4, 0], [6.1, 5.4, 0]].map(p => new THREE.Vector3(...p as [number, number, number]))), 22, 0.6, 12), 0x8fc7b6, 1), colorize(new THREE.TorusGeometry(1.7, 0.36, 10, 26, Math.PI).rotateZ(Math.PI / 2).translate(-3.1, 3.1, 0), 0x8fc7b6, 1)));
  else P.push(...T(GLAZE, pot([[0.001, 0], [1.7, 0], [1.7, 0.5], [1.2, 1.2], [1.5, 2.2], [1.0, 3.6], [1.0, 4.4], [1.5, 5.4], [1.3, 6.4], [0.9, 6.7], [1.4, 7.6], [1.0, 8.6], [0.3, 8.9], [0.4, 9.3], [0.001, 9.5]], 0x7a3f22, 30)));
  return merge(P);
}
