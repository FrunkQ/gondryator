// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The far country: ranges of wooded hills with fields on their flanks, fixed to the world, one behind
// the other. The shape is worked out in the vertex shader from where the train is, so it never ends.

import * as THREE from 'three/webgpu';
import { Fn, uniform, vec2, vec3, float, mix, smoothstep, positionLocal, positionWorld, mx_noise_float, varying, normalLocal, normalize, max, bumpMap, step } from 'three/tsl';

/** Field and wood on a hillside, by where it is in the world. Used by the melody's ridges too (SURF.hill). */
export const hillside = Fn(([p]) => {
  const q = p.xz;
  const wood = smoothstep(-0.02, 0.1, mx_noise_float(q.mul(1 / 75)).add(mx_noise_float(q.mul(1 / 19)).mul(0.35)).add(p.y.mul(0.006)).sub(0.05));
  const field = mx_noise_float(q.mul(vec2(1 / 46, 1 / 30)).floor().mul(3.7)).mul(0.5).add(0.5);
  const grass = mix(vec3(0.07, 0.1, 0.03), vec3(0.2, 0.17, 0.07), smoothstep(0.35, 0.75, field));
  const crowns = mx_noise_float(p.mul(1 / 5.5)).mul(0.5).add(0.5);
  return mix(grass.mul(crowns.mul(0.2).add(0.9)), vec3(0.028, 0.045, 0.018).mul(crowns.mul(1.1).add(0.45)), wood);
});

const RANGES = [[330, 5, 26], [640, 16, 62], [1300, 40, 130]];
/** Height of range i's crest at world x. */
const crest = (i: number) => Fn(([x]) => {
  const [depth, low, high] = RANGES[i], long = 1 / (depth * 0.55);
  const a = mx_noise_float(vec2(x.mul(long), i * 9.1 + 3)).mul(0.5).add(0.5), b = mx_noise_float(vec2(x.mul(long * 3.3), i * 5.7)).mul(0.5).add(0.5);
  const trees = mx_noise_float(vec2(x.mul(1 / 7), i)).mul(1.6).add(mx_noise_float(vec2(x.mul(1 / 23), i + 4)).mul(2.4));
  return a.mul(0.72).add(b.mul(0.28)).pow(1.4).mul(high - low).add(low).add(trees.mul(1 + i * 0.5));
});
/** The ranges back to front, for water that mirrors them: how far off, and how high at x. */
export const hillHeights = [2, 1, 0].map(i => [RANGES[i][0], crest(i)]);

export class Horizon {
  readonly group = new THREE.Group();
  private ranges: { mesh: THREE.Mesh; step: number }[] = [];
  constructor() {
    RANGES.forEach(([depth], i) => {
      const cols = 220, rows = 9, width = depth * 4.4, step = width / cols;
      const g = new THREE.PlaneGeometry(width, 1, cols, rows).translate(0, 0.5, 0);
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
      const at = uniform(0), height = crest(i);
      m.positionNode = Fn(() => {
        const x = positionLocal.x.add(at), up = positionLocal.y;            // up: 0 foot, 1 crest
        const h = height(x), s = height(x.add(6)).sub(height(x.sub(6))).div(12);
        const rise = up.mul(up.mul(-0.6).add(1.6));                          // steep at the foot, round at the top
        normalLocal.assign(normalize(vec3(s.negate().mul(up), up.mul(0.75).add(0.35), 0.75)));
        return vec3(positionLocal.x, rise.mul(h), up.oneMinus().mul(depth * 0.28).sub(depth));
      })();
      m.colorNode = hillside(positionWorld);
      const mesh = new THREE.Mesh(g, m);
      mesh.userData.at = at;
      mesh.frustumCulled = false;
      this.ranges.push({ mesh, step });
      this.group.add(mesh);
    });
  }
  update(x: number) {
    // Moves a whole column at a time, so the vertices stay on the same spots and the crest never swims.
    for (const r of this.ranges) { const k = Math.round(x / r.step) * r.step; r.mesh.position.x = k; r.mesh.userData.at.value = k; }
  }
}
