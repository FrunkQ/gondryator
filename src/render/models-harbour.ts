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
      T1(SURF.stone, box(12, 1.49, 13.6, 0, QUAY_TOP / 2 - 0.01, -7.3, SETTS)), T1(SURF.stone, colorize(ramp, 0x7d7768, 1)),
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
