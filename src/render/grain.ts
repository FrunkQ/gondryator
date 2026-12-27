// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Blue noise: random dots with no clumps and no pattern, the kind film grain and dithering want. (The usual
// one-line "gradient noise" has a diagonal weave to it, which lay over every dark wall like cloth.)
// Made once, on a small tile: start from plain random numbers and keep pushing out whatever they
// have in common with their neighbours.

import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';

const N = 64;
let tile: THREE.DataTexture | null = null;

function make(): THREE.DataTexture {
  const channels: Float32Array[] = [];
  let s = 90210;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const K: [number, number, number][] = [];
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) K.push([x, y, Math.exp(-(x * x + y * y) / 3)]);
  const sum = K.reduce((a, k) => a + k[2], 0);
  for (let c = 0; c < 2; c++) {
    let a = new Float32Array(N * N).map(() => rnd());
    for (let it = 0; it < 7; it++) {
      const b = new Float32Array(N * N);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        let m = 0;
        for (const [dx, dy, w] of K) m += a[((x + dx + N) % N) + N * ((y + dy + N) % N)] * w;
        b[x + y * N] = a[x + y * N] - m / sum;
      }
      // Back to an even spread of values, 0..1.
      const order = Array.from(b.keys()).sort((i, j) => b[i] - b[j]);
      a = new Float32Array(N * N);
      order.forEach((i, rank) => { a[i] = (rank + 0.5) / (N * N); });
    }
    channels.push(a);
  }
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { data[i * 4] = channels[0][i] * 256; data[i * 4 + 1] = channels[1][i] * 256; data[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** Two blue-noise numbers, 0..1, for the pixel at `at`; move `at` by whole pixels for a fresh pair. */
export const blueNoise = (at: any) => texture(tile ??= make(), at.floor().add(0.5).div(N)).level(0).rg;
