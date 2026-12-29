// The harbour (render/harbour.ts): what stands where the land meets the water of a crossing. A granite
// quay with the fleet along it, a sea wall beside the line, timber jetties and the harbour light.
// Long pieces lie along x with their seaward face towards +z, and are turned to run out from the line.

import * as THREE from 'three/webgpu';
import { SURF, T, T1, box, cyl, sphere, lathe, merge, colorize, type Part } from './model-kit';

/** Height of the quay's top over the fields. The water stands 0.14 up, so the quay is raised to look down on it. */
export const QUAY_TOP = 1.5;
export const WALL_TOP = 1.04;

const GRANITE = 0xbdb5a5, FACE = 0x9a9282, TIDE = 0x6a6455, WEED = 0x28301f, SETTS = 0x77716a, IRON = 0x2b2d2f, TIMBER = 0x7b6f5e, PILE = 0x4a4034;

/**
 * A hull lofted through cross-sections along x: [x, half beam, deck height, how sharp the bilge is]. The
 * keel is under water, so it is only drawn from just below the waterline. Ends are closed by the last section.
 */
function hull(sec: [number, number, number][], color: number, stripe: number): Part[] {
  const P: number[] = [], S: number[] = [];
  const ring = ([x, b, h]: [number, number, number]): [number, number, number][] => [[x, 0.0, b * 0.72], [x, 0.34, b * 0.86], [x, 0.46, b * 0.9], [x, h, b]];
  const quad = (out: number[], a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i + 1 < sec.length; i++) {
    const A = ring(sec[i]), B = ring(sec[i + 1]);
    for (const s of [1, -1]) for (let k = 0; k < 3; k++) {
      const p = [A[k][0], A[k][1], s * A[k][2]], q = [B[k][0], B[k][1], s * B[k][2]], r = [B[k + 1][0], B[k + 1][1], s * B[k + 1][2]], t = [A[k + 1][0], A[k + 1][1], s * A[k + 1][2]];
      if (s > 0) quad(k === 1 ? S : P, p, q, r, t); else quad(k === 1 ? S : P, q, p, t, r);
    }
  }
  const deck: number[] = [];
  for (let i = 0; i + 1 < sec.length; i++) {
    const [x0, b0, h0] = sec[i], [x1, b1, h1] = sec[i + 1];
    quad(deck, [x0, h0 - 0.28, b0 * 0.94], [x1, h1 - 0.28, b1 * 0.94], [x1, h1 - 0.28, -b1 * 0.94], [x0, h0 - 0.28, -b0 * 0.94]);
  }
  for (const e of [sec[0], sec[sec.length - 1]]) { const [x, b, h] = e, f = e === sec[0] ? 1 : -1; quad(P, [x, 0, -f * b * 0.72], [x, 0, f * b * 0.72], [x, h, f * b], [x, h, -f * b]); }
  const geo = (v: number[], c: number, m: number) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
    return T1(m, colorize(g, c, 0.8));
  };
  return [geo(P, color, SURF.paint), geo(S, stripe, SURF.paint), geo(deck, 0x8d7c62, SURF.wood)];
}

