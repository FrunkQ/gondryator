// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Soft noise in a small repeating picture, made once: one lookup costs a tenth of working it out, so skies,
// mists and fires can afford several layers of it. Red and green are two different clouds, blue is veins
// (bright thin lines), alpha is fine grain.

import * as THREE from 'three/webgpu';
import { texture, Fn, cross, dot, normalView, positionView, normalize, mx_worley_noise_float, vec3, fract, min, sqrt } from 'three/tsl';

const N = 256;
let tile: THREE.DataTexture | null = null;

function make(): THREE.DataTexture {
  const layer = (cells: number, octaves: number, seed: number, veins = false) => {
    const out = new Float32Array(N * N);
    let s = seed, sum = 0;
    for (let o = 0, amp = 1; o < octaves; o++, amp *= 0.52, cells *= 2) {
      const g = new Float32Array(cells * cells).map(() => (s = (s * 48271) % 2147483647) / 2147483647);
      sum += amp;
      for (let y = 0; y < N; y++) {
        const v = (y / N) * cells, j = Math.floor(v), b = v - j, eb = b * b * b * (b * (b * 6 - 15) + 10), r0 = (j % cells) * cells, r1 = ((j + 1) % cells) * cells;
        for (let x = 0; x < N; x++) {
          const u = (x / N) * cells, i = Math.floor(u), a = u - i, ea = a * a * a * (a * (a * 6 - 15) + 10), i1 = (i + 1) % cells;
          const p = g[r0 + i] + (g[r0 + i1] - g[r0 + i]) * ea, q = g[r1 + i] + (g[r1 + i1] - g[r1 + i]) * ea, n = p + (q - p) * eb;
          out[x + y * N] += amp * (veins ? 1 - Math.abs(n * 2 - 1) : n);
        }
      }
    }
    // Stretched so that it uses the whole range.
    let lo = 1e9, hi = -1e9;
    for (const v of out) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return out.map(v => (v - lo) / (hi - lo));
  };
  const L = [layer(4, 6, 101), layer(5, 6, 4242), layer(4, 5, 777, true), layer(32, 3, 9091)];
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 4; c++) data[i * 4 + c] = L[c][i] * 255;
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** The noise at `at` (it repeats every 1). */
export const soft = (at: any) => texture((tile ??= make()), at);
/** The same without mipmaps, for skies (where directions wrap round, the sharpest level avoids a seam) and vertex shaders. */
export const softSharp = (at: any) => texture((tile ??= make()), at).level(0);

/**
 * How far to the nearest of a scatter of points, one to a cell (stones, clumps of leaves, craters). three's own looks in
 * 27 cells with loops, which the WebGL shader compiler on Windows spends half a minute unrolling. There, only the eight
 * cells round the point are looked in, written out in full.
 */
export const nearCell = Fn(([p], builder) => {
  if (builder.renderer.backend.isWebGPUBackend) return mx_worley_noise_float(p);
  const at = p.sub(0.5).floor().toVar();
  let near = null;
  for (let i = 0; i < 8; i++) {
    const c = at.add(vec3(i & 1, (i >> 1) & 1, i >> 2)), k = fract(c.mul(vec3(0.1031, 0.103, 0.0973))), m = k.add(dot(k, k.yxz.add(33.33)));
    const away = c.add(fract(m.xxy.add(m.yxx).mul(m.zyx))).sub(p), d = dot(away, away);
    near = near ? min(near, d) : d;
  }
  return sqrt(near);
});

/**
 * A normal for a surface that stands `h` metres proud, wherever `h` comes from. (three's bumpMap works the
 * height out three times over, and only sees the parts of it read from a texture.)
 */
export const relief = Fn(([h]) => {
  const X = positionView.dFdx(), Y = positionView.dFdy(), N = normalView;
  const a = cross(Y, N), b = cross(N, X), det = dot(X, a);
  return normalize(N.mul(det.abs()).sub(a.mul(h.dFdx()).add(b.mul(h.dFdy())).mul(det.sign())));
});
