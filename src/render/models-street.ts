// What stands between the tall houses, so that a town is a town: low terraces and works butted end to
// end behind them, and in front of them a street with its garden walls, hedges and parked cars. They
// are laid as unbroken rows (`run` on an ambient layer) and mark no note: every one is lower than the
// buildings that do. Each piece is 12.5 m along the line, centred on x = 0, facing +z.

import * as THREE from 'three/webgpu';
import { SURF, T1, box, cyl, roof, merge, colorize, type Part } from './model-kit';
import { canopy, hedgeBox } from './foliage';

const W = 12.5;
const stack = (x: number, y: number, z: number): Part[] => [
  T1(SURF.brick, box(0.9, 1.7, 0.6, x, y, z, 0x8f5a45)), T1(SURF.tile, cyl(0.13, 0.16, 0.5, x - 0.22, y + 1.05, z, 0xa8593c, 6)), T1(SURF.tile, cyl(0.13, 0.16, 0.5, x + 0.22, y + 1.05, z, 0xa8593c, 6)),
];
/** One house in a row: its front from x0 to x1, its eaves at `h`, a ridge along the row. */
function house(x0: number, x1: number, h: number, wall: number, tiles: number, surf: number = SURF.facade): Part[] {
  const w = x1 - x0, x = (x0 + x1) / 2;
  return [
    T1(surf, box(w, h, 7, x, h / 2, 0, wall)), T1(SURF.tile, roof(w + 0.05, 7.9, 2.5, x, h, 0, tiles)),
    T1(SURF.metal, box(w, 0.12, 0.14, x, h - 0.02, 3.95, 0x5a5f62)), T1(SURF.metal, box(0.1, h, 0.1, x1 - 0.12, h / 2, 3.56, 0x5a5f62)),
    ...stack(x1 - 0.5, h + 2.2, -0.4),
  ];
}
/** A back extension with a sloping roof. */
const lean = (x: number, w: number, h: number, wall: number): Part[] => [T1(SURF.brick, box(w, h, 3, x, h / 2, 4.9, wall)), T1(SURF.tile, box(w + 0.3, 0.14, 3.7, x, h + 0.45, 5, 0x5d5450, [0.28, 0, 0]))];

const lathedCar = (x: number, z: number, paint: number, van = false): Part[] => {
  // A small car seen from the side: a body, a cabin tapering to its roof, dark glass, four wheels.
  const cab = new THREE.CylinderGeometry(van ? 1.5 : 1.02, 1.5, van ? 1.15 : 0.62, 4, 1).rotateY(Math.PI / 4);
  cab.scale(van ? 1.55 : 1.12, 1, 0.72); cab.translate(x + (van ? 0.25 : 0.12), van ? 1.4 : 1.13, z);
  const glass = new THREE.CylinderGeometry(van ? 0.5 : 1.06, van ? 0.55 : 1.44, 0.44, 4, 1).rotateY(Math.PI / 4);
  glass.scale(1.1, 1, van ? 1.9 : 0.77); glass.translate(x + (van ? -1.45 : 0.12), van ? 1.5 : 1.1, z);
  const which = SURF.car + (van ? 0.1 : x < -3 ? 0.2 : x < 0 ? 0.3 : 0); // (its own colour: shaders.ts)
  return [
    T1(which, box(4, 0.55, 1.65, x, 0.62, z, paint)), T1(which, colorize(cab, paint)), T1(SURF.glass, colorize(glass, 0x2b343b)),
    ...[-1.25, 1.25].map(q => colorize(new THREE.CylinderGeometry(0.33, 0.33, 1.72, 10).rotateX(Math.PI / 2).translate(x + q, 0.33, z), 0x1b1c1e)),
  ];
};
/** Road, kerb and pavement under a front. */
const road = (): Part[] => [T1(SURF.concrete, box(W, 0.06, 6, 0, 0.03, 4.4, 0x5a5b5d)), T1(SURF.concrete, box(W, 0.16, 1.8, 0, 0.08, 0.5, 0x9b978e))];
const wall = (x0: number, x1: number, h: number, c: number): Part[] => [T1(SURF.brick, box(x1 - x0, h, 0.24, (x0 + x1) / 2, h / 2, -0.55, c)), T1(SURF.concrete, box(x1 - x0 + 0.06, 0.1, 0.36, (x0 + x1) / 2, h + 0.05, -0.55, 0xaaa597))];
const pier = (x: number, c: number): Part[] => [T1(SURF.brick, box(0.42, 1.5, 0.42, x, 0.75, -0.55, c)), T1(SURF.concrete, box(0.54, 0.14, 0.54, x, 1.57, -0.55, 0xaaa597))];