const trawler = (paint: number): THREE.BufferGeometry => merge([
  ...hull([[-6.9, 1.7, 1.75], [-5, 2.0, 1.55], [-1.5, 2.2, 1.5], [1.5, 2.2, 1.55], [4, 1.85, 1.9], [6, 0.95, 2.35], [7.1, 0.08, 2.7]], paint, 0xd8d2c2),
  ...T(SURF.paint, box(3, 2.3, 2.5, 1.9, 2.5, 0, 0xe6e0d2), box(3.3, 0.14, 2.8, 1.9, 3.7, 0, 0xc4bfb2), box(1.6, 1.0, 1.9, 0.2, 1.8, 0, 0xe6e0d2)),
  ...T(SURF.glow, box(2.2, 0.5, 2.56, 2.2, 3.05, 0, 0xffbf74), box(0.05, 0.5, 1.9, 3.42, 3.05, 0, 0xffbf74)),
  ...T(SURF.metal, cyl(0.07, 0.1, 5.4, 1.2, 6.3, 0, 0xcfcac0, 6), box(0.12, 4.0, 0.12, -5.6, 3.3, 1.2, 0x8c8577), box(0.12, 4.0, 0.12, -5.6, 3.3, -1.2, 0x8c8577), box(0.16, 0.16, 2.8, -5.6, 5.3, 0, 0x8c8577),
    box(5.4, 0.07, 0.07, -1.4, 5.6, 0, 0xb0aa9c, [0, 0, -0.28]), cyl(0.5, 0.5, 1.5, -3, 1.7, 0, 0x54585a, 10).rotateX(Math.PI / 2).translate(0, 1.7, -1.7), cyl(0.2, 0.24, 1.1, 0.4, 2.8, 0.6, 0x35383a, 8)),
  ...T(SURF.paint, ...[-3.6, -2.2, 3.9].map(x => sphere(0.3, x, 1.35, 2.15, 0xd8642c, 1, 1, 0.7))),
  T1(SURF.glow, box(0.2, 0.2, 0.2, 1.2, 9.05, 0, 0xfff0d0)),
]);

const RAIL = 0x24352e;
const barge = (paint: number, stripe: number, load: [number, number], high = 0.55): THREE.BufferGeometry => merge([
    ...hull([[-12, 1.7, 1.15], [-10.5, 2.2, 1.1], [0, 2.3, 1.05], [9, 2.2, 1.15], [11.2, 1.3, 1.45], [12.2, 0.1, 1.7]], paint, stripe),
    ...Array.from({ length: 6 }, (_, i) => T1(SURF.paint, box(2.5, high, 3.2, -5.2 + i * 2.62, 1.02 + high / 2, 0, load[i % 2]))),
    ...T(SURF.paint, box(3.1, 2.1, 3, -9.2, 1.95, 0, 0xe2dccb), box(3.5, 0.13, 3.4, -9.2, 3.05, 0, 0x7a3f2c)), T1(SURF.glow, box(2.5, 0.55, 3.06, -9.2, 2.35, 0, 0xffcf90)),
    ...T(SURF.metal, cyl(0.05, 0.05, 2.2, -6.9, 2.6, 0, IRON, 6), cyl(0.05, 0.05, 2.2, -11.4, 2.4, 0, IRON, 6), cyl(0.13, 0.13, 0.9, -8.3, 3.5, 0.8, IRON, 8)),
    ...T(SURF.paint, box(0.5, 0.6, 0.03, -7.4, 3.4, 0.2, 0xf0ece0), box(0.42, 0.5, 0.03, -7.95, 3.45, 0.2, 0x4a7ab0), box(0.36, 0.7, 0.03, -10.9, 3.2, 0.2, 0xd8a03a)),
  ]);
/** Where a bridge comes down on the far bank: a squat stone tower with an arch of its own. */
const tower = (x: number, c: number): Part[] => [...T(SURF.stone, box(4.6, 11.5, 6.6, x, 5.6, 0, c)), ...T(SURF.concrete, box(5.1, 0.5, 7.1, x, 11.4, 0, GRANITE)), T1(SURF.tile, cyl(0.1, 4.4, 3.2, x, 13.2, 0, 0x4a5058, 4)), ...T(SURF.glow, box(4.7, 1.1, 0.7, x, 9.6, 0, 0xffd9a0))];
/** The piers a deck stands on either side of the line, and its tower. */
const ends = (c: number, w = 5.6): Part[] => [...T(SURF.stone, box(1.4, 7.6, w, -7.4, 3.7, 0, c), box(1.3, 7.6, w, 9.3, 3.7, 0, c), box(1.6, 7.6, w, 57.6, 3.7, 0, c)), ...tower(61.4, c)];

