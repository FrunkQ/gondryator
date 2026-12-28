// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The ghost train's car: a showman's piece for two. Lacquered panels with gilt scrollwork, brass rails, a
// buttoned leather bench and lap-bar pad, bulbs that chase round the sides with the beat, and on the
// nose a skull lantern that swings with the track and lights the way.

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, vec2, vec3, float, mix, smoothstep, sin, fract, floor, abs, uv, positionLocal, texture, length, exp, step } from 'three/tsl';
import type { Pack } from '../packs/types';
import { soft, relief } from './noise';
import { U } from './shaders';

/** The painted side: midnight lacquer, a gilt frame, scrolls, and an eye in the middle. */
function panelArt(base: string, trim: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = base; g.fillRect(0, 0, 1024, 256);
  const glow = g.createRadialGradient(512, 128, 20, 512, 128, 520);
  glow.addColorStop(0, trim); glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = 0.55; g.fillStyle = glow; g.fillRect(0, 0, 1024, 256); g.globalAlpha = 1;
  const gold = '#e2ae48', pale = '#ffe6a4', dark = '#5a3408';
  const line = (w: number, path: () => void) => { for (const [col, k, o] of [[dark, 1.7, 2], [gold, 1, 0], [pale, 0.3, -1]] as const) { g.save(); g.translate(0, o); g.strokeStyle = col; g.lineWidth = w * k; g.lineCap = 'round'; g.beginPath(); path(); g.stroke(); g.restore(); } };
  line(7, () => g.roundRect(18, 18, 988, 220, 34));
  line(2.5, () => g.roundRect(36, 36, 952, 184, 22));
  for (const sx of [-1, 1]) {
    const X = (x: number) => 512 + sx * x;
    line(8, () => { g.moveTo(X(120), 128); g.bezierCurveTo(X(190), 30, X(270), 60, X(262), 116); g.bezierCurveTo(X(256), 158, X(206), 150, X(212), 120); });
    line(8, () => { g.moveTo(X(150), 140); g.bezierCurveTo(X(240), 236, X(360), 200, X(362), 134); g.bezierCurveTo(X(362), 88, X(308), 90, X(312), 126); g.bezierCurveTo(X(316), 146, X(338), 144, X(338), 130); });
    line(6, () => { g.moveTo(X(362), 150); g.bezierCurveTo(X(380), 214, X(446), 200, X(444), 156); g.bezierCurveTo(X(442), 128, X(410), 132, X(414), 154); });
    line(5, () => { g.moveTo(X(330), 84); g.bezierCurveTo(X(370), 40, X(430), 52, X(436), 88); g.bezierCurveTo(X(440), 112, X(410), 112, X(412), 94); });
    for (const [x, y, r] of [[285, 70, 9], [392, 118, 8], [458, 60, 6], [458, 196, 6], [186, 190, 8]]) { g.fillStyle = dark; g.beginPath(); g.arc(X(x), y + 2, r + 3, 0, 7); g.fill(); g.fillStyle = gold; g.beginPath(); g.arc(X(x), y, r, 0, 7); g.fill(); g.fillStyle = pale; g.beginPath(); g.arc(X(x) - 2, y - 2, r * 0.4, 0, 7); g.fill(); }
  }
  // The eye that watches the scenery.
  g.fillStyle = '#efe4c4'; g.beginPath(); g.moveTo(400, 128); g.quadraticCurveTo(512, 30, 624, 128); g.quadraticCurveTo(512, 226, 400, 128); g.fill();
  line(7, () => { g.moveTo(400, 128); g.quadraticCurveTo(512, 30, 624, 128); g.quadraticCurveTo(512, 226, 400, 128); });
  const iris = g.createRadialGradient(512, 128, 8, 512, 128, 44); iris.addColorStop(0, '#ffd23c'); iris.addColorStop(0.6, '#d8480c'); iris.addColorStop(1, '#3a0a04');
  g.fillStyle = iris; g.beginPath(); g.arc(512, 128, 44, 0, 7); g.fill();
  g.fillStyle = '#080406'; g.beginPath(); g.ellipse(512, 128, 9, 36, 0, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(498, 110, 7, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Bulbs round the car: which one, for the chase. */
const bulbId = (g: THREE.BufferGeometry, k: number) => { g.setAttribute('bulb', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(k), 1)); return g; };

export class Cart {
  readonly group = new THREE.Group();
  private lantern = new THREE.Group();
  private light: THREE.PointLight;
  private swing = 0; private speed = 0;

  constructor(pack: Pack) {
    const W = pack.window;
    const lacquer = new THREE.MeshStandardNodeMaterial({ roughness: 0.22, metalness: 0.1, map: panelArt(W.wall, W.frame), envMapIntensity: 1.1 });
    const brass = new THREE.MeshStandardNodeMaterial({ metalness: 1 });
    const scuff = soft(uv().mul(vec2(3, 1.3))), wear = soft(uv().mul(vec2(0.7, 0.4)).add(0.3));
    brass.colorNode = mix(vec3(0.83, 0.56, 0.23), vec3(0.36, 0.2, 0.09), smoothstep(0.45, 0.85, wear.r).mul(0.75));
    brass.roughnessNode = scuff.g.mul(0.22).add(wear.r.mul(0.22)).add(0.1);
    // Buttoned leather: puffed diamonds, a button in every hollow, worn pale on the crests.
    const leather = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    const q = attribute('quilt', 'vec2').mul(11), dia = vec2(q.x.add(q.y), q.x.sub(q.y)), f = abs(fract(dia).sub(0.5)), puff = float(0.5).sub(f.x.max(f.y)).mul(2);
    const button = smoothstep(0.13, 0.09, length(fract(dia).sub(0.5).abs().sub(0.5)));
    const grainy = soft(q.mul(0.35)).a;
    leather.colorNode = mix(vec3(0.2, 0.018, 0.02), vec3(0.34, 0.05, 0.04), puff.sqrt().mul(0.7).add(grainy.mul(0.3))).mul(smoothstep(0, 0.3, puff).mul(0.8).add(0.2)).mul(button.oneMinus()).add(vec3(0.5, 0.32, 0.1).mul(button));
    leather.roughnessNode = grainy.mul(0.25).add(0.34);
    leather.normalNode = relief(puff.sqrt().mul(1.2).add(grainy.mul(0.05)).add(button.mul(0.3)).mul(0.011));
    const wood = new THREE.MeshStandardNodeMaterial({ roughness: 0.55 });
    const g = soft(vec2(positionLocal.x.mul(0.35), positionLocal.z.mul(3.1).add(positionLocal.y)));
    wood.colorNode = mix(vec3(0.05, 0.026, 0.016), vec3(0.15, 0.075, 0.035), g.r.mul(0.6).add(g.a.mul(0.4))).mul(smoothstep(0.0, 0.05, abs(fract(positionLocal.z.mul(6)).sub(0.5))).mul(0.6).add(0.4));
    const iron = new THREE.MeshStandardNodeMaterial({ color: 0x1b1718, roughness: 0.5, metalness: 0.7 });
    const bone = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 });
    const cr = soft(uv().mul(vec2(2, 1)));
    bone.colorNode = mix(vec3(0.5, 0.42, 0.28), vec3(0.8, 0.73, 0.56), cr.r).mul(smoothstep(0.93, 0.8, cr.b).mul(0.5).add(0.5));
    // The bulbs: every third one brighter, moving on with the half-beats.
    const bulb = new THREE.MeshStandardNodeMaterial({ roughness: 0.3 });
    const run = fract(attribute('bulb', 'float').sub(floor(U.showTime.mul(3))).div(3)), on = step(run, 0.3);
    bulb.colorNode = vec3(0.35, 0.2, 0.08);
    bulb.emissiveNode = mix(vec3(0.5, 0.16, 0.03), vec3(2.6, 1.35, 0.45), on.mul(0.6).add(U.kick.mul(0.4))).mul(0.8);

    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (geo: THREE.BufferGeometry, m: THREE.Material) => { if (!parts.has(m)) parts.set(m, []); parts.get(m)!.push(geo.index ? geo.toNonIndexed() : geo); };
    /** Padding, with its quilting laid out in metres: along and around. */
    const pad = (len: number, r: number, squash = 1) => {
      const geo = new THREE.CapsuleGeometry(r, len - 2 * r, 6, 18, 24).rotateZ(Math.PI / 2).scale(1, squash, 1), p = geo.getAttribute('position'), n = geo.getAttribute('normal'), a = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) { a[i * 2] = p.getX(i); a[i * 2 + 1] = Math.atan2(n.getY(i), n.getZ(i)) * r; }
      geo.setAttribute('quilt', new THREE.BufferAttribute(a, 2));
      return geo;
    };
    const L = 2.3, Z = 0.78, floorY = 0.28, top = 0.73;
    const tube = (pts: [number, number, number][], r: number, closed = false, seg = 60) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), closed, 'catmullrom', 0.25), seg, r, 12, closed);
    // Running gear, floor boards.
    add(new THREE.BoxGeometry(L, 0.16, 1.1).translate(0, 0.14, 0), iron);
    for (const sx of [-0.75, 0.75]) for (const sz of [-0.45, 0.45]) add(new THREE.CylinderGeometry(0.15, 0.15, 0.09, 20).rotateX(Math.PI / 2).translate(sx, 0.09, sz), iron);
    add(new THREE.BoxGeometry(L, 0.05, 2 * Z).translate(0, floorY, 0), wood);
    // Sides that dip in the middle and sweep up to the ends, thin as a sheet, painted inside and out.
    const swoop = (x: number) => top + 0.1 * Math.pow(Math.abs(x) / (L / 2), 2.4) - 0.02;
    const side = (sz: number) => {
      const geo = new THREE.BoxGeometry(L, 1, 0.05, 28, 1, 1), p = geo.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) > 0 ? swoop(p.getX(i)) : floorY);
      geo.computeVertexNormals();
      return geo.translate(0, 0, sz * Z);
    };
    for (const sz of [-1, 1]) add(side(sz), lacquer);
    // A bowed nose and tail.
    for (const sx of [-1, 1]) {
      const geo = new THREE.BoxGeometry(0.05, 1, 2 * Z, 1, 1, 20), p = geo.getAttribute('position');
      for (let i = 0; i < p.count; i++) { const b = 1 - (p.getZ(i) / Z) ** 2; p.setX(i, p.getX(i) + sx * (L / 2 + 0.16 * b)); p.setY(i, p.getY(i) > 0 ? swoop(L / 2) + 0.06 * b : floorY); }
      geo.computeVertexNormals();
      add(geo, lacquer);
    }
    // One brass rail right round the top edge, and a thinner one below the bulbs.
    const ring = (dy: number, out: number): [number, number, number][] => {
      const pts: [number, number, number][] = [], X = L / 2 + out, ZZ = Z + out;
      for (let k = -4; k <= 4; k++) pts.push([k / 4 * (X - 0.08), swoop(k / 4 * L / 2) + dy, -ZZ]);
      for (let k = -2; k <= 2; k++) { const z = k / 2.6; pts.push([X + 0.16 * (1 - z * z), swoop(L / 2) + 0.06 * (1 - z * z) + dy, z * ZZ]); }
      for (let k = 4; k >= -4; k--) pts.push([k / 4 * (X - 0.08), swoop(k / 4 * L / 2) + dy, ZZ]);
      for (let k = 2; k >= -2; k--) { const z = k / 2.6; pts.push([-X - 0.16 * (1 - z * z), swoop(L / 2) + 0.06 * (1 - z * z) + dy, z * ZZ]); }
      return pts;
    };
    add(tube(ring(0.02, 0), 0.03, true, 220), brass);
    add(tube(ring(-0.13, 0.03), 0.011, true, 220), brass);
    // Bulbs in brass cups, both inside (where you see them) and outside.
    let id = 0;
    const lamp = (x: number, y: number, z: number, nx: number, nz: number) => {
      add(bulbId(new THREE.SphereGeometry(0.019, 12, 8).translate(x + nx * 0.02, y, z + nz * 0.02), id++), bulb);
      add(new THREE.TorusGeometry(0.02, 0.007, 6, 14).rotateY(Math.atan2(nx, nz)).translate(x, y, z), brass);
    };
    for (const sz of [-1, 1]) for (let k = 0; k < 15; k++) { const x = -L / 2 + 0.12 + k * (L - 0.24) / 14; lamp(x, swoop(x) - 0.065, sz * (Z - 0.03), 0, -sz); lamp(x, swoop(x) - 0.065, sz * (Z + 0.03), 0, sz); }
    for (let k = 0; k < 9; k++) { const z = (k / 8 - 0.5) * 1.35, b = 0.16 * (1 - (z / Z) ** 2); lamp(L / 2 + b - 0.03, swoop(L / 2) - 0.03, z, -1, 0); }
    // The bench: seat and back in buttoned leather, with a brass rail over the back.
    add(pad(1.6, 0.17, 0.55).scale(1, 1, 1.5).translate(0, 0.62, 0.24), leather);
    add(pad(1.6, 0.17, 1).scale(1, 1.35, 0.5).translate(0, 0.86, 0.55), leather);
    // The lap bar: a padded bar on two bent brass arms.
    add(pad(1.1, 0.058).translate(0, 0.93, -0.43), leather);
    add(tube([[-0.98, 0.34, -0.3], [-0.98, 0.72, -0.38], [-0.9, 0.9, -0.43], [-0.5, 0.93, -0.43], [0.5, 0.93, -0.43], [0.9, 0.9, -0.43], [0.98, 0.72, -0.38], [0.98, 0.34, -0.3]], 0.021, false, 90), brass);
    for (const sx of [-0.56, 0.56]) add(new THREE.TorusGeometry(0.047, 0.016, 8, 20).rotateY(Math.PI / 2).translate(sx, 0.93, -0.43), brass);
    // A bracket on the nose for the lantern.
    const nose: [number, number, number] = [L / 2 + 0.06, 1.0, -0.42];
    add(tube([[nose[0] + 0.05, 0.84, nose[2]], [nose[0] + 0.09, 1.1, nose[2]], [nose[0] + 0.07, 1.3, nose[2]], [nose[0] - 0.02, 1.36, nose[2]], [nose[0] - 0.085, 1.335, nose[2]], [nose[0] - 0.09, 1.3, nose[2]]], 0.014, false, 40), brass);
    for (const [m, gs] of parts) { const mesh = new THREE.Mesh(mergeGeometries(gs.map(x => { for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv', ...(m === leather ? ['quilt'] : m === bulb ? ['bulb'] : [])].includes(k)) x.deleteAttribute(k); return x; }), false)!, m); mesh.receiveShadow = true; this.group.add(mesh); }

    // The skull lantern, hung by its crown: the light is inside, so it shines through eyes, nose and teeth.
    const lp = new Map<THREE.Material, THREE.BufferGeometry[]>(), hang = (x: THREE.BufferGeometry, m: THREE.Material) => { if (!lp.has(m)) lp.set(m, []); lp.get(m)!.push(x.toNonIndexed()); };
    const inner = new THREE.MeshStandardNodeMaterial({ color: 0x000000 });
    // (Deep in the sockets it is a flame; near the bone it dies away.)
    const flick = soft(vec2(U.showTime.mul(0.7), 0.3)).r.mul(0.6).add(U.kick.mul(0.5)), deep = attribute('deep', 'float');
    inner.emissiveNode = mix(vec3(0.16, 0.025, 0.002), mix(vec3(1.1, 0.3, 0.03), vec3(2.2, 0.95, 0.22), flick), deep.mul(deep));
    // Shaped from a ball: a high brow, pinched temples, cheekbones, sockets pressed in, and a jaw under it.
    const ball = new THREE.SphereGeometry(0.095, 72, 56), sp = ball.getAttribute('position'), v = new THREE.Vector3();
    const bump = (y: number, z: number, cy: number, cz: number, ry: number, rz: number) => Math.exp(-(((y - cy) / ry) ** 2) - (((z - cz) / rz) ** 2));
    for (let i = 0; i < sp.count; i++) {
      v.fromBufferAttribute(sp, i);
      const y = v.y, z = Math.abs(v.z), front = Math.min(1, Math.max(0, Math.abs(v.x) / 0.05)), face = Math.sign(v.x) * front;
      const jaw = Math.max(0, -0.035 - y) / 0.06;
      let out = 0.012 * bump(y, z, 0.026, 0.03, 0.012, 0.03) + 0.013 * bump(y, z, -0.028, 0.05, 0.013, 0.018) - 0.03 * bump(y, z, -0.001, 0.033, 0.019, 0.02) - 0.017 * bump(y, z, -0.034, 0, 0.014, 0.009) + 0.02 * jaw * (1 - (z / 0.06) ** 2) - 0.005 * bump(y, z, -0.063, 0, 0.003, 0.03);
      const pinch = 1 - 0.15 * Math.exp(-(((y - 0.005) / 0.028) ** 2)) - 0.3 * Math.min(1, jaw);
      sp.setXYZ(i, v.x + face * out, y - 0.032 * Math.min(1, jaw), v.z * 0.9 * pinch);
    }
    ball.computeVertexNormals();
    hang(ball.translate(0, -0.15, 0), bone);
    /** A lit hollow: brightest in its middle. */
    const hollow = (x: number, y: number, z: number, h: number, w: number, face: number, sides = 20) => {
      const g = new THREE.CircleGeometry(1, sides, Math.PI / 2), q = g.getAttribute('position'), dp = new Float32Array(q.count);
      for (let i = 0; i < q.count; i++) dp[i] = 1 - Math.hypot(q.getX(i), q.getY(i));
      g.setAttribute('deep', new THREE.BufferAttribute(dp, 1));
      hang(g.scale(w, h, 1).rotateY(face * Math.PI / 2).translate(face * x, y, z), inner);
    };
    for (const face of [-1, 1]) {
      for (const e of [-1, 1]) hollow(0.0735, -0.151, e * 0.032, 0.0165, 0.0175, face);
      hollow(0.079, -0.183, 0, 0.012, 0.008, face, 3);
      for (let k = -3; k <= 3; k++) hollow(0.0885 - k * k * 0.0016, -0.2235 + k * k * 0.0004, k * 0.0092, 0.0085, 0.0026, face, 8);
    }
    hang(new THREE.TorusGeometry(0.02, 0.005, 6, 14).translate(0, -0.035, 0), brass);
    hang(new THREE.CylinderGeometry(0.036, 0.05, 0.016, 16).translate(0, -0.062, 0), brass);
    for (const [m, gs] of lp) this.lantern.add(new THREE.Mesh(mergeGeometries(gs, false)!, m));
    this.lantern.position.set(nose[0] - 0.09, 1.325, nose[2]);
    this.lantern.scale.setScalar(1.05);
    this.light = new THREE.PointLight(0xffa050, 1.3, 16, 1.7);
    this.light.position.set(0, -0.2, 0);
    this.lantern.add(this.light);
    this.group.add(this.lantern);
  }

  /** `tilt`: how the track leans now (radians); `kick`: 0..1. */
  update(dt: number, tilt: number, kick: number) {
    // A damped pendulum, hung from a car that keeps tipping.
    const k = Math.min(0.05, dt);
    this.speed += (-(this.swing + tilt * 1.6) * 34 - this.speed * 1.5) * k + kick * 0.12 * k * 60 * 0.12;
    this.swing = THREE.MathUtils.clamp(this.swing + this.speed * k, -0.7, 0.7);
    this.lantern.rotation.set(this.swing * 0.35, 0, this.swing);
    this.light.intensity = 1.1 + kick * 0.9;
  }
}
void texture; void sin; void exp;
