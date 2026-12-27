// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Wires from pole to pole. Poles stand on the kicks, so the wires draw the rhythm in the sky: they rise
// to a peak on every kick and dip between, long swags for slow bars, short ones for double kicks.

import * as THREE from 'three/webgpu';
import { Fn, attribute, vec3, vec4, float, mix, max, length, cameraPosition, uniform, positionLocal, varying } from 'three/tsl';

/** Where each kind of pole holds its wires: height and depth on the model, before its scale. */
const HOLDS: Record<string, [number, number][]> = {
  'telegraph-pole': [[7.13, -0.8], [7.13, -0.3], [7.13, 0.3], [7.13, 0.8], [6.53, -0.6], [6.53, -0.2], [6.53, 0.2], [6.53, 0.6]],
  'catenary-pole': [[6.62, 2.6], [6.62, 2.45], [5.75, 0.25], [5.2, 0.22], [6.0, -0.22], [5.45, -0.22]],
};
const MAX = 400, SEG = 14;

export class Wires {
  readonly mesh: THREE.Mesh;
  private a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private geo = new THREE.InstancedBufferGeometry();
  private pixel = uniform(0.001);

  constructor() {
    const pos: number[] = [];
    for (let i = 0; i < SEG; i++) for (const [t, s] of [[i, -1], [i + 1, -1], [i + 1, 1], [i, -1], [i + 1, 1], [i, 1]]) pos.push(t / SEG, s, 0);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.a.setUsage(THREE.DynamicDrawUsage); this.b.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('wa', this.a); this.geo.setAttribute('wb', this.b);
    this.geo.instanceCount = 0;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const A = attribute('wa', 'vec4'), B = attribute('wb', 'vec4');
    const thin = varying(float(1), 'vThin');
    m.positionNode = Fn(() => {
      const t = positionLocal.x, side = positionLocal.y;
      const p = mix(A.xyz, B.xyz, t).sub(vec3(0, A.w.mul(4).mul(t).mul(t.oneMinus()), 0)).toVar();
      // Never thinner than a pixel: fade it instead, so it doesn't break up into dots.
      const one = length(p.sub(cameraPosition)).mul(this.pixel), w = float(0.011);
      thin.assign(w.div(max(w, one)));
      return p.add(vec3(0, side.mul(max(w, one)), 0));
    })();
    m.colorNode = vec3(0.012, 0.012, 0.014);
    m.opacityNode = thin.mul(0.95);
    this.mesh = new THREE.Mesh(this.geo, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** `poles`: every wired pole standing now, in any order. */
  update(poles: { model: string; x: number; y: number; z: number; sy: number; sz: number }[], camera: THREE.PerspectiveCamera, pixels: number) {
    this.pixel.value = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, pixels);
    poles.sort((p, q) => p.x - q.x);
    let n = 0;
    for (let i = 0; i + 1 < poles.length; i++) {
      const p = poles[i], q = poles[i + 1], L = q.x - p.x;
      if (L > 62 || L < 0.5) continue;
      const hp = HOLDS[p.model], hq = HOLDS[q.model], sag = THREE.MathUtils.clamp(0.0021 * L * L, 0.1, 1.5);
      for (let k = 0; k < Math.max(hp.length, hq.length) && n < MAX; k++) {
        const f = hp[Math.min(k, hp.length - 1)], g = hq[Math.min(k, hq.length - 1)];
        this.a.setXYZW(n, p.x, p.y + f[0] * p.sy, p.z + f[1] * p.sz, sag * (1 + (k % 3) * 0.07));
        this.b.setXYZW(n, q.x, q.y + g[0] * q.sy, q.z + g[1] * q.sz, 0);
        n++;
      }
    }
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    for (const b of [this.a, this.b]) { b.clearUpdateRanges(); b.addUpdateRange(0, n * 4); b.needsUpdate = true; }
  }
}
export const isWired = (model: string) => model in HOLDS;