export const HARBOUR_MODELS: Record<string, () => THREE.BufferGeometry> = {
  // One bay of the wall between the line and the water: 6 m of ashlar under a rounded coping.
  'sea-wall-bay': () => merge([
    T1(SURF.stone, box(6, 0.92, 0.5, 0, 0.46, 0, 0x8f8879)), T1(SURF.concrete, box(6, 0.2, 0.62, 0, 0.1, 0, 0x5d594e)),
    ...[-2.25, -0.75, 0.75, 2.25].map((x, i) => T1(SURF.concrete, box(1.46, 0.14 + (i % 2) * 0.012, 0.64, x, 0.97, (i % 3) * 0.008, [0xb8b0a0, 0xaea696, 0xbfb7a8, 0xb2aa9b][i]))),
    ...[-3, 0].map(x => T1(SURF.stone, box(0.42, 0.86, 0.72, x, 0.43, 0, 0x9a9384))),
    T1(SURF.paint, box(0.22, 0.2, 0.02, 1.5, 0.3, 0.262, 0x14130f)),
  ]),
  // A small lamp on the coping: the hi-hats, over water.
  'wall-lamp': () => merge([
    ...T(SURF.metal, cyl(0.05, 0.08, 0.36, 0, WALL_TOP + 0.18, 0, IRON, 8), box(0.24, 0.03, 0.24, 0, WALL_TOP + 0.62, 0, IRON)),
    T1(SURF.glow, box(0.17, 0.24, 0.17, 0, WALL_TOP + 0.48, 0, 0xffc27a)),
  ]),
  // One 12 m bay of quay: the face dropping into the water, weed and tide bands, coping, setts, the ramp inland.
  'quay-bay': () => {
    const ramp = new THREE.PlaneGeometry(12, 12.1, 1, 1).rotateX(-Math.PI / 2 + Math.atan(QUAY_TOP / 12)).translate(0, QUAY_TOP / 2 - 0.005, -20);
    return merge([
      T1(SURF.stone, box(12, 1.6, 0.5, 0, 0.35, -0.24, FACE)), T1(SURF.concrete, box(12, 0.36, 0.52, 0, 0.32, -0.2, WEED)), T1(SURF.concrete, box(12, 0.3, 0.51, 0, 0.65, -0.21, TIDE)),
      ...Array.from({ length: 8 }, (_, i) => T1(SURF.concrete, box(1.46, 0.35, 0.62, -5.25 + i * 1.5, 1.33 + Math.sin(i * 5) * 0.012, -0.24 + Math.cos(i * 7) * 0.015, i % 3 ? GRANITE : 0xaea697))),
      T1(SURF.setts, box(12, 1.49, 13.6, 0, QUAY_TOP / 2 - 0.01, -7.3, SETTS)), T1(SURF.grass, colorize(ramp, 0x66723c, 1)),
      // A granite edge along the back, and what lies about on a quay: a coil of rope, a drain, a pair of rails. (All of it low: only the notes stand up.)
      T1(SURF.concrete, box(12, 0.14, 0.32, 0, QUAY_TOP + 0.03, -13.95, GRANITE)),
      ...[0.3, 0.42, 0.54].map((r, i) => T1(SURF.straw, colorize(new THREE.TorusGeometry(r, 0.055, 5, 16).rotateX(Math.PI / 2).translate(-3.9, QUAY_TOP + 0.05 + (2 - i) * 0.05, -2.2), 0xa8916a, 1))),
      T1(SURF.metal, box(0.7, 0.03, 0.45, 1.2, QUAY_TOP + 0.005, -4.6, IRON)), T1(SURF.metal, box(12, 0.03, 0.1, 0, QUAY_TOP + 0.005, -6.4, IRON)), T1(SURF.metal, box(12, 0.03, 0.1, 0, QUAY_TOP + 0.005, -7.9, IRON)),
      ...T(SURF.wood, ...[-4.6, -1.6, 1.4, 4.4].map(x => box(0.26, 1.5, 0.2, x, 0.6, 0.1, 0x3b2f24))),
      ...T(SURF.metal, box(0.05, 1.5, 0.05, 2.7, 0.7, 0.09, PILE), box(0.05, 1.5, 0.05, 3.1, 0.7, 0.09, PILE), ...[0.2, 0.5, 0.8, 1.1, 1.4].map(y => box(0.4, 0.04, 0.05, 2.9, y, 0.09, PILE)),
        cyl(0.17, 0.24, 0.5, -3, QUAY_TOP + 0.25, -0.75, IRON, 10), cyl(0.3, 0.24, 0.14, -3, QUAY_TOP + 0.55, -0.75, IRON, 10), cyl(0.17, 0.24, 0.5, 4, QUAY_TOP + 0.25, -0.75, IRON, 10), cyl(0.3, 0.24, 0.14, 4, QUAY_TOP + 0.55, -0.75, IRON, 10)),
    ]);
  },
  // The corner where the quay meets the sea wall: a round pier end with a lamp.
  'quay-drum': () => merge([
    T1(SURF.stone, cyl(1.7, 1.8, 1.9, 0, 0.7, 0, FACE, 20)), T1(SURF.concrete, cyl(1.82, 1.82, 0.3, 0, 1.75, 0, GRANITE, 20)),
    ...T(SURF.metal, cyl(0.07, 0.13, 3.0, 0, 3.4, 0, IRON, 8), box(0.5, 0.05, 0.5, 0, 5.32, 0, IRON)), T1(SURF.glow, box(0.32, 0.42, 0.32, 0, 5.08, 0, 0xffc27a)),
  ]),
  'quay-lamp': () => merge([
    ...T(SURF.metal, cyl(0.06, 0.12, 4.0, 0, QUAY_TOP + 2, 0, IRON, 8), box(0.44, 0.05, 0.44, 0, QUAY_TOP + 4.5, 0, IRON)), T1(SURF.glow, box(0.3, 0.42, 0.3, 0, QUAY_TOP + 4.25, 0, 0xffc27a)),
  ]),
  // Lobster pots and a heap of net, on the apron.
  'pots': () => merge([
    ...T(SURF.wood, ...[[0, 0, 0], [0.95, 0, 0.1], [-0.95, 0, -0.05], [0.45, 0.5, 0.05], [-0.5, 0.5, 0], [0, 1.0, 0]].map(([x, y, z], i) => box(0.86, 0.46, 0.6, x, QUAY_TOP + 0.23 + y, z, [0x6b5a3e, 0x3f5a50, 0x7a6644][i % 3]))),
    T1(SURF.straw, sphere(0.9, 2.3, QUAY_TOP + 0.1, 0.2, 0x3a6f74, 1.2, 0.6, 1)), ...T(SURF.paint, sphere(0.2, 2.0, QUAY_TOP + 0.62, 0.5, 0xd8642c), sphere(0.2, 2.6, QUAY_TOP + 0.55, 0.3, 0xd8642c)),
  ]),
  // --- along the river (render/river.ts). Bridges run out along x from the line at 0: the river lies from 9.8 to 57.4 ---
  // The parapet beside the line: low stone, iron railings.
  'river-wall': () => merge([
    T1(SURF.stone, box(6, 0.5, 0.42, 0, 0.25, 0, 0x9a9282)), T1(SURF.concrete, box(6, 0.12, 0.56, 0, 0.55, 0, GRANITE)), T1(SURF.stone, box(0.5, 1.16, 0.6, -3, 0.58, 0, 0xa79f8f)), T1(SURF.concrete, box(0.62, 0.12, 0.72, -3, 1.2, 0, GRANITE)),
    ...T(SURF.metal, box(6, 0.05, 0.06, 0, 1.08, 0, RAIL), box(6, 0.04, 0.05, 0, 0.72, 0, RAIL), ...Array.from({ length: 17 }, (_, i) => box(0.03, 0.42, 0.03, -2.6 + i * 0.33, 0.9, 0, RAIL))),
  ]),
  // The kick: a cast-iron lamp with two globes, on the parapet.
  'river-lamp': () => merge([
    ...T(SURF.metal, cyl(0.2, 0.26, 0.5, 0, 0.75, 0, RAIL, 10), cyl(0.05, 0.09, 3, 0, 2.4, 0, RAIL, 8), box(0.95, 0.05, 0.05, 0, 3.6, 0, RAIL), cyl(0.09, 0.03, 0.3, 0, 4.0, 0, RAIL, 8), ...[-0.45, 0.45].map(x => cyl(0.09, 0.06, 0.16, x, 3.68, 0, RAIL, 8))),
    ...T(SURF.glow, sphere(0.19, -0.45, 3.92, 0, 0xffe6c0, 1, 1, 1, 12), sphere(0.19, 0.45, 3.92, 0, 0xffe6c0, 1, 1, 1, 12)),
  ]),
  // The far embankment, 12 m of it, facing the line: weed, tide mark, coping, a drain, and railings.
  'embankment': () => merge([
    T1(SURF.stone, box(12, 1.4, 0.8, 0, 0.5, -0.4, FACE)), T1(SURF.concrete, box(12, 0.3, 0.84, 0, 0.25, -0.39, WEED)), T1(SURF.concrete, box(12, 0.2, 1.0, 0, 1.24, -0.4, GRANITE)), T1(SURF.stone, box(12, 1.18, 7, 0, 0.55, -4.2, 0x8f887a)),
    T1(SURF.paint, cyl(0.42, 0.42, 0.06, 3, 0.62, 0, 0x14130f, 14).rotateX(Math.PI / 2).translate(0, 0.62, 0.62)),
    ...T(SURF.metal, box(12, 0.06, 0.06, 0, 2.15, -0.5, RAIL), box(12, 0.05, 0.05, 0, 1.75, -0.5, RAIL), ...Array.from({ length: 6 }, (_, i) => box(0.09, 0.95, 0.09, -5 + i * 2, 1.75, -0.5, RAIL))),
  ]),
  'bridge-stone': () => {
    const s = new THREE.Shape([[-13, -0.2], [62, -0.2], [62, 8.5], [-13, 8.5]].map(([x, y]) => new THREE.Vector2(x, y)));
    const line = new THREE.Path(); line.moveTo(-6.4, -0.1); line.lineTo(8.7, -0.1); line.lineTo(8.7, 7.0); line.quadraticCurveTo(1.15, 8.0, -6.4, 7.0); line.closePath(); s.holes.push(line);
    for (let i = 0; i < 4; i++) { const c = 9.8 + 11.9 * (i + 0.5), h = new THREE.Path(); h.moveTo(c - 5.35, -0.1); h.lineTo(c - 5.35, 0.7); h.absarc(c, 0.7, 5.35, Math.PI, 0, true); h.lineTo(c + 5.35, -0.1); h.closePath(); s.holes.push(h); }
    const body = new THREE.ExtrudeGeometry(s, { depth: 5, bevelEnabled: false, curveSegments: 16 }).translate(0, 0, -2.5);
    // Voussoirs round each arch, cutwaters on the piers, a string course and a parapet with refuges.
    const ring = (c: number) => Array.from({ length: 15 }, (_, i) => { const a = (i + 0.5) / 15 * Math.PI; return [2.52, -2.52].map(z => T1(SURF.concrete, box(1.06, 0.62, 0.14, c + Math.cos(a) * 5.62, 0.7 + Math.sin(a) * 5.62, z, i % 2 ? 0xc6baa2 : 0xb5a98f, [0, 0, a + Math.PI / 2]))); }).flat();
    return merge([
      T1(SURF.stone, colorize(body, 0xb3a78f, 0.7)), ...Array.from({ length: 4 }, (_, i) => ring(9.8 + 11.9 * (i + 0.5))).flat(),
      ...Array.from({ length: 5 }, (_, i) => T1(SURF.stone, cyl(1.0, 1.15, 3.4, 9.8 + 11.9 * i, 1.4, 0, 0xa2967f, 4).scale(1, 1, 3.4).translate(0, 0, 0))),
      ...T(SURF.concrete, box(75, 0.24, 5.5, 24.5, 8.5, 0, 0xc4b89f)), ...T(SURF.stone, box(75, 0.85, 0.4, 24.5, 9.0, 2.4, 0xb3a78f), box(75, 0.85, 0.4, 24.5, 9.0, -2.4, 0xb3a78f)),
      ...T(SURF.concrete, box(75, 0.14, 0.56, 24.5, 9.48, 2.4, 0xc4b89f), box(75, 0.14, 0.56, 24.5, 9.48, -2.4, 0xc4b89f)), ...tower(62, 0xb3a78f),
    ]);
  },
  'bridge-bow': () => {
    const at = (x: number) => 8.6 + 10 * (1 - ((x - 33.6) / 23.6) ** 2), parts: Part[] = [], white = 0xdcdcd4;
    for (const z of [2.6, -2.6]) {
      for (let i = 0; i < 20; i++) { const x0 = 10 + i * 2.36, x1 = x0 + 2.36, y0 = at(x0), y1 = at(x1); parts.push(...T(SURF.paint, box(Math.hypot(2.36, y1 - y0) + 0.12, 0.75, 0.5, (x0 + x1) / 2, (y0 + y1) / 2, z, white, [0, 0, Math.atan2(y1 - y0, 2.36)]))); }
      for (let i = 1; i < 13; i++) { const x = 10 + i * 3.63, h = at(x) - 8.4; parts.push(T1(SURF.metal, cyl(0.06, 0.06, h, x, 8.4 + h / 2, z, 0xcfcfc8, 6))); }
      parts.push(...T(SURF.metal, box(75, 0.07, 0.07, 24.5, 9.6, z * 1.12, white), ...Array.from({ length: 37 }, (_, i) => box(0.05, 1.05, 0.05, -12 + i * 2, 9.1, z * 1.12, white))));
    }
    for (let i = 5; i < 16; i += 2) parts.push(T1(SURF.paint, box(0.35, 0.35, 5.2, 10 + i * 2.36, at(10 + i * 2.36), 0, white)));
    return merge([...parts, T1(SURF.paint, box(75, 1.1, 5.4, 24.5, 8.0, 0, 0xc9cac2)), ...ends(0xa9a292)]);
  },
  'bridge-truss': () => {
    const rust = 0x7c4236, parts: Part[] = [];
    for (const z of [2.6, -2.6]) {
      parts.push(...T(SURF.paint, box(47.8, 0.45, 0.4, 33.6, 7.75, z, rust), box(47.8, 0.45, 0.4, 33.6, 11.2, z, rust)));
      for (let i = 0; i <= 8; i++) parts.push(T1(SURF.paint, box(0.32, 3.4, 0.32, 9.8 + i * 5.95, 9.4, z, rust)));
      for (let i = 0; i < 8; i++) for (const s of [1, -1]) parts.push(T1(SURF.paint, box(6.7, 0.24, 0.16, 12.77 + i * 5.95, 9.45, z + s * 0.09, 0x8a4a3c, [0, 0, s * 0.5])));
    }
    for (let i = 0; i <= 8; i++) parts.push(T1(SURF.paint, box(0.25, 0.25, 5.2, 9.8 + i * 5.95, 11.25, 0, rust)));
    return merge([...parts, T1(SURF.metal, box(75, 0.5, 5.2, 24.5, 7.75, 0, 0x4a3a34)), ...T(SURF.stone, cyl(1.05, 1.25, 7.8, 33.6, 3.7, 1.9, 0x9a9282, 16), cyl(1.05, 1.25, 7.8, 33.6, 3.7, -1.9, 0x9a9282, 16)), T1(SURF.concrete, box(2.6, 0.5, 6.4, 33.6, 7.3, 0, GRANITE)), ...ends(0x9a9282)]);
  },
  // A slender footbridge slung from two towers.
  'bridge-foot': () => {
    const green = 0x3f6a54, parts: Part[] = [], y = (x: number) => { const t = x < 21 ? (x + 4) / 25 : x > 46 ? (62 - x) / 16 : Math.abs(x - 33.5) / 12.5; return 9 + 7.4 * t * t; };
    for (const z of [1.15, -1.15]) {
      for (let i = 0; i < 33; i++) { const x0 = -4 + i * 2, x1 = x0 + 2, a = y(x0), b = y(x1); parts.push(T1(SURF.metal, box(Math.hypot(2, b - a) + 0.05, 0.13, 0.13, x0 + 1, (a + b) / 2, z, green, [0, 0, Math.atan2(b - a, 2)]))); parts.push(T1(SURF.metal, box(0.045, a - 7.9, 0.045, x0, (a + 7.9) / 2, z, green))); }
      parts.push(T1(SURF.metal, box(75, 0.07, 0.07, 24.5, 9.0, z, green)));
      for (const x of [21, 46]) parts.push(T1(SURF.paint, box(0.7, 17.4, 0.5, x, 8.4, z * 1.35, green)));
    }
    for (const x of [21, 46]) parts.push(...T(SURF.paint, box(0.6, 0.6, 3.4, x, 16.4, 0, green), box(0.5, 0.4, 3.4, x, 13.4, 0, green)), ...T(SURF.stone, cyl(1.9, 2.1, 1.9, x, 0.5, 0, 0x9a9282, 18)), ...T(SURF.glow, sphere(0.22, x, 17.4, 1.55, 0xffe6c0), sphere(0.22, x, 17.4, -1.55, 0xffe6c0)));
    return merge([...parts, T1(SURF.wood, box(75, 0.26, 2.3, 24.5, 7.95, 0, 0x7b6f5e)), ...ends(0x9a9282, 3)]);
  },
  // The bass: a working barge, hatches down its back, washing out by the wheelhouse.
  'barge': () => barge(0x23282b, 0xa8382c, [0x4c6a4a, 0x7a3f2c]), 'barge-blue': () => barge(0x1d3b57, 0xe0d8c4, [0xc9b98f, 0xbfae84]),
  'barge-green': () => barge(0x24402f, 0xc89a3a, [0x3a4347, 0x3a4347]), 'barge-boxes': () => barge(0x4a2320, 0xd8d2c2, [0x2f6b8a, 0xb0562c], 1.5),
  'swans': () => merge([[0, 0, 1], [1.9, 0.9, 0.9], [3.6, -0.3, 0.62]].flatMap(([x, z, s]) => T(SURF.plaster, sphere(0.42 * s, x, 0.3, z, 0xf4f1e8, 1.55, 0.72, 0.85, 12), cyl(0.05 * s, 0.09 * s, 0.75 * s, x + 0.6 * s, 0.3 + 0.55 * s, z, 0xf4f1e8, 8), sphere(0.12 * s, x + 0.66 * s, 0.3 + 0.95 * s, z, 0xf4f1e8, 1.4, 1, 0.9), box(0.2 * s, 0.05 * s, 0.07 * s, x + 0.87 * s, 0.3 + 0.92 * s, z, 0xd87a2a)))),
  // A timber jetty, 32 m long, that arrives whole on a downbeat.
  'jetty': () => merge([
    ...Array.from({ length: 32 }, (_, i) => T1(SURF.wood, box(0.94, 0.09, 2, -15.5 + i, 0.82 + Math.sin(i * 9) * 0.008, 0, i % 3 ? TIMBER : 0x6d6252))),
    ...T(SURF.wood, box(32, 0.2, 0.16, 0, 0.68, 0.8, PILE), box(32, 0.2, 0.16, 0, 0.68, -0.8, PILE)),
    ...Array.from({ length: 9 }, (_, i) => [1.05, -1.05].flatMap(z => [T1(SURF.wood, cyl(0.14, 0.16, 1.7, -15.6 + i * 3.9, 0.7, z, PILE, 8)), T1(SURF.paint, cyl(0.16, 0.16, 0.12, -15.6 + i * 3.9, 1.58, z, 0xe8e4d8, 8))])).flat(),
    T1(SURF.metal, cyl(0.05, 0.07, 2.4, 15.4, 2.0, 0, IRON, 6)), T1(SURF.glow, box(0.24, 0.3, 0.24, 15.4, 3.3, 0, 0xffc27a)),
  ]),
  // Three piles leaning together, white-banded, for ships to tie to: the snare.
  'mooring-dolphin': () => merge([
    ...[0, 2.1, 4.2].map(a => T1(SURF.wood, box(0.34, 3.6, 0.34, Math.cos(a) * 0.5, 1.7, Math.sin(a) * 0.5, PILE, [-Math.sin(a) * 0.22, 0, Math.cos(a) * 0.22]))),
    T1(SURF.paint, cyl(0.42, 0.46, 0.4, 0, 3.05, 0, 0xe8e4d8, 10)), T1(SURF.metal, cyl(0.46, 0.46, 0.1, 0, 3.32, 0, IRON, 10)),
  ]),
  'trawler-blue': () => trawler(0x1f4a66), 'trawler-red': () => trawler(0x7a2a24), 'trawler-green': () => trawler(0x2d5a45),
  'workboat': () => merge([
    ...hull([[-3.2, 0.95, 0.85], [-1.5, 1.1, 0.8], [0.6, 1.1, 0.85], [2.2, 0.75, 1.02], [3.3, 0.06, 1.25]], 0xe2dccb, 0x2f5f86),
    ...T(SURF.paint, box(1.2, 1.1, 1.4, 0.9, 1.3, 0, 0xe6e0d2), box(1.4, 0.08, 1.6, 0.9, 1.88, 0, 0x2f5f86)), T1(SURF.glow, box(0.9, 0.3, 1.44, 1.0, 1.5, 0, 0xffbf74)), T1(SURF.metal, box(0.3, 0.7, 0.4, -3.3, 1.0, 0, IRON)),
  ]),
  'yacht': () => merge([
    ...hull([[-4.1, 0.95, 1.05], [-2, 1.3, 1.0], [0.5, 1.35, 1.05], [2.6, 0.85, 1.2], [4.4, 0.05, 1.4]], 0xece8dc, 0x2a4668),
    ...T(SURF.paint, box(3.2, 0.5, 1.5, 0.2, 1.2, 0, 0xe2ddcf), box(3.6, 0.3, 0.3, -1.0, 2.3, 0, 0x2f5a8a)), T1(SURF.glow, box(1.8, 0.18, 1.54, 0.2, 1.25, 0, 0xffbf74)),
    ...T(SURF.metal, cyl(0.06, 0.08, 10.5, 0.9, 6.3, 0, 0xc9c9c4, 6), box(0.05, 0.05, 1.5, 0.9, 7.0, 0, 0xb9b9b4), box(0.03, 10.4, 0.03, 2.6, 6.3, 0, 0x6a6d70, [0, 0, 0.33]), box(0.03, 10.6, 0.03, -1.5, 6.3, 0, 0x6a6d70, [0, 0, -0.46])),
    T1(SURF.glow, box(0.16, 0.16, 0.16, 0.9, 11.6, 0, 0xfff0d0)),
  ]),
  // The harbour light, ashore on the drop.
  'harbour-light': () => merge([
    T1(SURF.stone, cyl(2.3, 2.5, 1.0, 0, QUAY_TOP + 0.4, 0, GRANITE, 20)), T1(SURF.plaster, cyl(1.05, 1.5, 8, 0, QUAY_TOP + 4.9, 0, 0xf0ece0, 20)), T1(SURF.paint, cyl(1.2, 1.31, 1.9, 0, QUAY_TOP + 5.6, 0, 0xb3342a, 20)),
    ...T(SURF.metal, cyl(1.55, 1.2, 0.3, 0, QUAY_TOP + 9.0, 0, 0x3d4144, 20), cyl(0.95, 0.95, 0.12, 0, QUAY_TOP + 10.6, 0, 0x3d4144, 16)),
    ...Array.from({ length: 12 }, (_, i) => T1(SURF.metal, box(0.05, 0.7, 0.05, Math.cos(i / 12 * 6.283) * 1.48, QUAY_TOP + 9.5, Math.sin(i / 12 * 6.283) * 1.48, 0x3d4144))),
    T1(SURF.glow, cyl(0.72, 0.72, 1.4, 0, QUAY_TOP + 9.85, 0, 0xffe2a8, 14)), T1(SURF.paint, lathe([[0.98, 0], [0.8, 0.5], [0.4, 0.85], [0.01, 1.0]], 0xb3342a, 16).translate(0, QUAY_TOP + 10.65, 0)),
  ]),
};
