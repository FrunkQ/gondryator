// The tunnel (render/tunnel.ts): the hill it goes through, its stone mouth, and the lamps on its wall.
// The hill and mouth have the line at z = 0 and the hill away from you at -z; the lamps hang on a wall behind them.

import * as THREE from 'three/webgpu';
import { SURF, T, T1, box, cyl, sphere, merge, colorize } from './model-kit';

/** How far along the line the hill's slopes reach out past the mouths, m. */
export const HILL_FOOT = 30;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x)), ease = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
/** The hill's height across the line: straight up behind the wall, a round back, down to the fields. */
const back = (d: number) => 8.6 + 9.5 * Math.sin(clamp01((d - 6) / 48) * Math.PI * 0.62) - ease((d - 42) / 50) * 17.7;
/** The slope at the way out is shorter, so that the country opens up at once. */
const OPEN = 0.4;
const reach = (d: number) => HILL_FOOT * ease((d - 9) / 22);
/** The ground's height on the hill, `x` along from the way in, `d` out, for a tunnel `len` long. */
export function hillAt(x: number, d: number, len: number): number {
  const out = x < 0 ? -x : x > len ? x - len : 0, r = reach(d) * (x > len ? OPEN : 1);
  return out === 0 ? back(d) : r < 0.5 ? 0 : back(d) * ease(1 - out / r) * 1;
}

const wave = (x: number, d: number) => Math.sin(x * 0.31 + d * 0.17) * Math.sin(d * 0.23 - x * 0.12 + 2) + 0.5 * Math.sin(x * 0.83 + 1.7 * d);
/** A piece of hill: 24 m of its middle (`end` 0), or the slope down to the fields at one end (-1 where the line goes in, 1 where it comes out). */
function hill(end: -1 | 0 | 1): THREE.BufferGeometry {
  const NX = end ? 14 : 8, ND = 40, pos: number[] = [], col: number[] = [], idx: number[] = [], c = new THREE.Color(), dry = new THREE.Color(0x9a9250), lush = new THREE.Color(0x5c7a34), dark = new THREE.Color(0x3f5a28);
  for (let j = 0; j <= ND; j++) for (let i = 0; i <= NX; i++) {
    // (Along the slope each row runs just as far as the hill reaches there, so its edge is a clean curve.)
    const d = 6.3 + 86 * (j / ND) ** 1.5, u = i / NX, x = end ? end * u * reach(d) * (end > 0 ? OPEN : 1) : u * 24, flat = end ? 1 - ease(u) : 1;
    const w = wave(end ? x : 0, d) * Math.min(1, (d - 6.3) / 8);
    pos.push(x, back(d) * flat + w * 0.35 * flat - (end && i === NX ? 0.25 : 0), -d);
    c.copy(lush).lerp(dry, clamp01(0.45 + 0.3 * w + 0.25 * Math.sin(d * 1.9))).lerp(dark, clamp01(-0.5 * wave(x * 2.3, d * 2.1 + 9)) * 0.7);
    col.push(c.r, c.g, c.b);
  }
  const W = NX + 1;
  for (let j = 0; j < ND; j++) for (let i = 0; i < NX; i++) { const k = j * W + i; if (end < 0) idx.push(k, k + W, k + 1, k + 1, k + W, k + W + 1); else idx.push(k, k + 1, k + W, k + 1, k + W + 1, k + W); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  g.computeVertexNormals();
  const flat = g.toNonIndexed();
  flat.setAttribute('mat', new THREE.BufferAttribute(new Float32Array(flat.getAttribute('position').count).fill(SURF.grass), 1));
  return merge([flat]);
}

const STONE = 0xa79d8a, IRON = 0x2b2d2f;

export const TUNNEL_MODELS: Record<string, () => THREE.BufferGeometry> = {
  'hill-end': () => hill(-1),
  'hill-end-far': () => hill(1),
  'hill-bay': () => hill(0),
  // A headwall a metre thick across the line, with the arch cut out, a ring of voussoirs, a coping and a wing wall.
  'tunnel-mouth': () => {
    const s = new THREE.Shape([[-0.9, 9.2], [13, 9.2], [13, -0.2], [6.2, -0.2], [6.2, 3.1]].map(([d, y]) => new THREE.Vector2(d, y)));
    s.absarc(2, 3.1, 4.2, 0, 2.38, false);
    s.closePath();
    const wall = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 18 }).translate(0, 0, -0.5).rotateY(Math.PI / 2);
    return merge([
      T1(SURF.stone, colorize(wall, STONE, 0.75)),
      ...Array.from({ length: 12 }, (_, i) => { const a = (i + 0.5) / 12 * 2.38; return T1(SURF.concrete, box(1.16, 0.86, 0.8, 0, 3.1 + Math.sin(a) * 4.5, -(2 + Math.cos(a) * 4.5), i % 2 ? 0xc4baa6 : 0xb3a893, [a, 0, 0])); }),
      T1(SURF.concrete, box(1.4, 0.4, 14.2, 0, 9.35, -6.05, 0xbcb19c)), ...T(SURF.stone, box(1.5, 9.9, 1.3, 0, 4.7, -7.4, 0x9b917e), box(1.5, 9.9, 1.3, 0, 4.7, -12.6, 0x9b917e)),
      ...T(SURF.concrete, box(1.8, 0.35, 1.6, 0, 9.8, -7.4, 0xbcb19c), box(1.8, 0.35, 1.6, 0, 9.8, -12.6, 0xbcb19c)),
    ]);
  },
  // The kick: a bulkhead lamp in a cage. The snare: a cool tube. The hats: a reflector on a post. The tune: a signal lens.
  'tunnel-lamp': () => merge([T1(SURF.metal, box(0.34, 0.08, 0.3, 0, 0.3, -0.05, IRON)), T1(SURF.glow, sphere(0.24, 0, 0.06, 0, 0xffc684, 1, 1.05, 0.9, 12)), ...T(SURF.metal, box(0.022, 0.46, 0.46, 0, 0.05, 0, IRON), box(0.5, 0.022, 0.46, 0, 0.05, 0, IRON))]),
  'tunnel-tube': () => merge([T1(SURF.metal, box(1.6, 0.05, 0.08, 0, 0.11, -0.05, 0x8f9494)), T1(SURF.glow, box(1.5, 0.17, 0.12, 0, 0, 0, 0xdff2ff))]),
  'tunnel-tag': () => merge([T1(SURF.metal, box(0.06, 0.5, 0.05, 0, -0.25, 0, IRON)), T1(SURF.glow, box(0.16, 0.16, 0.04, 0, 0.1, 0.03, 0x9fd8ff))]),
  'tunnel-signal': () => merge([T1(SURF.metal, box(0.36, 0.4, 0.1, 0, 0, -0.1, 0x1a1c1d)), T1(SURF.glow, cyl(0.15, 0.15, 0.06, 0, 0, 0, 0xffffff, 14).rotateX(Math.PI / 2))]),
};