export const STREET_MODELS: Record<string, () => THREE.BufferGeometry> = {
  // Three little houses under roofs that step.
  'row-homes': () => merge([
    ...house(-6.25, -2.1, 5.6, 0xc58d6c, 0x6b4a40), ...house(-2.1, 2.1, 6.1, 0xdfcfae, 0x5d5450), ...house(2.1, 6.25, 5.4, 0xb67a5e, 0x74483a),
    ...lean(-4.6, 2.4, 2.4, 0xa9694f), ...lean(3.4, 2.2, 2.2, 0xa9694f),
  ]),
  // Two, and one turned gable to the street.
  'row-gable': () => merge([
    ...house(-6.25, -1.2, 5.8, 0xd8c39c, 0x7a4b3a), ...house(3.4, 6.25, 5.8, 0xc99a78, 0x7a4b3a),
    T1(SURF.facade, box(4.6, 6.6, 8.6, 1.1, 3.3, 0.6, 0xe6ddc9)),
    T1(SURF.tile, roof(9.2, 5.4, 3, 0, 0, 0, 0x5e5650).rotateY(Math.PI / 2).translate(1.1, 6.6, 0.6)),
    ...lean(-4.2, 2.8, 2.5, 0xb0705a),
  ]),
  // A gap: a workshop, a yard wall, a tree over it.
  'row-yard': () => merge([
    T1(SURF.brick, box(6, 3.4, 6, -3.1, 1.7, 0, 0x9d6a54)), T1(SURF.metal, roof(6.3, 6.8, 1.5, -3.1, 3.4, 0, 0x7d8488)), T1(SURF.wood, box(2.4, 2.4, 0.1, -3.6, 1.2, 3.04, 0x3f5a52)),
    T1(SURF.brick, box(6.3, 2.1, 0.3, 3.1, 1.05, 2.6, 0xa8745c)), T1(SURF.concrete, box(6.3, 0.1, 0.42, 3.1, 2.15, 2.6, 0xaaa597)),
    cyl(0.18, 0.3, 3.4, 3.4, 1.7, -0.5, 0x5b4632, 7), ...canopy(3.4, 4.9, -0.5, 2.3, 0x5c7d3c, 211, 0.85, { leaf: 0.5, fill: 0.8 }),
  ]),
  // Low works: a north-light roof, a loading door.
  'row-works': () => merge([
    T1(SURF.works, box(W, 5, 8, 0, 2.5, 0, 0x9a6650)), T1(SURF.concrete, box(W, 0.25, 8.3, 0, 5.05, 0, 0xaea38f)),
    ...[-4.1, 0, 4.1].flatMap(x => [T1(SURF.tile, box(3.9, 0.15, 7.8, x + 0.15, 5.95, 0, 0x565c62, [0, 0, 0.42])), T1(SURF.glass, box(0.1, 1.5, 7.6, x - 1.6, 5.85, 0, 0x6d7a84))]),
    T1(SURF.metal, box(3, 3.2, 0.1, 2.6, 1.6, 4.05, 0x4f6470)),
  ]),
  // The street in front: garden walls with gate piers, a clipped hedge behind one of them.
  'street-walls': () => merge([
    ...road(), ...wall(-6.25, -3.1, 1, 0xa86f58), ...pier(-3, 0xa86f58), ...pier(-1.8, 0xa86f58), ...wall(-1.7, 6.25, 1.1, 0xb58468),
    ...hedgeBox(6.6, 1.5, 0.8, 2.6, 0.9, -1.3, 0x4f6b34, 0.36),
  ]),
  'street-cars': () => merge([
    ...road(), ...wall(-6.25, 1.2, 0.9, 0xb0785f), ...pier(1.4, 0xb0785f), ...pier(2.8, 0xb0785f), ...hedgeBox(3.3, 1.7, 0.9, 4.6, 0.85, -0.7, 0x587638, 0.36),
    ...lathedCar(-3.6, 2.5, 0x8c2f2a), ...lathedCar(2.3, 2.5, 0xd6d2c4),
  ]),
  // One car, left at the far end, and a long run of wall.
  'street-few': () => merge([
    ...road(), ...wall(-6.25, 3.4, 1.2, 0xb58468), ...pier(3.5, 0xb58468), ...pier(4.7, 0xb58468), ...wall(4.8, 6.25, 1.2, 0xb58468),
    ...lathedCar(-0.7, 2.7, 0x7a6a5a),
  ]),
  'street-van': () => merge([
    ...road(), ...hedgeBox(6, 1.3, 0.8, -3.2, 0.65, -0.7, 0x5f7d3e, 0.36), ...wall(0.2, 6.25, 1.3, 0xa86f58), ...pier(0, 0xa86f58),
    ...lathedCar(1.6, 2.5, 0x3f6f86, true), ...lathedCar(-4.2, 2.5, 0x4c5a4a),
  ]),
};
