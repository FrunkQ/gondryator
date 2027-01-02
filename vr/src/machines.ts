// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Three old machines, each playing a small show of its own until it stops. (On the website these happen to the whole picture:
// src/render/curtains.ts. In a headset the picture is all you have, so here they happen to a thing that stands in front of you.)
//
//   the set       a television as big as a van. It is switched off: the picture falls to a line, the line to a dot, and the dot takes its time
//   the film      a screen on two poles, a projector, and its beam. The film jams in the gate and melts; then the bare lamp, and the loose end going round
//   the cassette  as big as a garage door, and played to its end: the hubs drag, and stop
//
// Each stands on still water, with its reflection. Nothing moves but the machine.
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, uv, positionGeometry, positionLocal, normalLocal, positionWorld, cameraPosition,
  vec2, vec3, float, mix, max, min, abs, exp, pow, dot, sin, cos, atan, floor, fract, length, smoothstep, step, select,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { soft } from '../../src/render/noise';
import type { Scene3 } from '../../src/render/solid-forms';
import { FLOOR, addsLight } from './room';

export const MACHINES = ['the set', 'the film', 'the cassette'] as const;
export type Machine = (typeof MACHINES)[number];
const TAU = Math.PI * 2, ease = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

export class Machines {
  readonly group = new THREE.Group();
  private of: Record<Machine, THREE.Group>; private on = uniform(0); private t = uniform(0);
  /** The set's picture: how wide and how high it still is, and how bright; and the glow of its glass. */ private tube = uniform(new THREE.Vector4(1, 1, 1, 1));
  /** The film: how far it has slipped, how much of it has burnt, and how much light comes off the screen. */ private reel = uniform(new THREE.Vector4(0, 0, 1, 0));
  /** The cassette: how far its hubs have turned, how much tape is left on the first, and its lights. */ private tape = uniform(new THREE.Vector4(0, 0.2, 1, 0));
  private stuck = uniform(0);

  constructor(private S: Scene3) {
    this.of = { 'the set': this.set(), 'the film': this.film(), 'the cassette': this.cassette() };
    for (const m of MACHINES) this.group.add(this.of[m]); this.group.traverse(o => { o.frustumCulled = false; });
  }
  /** `u`: since it came; `left`: until it must be gone; `on`: its light. */
  update(which: string | null, u: number, dt: number, left: number, on: number, yaw: number | null, warming: boolean) {
    for (const m of MACHINES) { this.of[m].visible = warming || m === which; if (yaw !== null) this.of[m].rotation.y = -yaw; }
    if (!warming && !MACHINES.includes(which as Machine)) return; this.on.value = on; this.t.value = u;
    const off = warming ? -1 : 5 - left; // (since it was switched off)
    this.tube.value.set(off < 0.2 ? 1 : 0.012 + 0.988 * Math.exp(-(off - 0.2) / 0.09), off < 0 ? 1 : 0.008 + 0.992 * Math.exp(-off / 0.05), off < 0 ? 1 : 1.5 * Math.exp(-Math.max(0, off - 0.3) / 1.3), off < 0 ? 1 : 0.1 * Math.exp(-off / 0.8));
    const jam = warming ? -1 : 6.6 - left; this.stuck.value = jam < 0 ? u : u - jam;
    this.reel.value.set(jam < 0 ? 0 : 0.16 * ease(jam / 0.12) + 0.05 * Math.sin(jam * 31) * Math.exp(-jam * 5), warming ? 0.4 : jam < 0.5 ? 0 : ease((jam - 0.5) / 2.2) * 1.3, 1, jam > 2.9 ? (jam - 2.9) * 1.7 : -1);
    const drag = warming ? 1 : ease((left - 3) / 3.5); this.tape.value.x += dt * (1.5 * drag); this.tape.value.y = Math.max(0, Math.min(0.3, (left - 3) * 0.006)); this.tape.value.z = 0.15 + 0.85 * drag;
  }

  /** A small show: petals, one to a band of the music, over slow rings. `p`: -1 to 1 up and down. */
  private show(p: any, t: any) {
    const S = this.S, r = length(p).toVar(), a = atan(p.x, p.y).div(TAU).add(0.5).mul(24), k = floor(a), f = abs(fract(a).sub(0.5)), b = S.band(abs(k.sub(11.5)).add(2)).x, long = b.mul(0.62).add(0.36);
    const ring = pow(sin(r.mul(13).sub(sin(p.x.mul(2.3).add(t.mul(0.4))).mul(1.7)).add(sin(p.y.mul(2.9).sub(t.mul(0.3))).mul(1.7))).mul(0.5).add(0.5), 3);
    return S.paint(S.hue.add(r.mul(0.5))).mul(ring.mul(0.28).add(0.07)).add(S.paint(S.hue.add(k.sub(11.5).abs().mul(0.05))).mul(smoothstep(0.42, 0.3, f)).mul(smoothstep(long, long.sub(0.06), r)).mul(smoothstep(0.13, 0.17, r)).mul(b.mul(0.7).add(0.5))).add(S.paint(S.hue.add(0.5)).mul(smoothstep(0.12, 0.09, r)).mul(S.band(20).x.mul(0.9).add(0.15)));
  }
  /** One thing and its reflection. */
  private stand(g: THREE.Group, body: THREE.Group, z: number) { for (const up of [1, -1]) { const b = up > 0 ? body : body.clone(); b.position.set(0, FLOOR, z); b.scale.y = up; g.add(b); } }
  /** Its light on the water in front of it. */
  private spill(g: THREE.Group, z: number, wide: number, light: any) {
    const m = addsLight(new THREE.MeshBasicNodeMaterial()), q = positionGeometry.xz.div(wide), rip = soft(positionGeometry.xz.mul(vec2(0.11, 0.3)).add(vec2(this.t.mul(0.008), 0))).b;
    m.colorNode = light.mul(exp(dot(q, q).mul(-5.5)).mul(0.5)).mul(rip.mul(0.9).add(0.35)).mul(smoothstep(1, 0.75, length(q))).mul(this.on);
    const d = new THREE.Mesh(new THREE.CircleGeometry(wide, 48).rotateX(-Math.PI / 2), m); d.position.set(0, FLOOR + 0.02, z); d.renderOrder = -5; g.add(d);
  }
  /** Painted or wooden: one soft light from above and in front, and the glow of what it is showing. */
  private skin(col: any, glow: any) {
    const m = new THREE.MeshBasicNodeMaterial(), n = normalLocal;
    m.colorNode = col.mul(n.y.mul(0.3).add(n.z.mul(0.2)).add(n.x.mul(0.1)).add(0.42)).mul(this.on.mul(0.55)).add(col.mul(glow).mul(n.z.mul(0.5).add(0.5)).mul(this.on)); return m;
  }

  private set() {
    const G = new THREE.Group(), body = new THREE.Group(), S = this.S, B = this.tube, at = (m: THREE.Mesh, x: number, y: number, z: number) => { m.position.set(x, y, z); body.add(m); return m; };
    const own = S.paint(S.hue).mul(B.w.mul(0.3).add(B.z.mul(0.04))), p = positionLocal, grain = soft(vec2(p.x.mul(0.05), p.y.mul(0.9).add(p.z.mul(0.7)))).r, wood = mix(vec3(0.2, 0.075, 0.025), vec3(0.46, 0.2, 0.07), pow(grain, 1.3));
    at(new THREE.Mesh(new RoundedBoxGeometry(6.6, 4.5, 2.6, 5, 0.32), this.skin(wood, own)), 0, 3.15, -1.3);
    at(new THREE.Mesh(new RoundedBoxGeometry(6.1, 4.0, 0.16, 3, 0.07), this.skin(vec3(0.07, 0.065, 0.06), own.mul(2))), 0, 3.15, 0.02);
    // The glass bulges, and has the picture behind it, in lines.
    const W = 4.3, H = 3.3, glass = new THREE.MeshBasicNodeMaterial();
    glass.colorNode = Fn(() => {
      const q = uv().mul(2).sub(1).toVar(), round = pow(pow(abs(q.x), 7).add(pow(abs(q.y), 7)), 1 / 7), c = q.mul(float(1).add(dot(q, q).mul(0.04))).toVar(), w = c.div(B.xy).toVar(), inside = smoothstep(1.02, 0.97, max(abs(w.x), abs(w.y)));
      const line = sin(c.y.mul(150)).mul(0.14).add(0.86), dot_ = exp(dot(c.mul(vec2(W, H)), c.mul(vec2(W, H))).mul(-26)).mul(step(B.x, 0.5)).mul(B.z), seen = this.show(w.mul(vec2(W / H, 1)), this.t).mul(B.z).mul(line).mul(1.35);
      const white = vec3(0.8, 0.92, 1), squeezed = smoothstep(0.5, 0.06, B.y);
      const sheen = exp(pow(length(q.sub(vec2(-0.55, 0.6)).mul(vec2(1, 1.7))), 2).mul(-9)).mul(0.07);
      return mix(seen, white.mul(B.z).mul(0.95), squeezed).mul(inside).add(white.mul(dot_).mul(0.9)).add(vec3(0.03, 0.04, 0.045).mul(B.w.add(0.35))).add(sheen).mul(smoothstep(1, 0.985, round)).mul(this.on);
    })();
    const g = new THREE.PlaneGeometry(W, H, 24, 18), P = g.attributes.position; for (let i = 0; i < P.count; i++) P.setZ(i, 0.24 * (1 - (P.getX(i) / W * 2) ** 2) * (1 - (P.getY(i) / H * 2) ** 2)); at(new THREE.Mesh(g, glass), -0.72, 3.15, 0.12);
    // Two knobs, a row of slots for the sound, four legs and its rabbit's ears.
    const brass = this.skin(vec3(0.62, 0.5, 0.3), own.mul(1.5)), dark = this.skin(vec3(0.02, 0.02, 0.02), own.mul(0.5));
    for (const y of [4.45, 3.65]) { at(new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.31, 0.24, 28).rotateX(Math.PI / 2), brass), 2.32, y, 0.2); at(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.42, 0.1), dark), 2.32, y, 0.34).rotation.z = y > 4 ? 0.7 : -0.4; }
    for (let i = 0; i < 8; i++) at(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.07, 0.05), dark), 2.32, 1.6 + i * 0.18, 0.1);
    for (const [x, z] of [[-2.6, -0.5], [2.6, -0.5], [-2.6, -2.1], [2.6, -2.1]]) { const l = at(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.06, 1.1, 12), this.skin(wood, own)), x, 0.5, z); l.rotation.z = x > 0 ? 0.16 : -0.16; }
    at(new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 12).scale(1, 0.6, 1), dark), 0, 5.42, -1.2);
    for (const a of [0.55, -0.62]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.022, 2.5, 8).translate(0, 1.25, 0), brass), e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8).translate(0, 2.5, 0), brass); for (const m of [r, e]) at(m, 0, 5.5, -1.2).rotation.z = a; }
    this.stand(G, body, -7.8); this.spill(G, -4.6, 6, S.paint(S.hue.add(0.1)).mul(B.w.mul(0.5)).add(vec3(0.5, 0.6, 0.7).mul(B.z).mul(step(B.x, 0.9)).mul(0.12))); return G;
  }

  private film() {
    const G = new THREE.Group(), body = new THREE.Group(), S = this.S, R = this.reel, W = 7.6, H = 5.5, sheet = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const lamp = vec3(1, 0.93, 0.78), warm = mix(S.paint(S.hue), lamp, 0.45);
    sheet.colorNode = Fn(() => {
      const q = uv().mul(2).sub(1).toVar(), t = this.stuck, jit = vec2(sin(t.mul(17)).mul(0.002), sin(t.mul(23)).mul(0.003)), p = q.add(jit).add(vec2(0, R.x)).toVar(), frame = fract(p.y.mul(0.5).add(0.5)).mul(2).sub(1), bar = smoothstep(1, 0.95, abs(frame));
      const sc = floor(t.mul(8)), x = fract(sin(sc.mul(12.9)).mul(43.7)).mul(2).sub(1), scratch = smoothstep(0.006, 0.001, abs(q.x.sub(x).add(sin(q.y.mul(3)).mul(0.006)))).mul(0.25), dust = smoothstep(0.86, 0.93, soft(q.mul(0.6).add(vec2(sc.mul(0.37), sc.mul(0.61)))).a).mul(0.35);
      const pic = this.show(vec2(p.x.mul(W / H), frame), t), print = mix(pic, vec3(1, 0.72, 0.42).mul(dot(pic, vec3(0.3, 0.55, 0.15))), 0.5).mul(1.25).mul(bar).add(0.035).mul(scratch.oneMinus()).add(dust.mul(0.3));
      // It burns from one place outwards: blisters, a brown edge, a thin bright rim, and behind it only the lamp.
      const far = length(q.sub(vec2(0.18, -0.1)).mul(vec2(1.2, 1))).add(soft(q.mul(0.34)).r.sub(0.5).mul(0.75)).add(soft(q.mul(1.3)).g.sub(0.5).mul(0.22)), d = far.add(0.25).sub(R.y.mul(1.75)).toVar(), lit = step(0.001, R.y);
      const scorched = mix(print, print.mul(vec3(0.5, 0.24, 0.1)), smoothstep(0.34, 0.05, d).mul(lit)), rim = vec3(1, 0.36, 0.06).mul(exp(pow(d.mul(24), 2).negate())).mul(1.3), hole = smoothstep(0.02, -0.03, d).mul(lit);
      // The loose end of the film, round and round, throws one soft shadow.
      const turn = fract(R.w), sweep = exp(pow(q.x.add(q.y.mul(0.5)).sub(turn.mul(4).sub(2)).mul(3), 2).negate()).mul(step(0, R.w)).mul(0.28), bare = lamp.mul(0.72).mul(float(1).sub(dot(q, q).mul(0.2))).mul(sweep.oneMinus());
      const corner = smoothstep(1, 0.97, max(abs(q.x), abs(q.y)));
      return mix(scorched, bare, hole).add(rim.mul(lit)).mul(corner.mul(0.96).add(0.04)).mul(this.on).mul(float(1).sub(length(q).mul(0.12)));
    })();
    const put = (m: THREE.Mesh, x: number, y: number, z: number) => { m.position.set(x, y, z); body.add(m); return m; }, steel = this.skin(vec3(0.3, 0.3, 0.33), warm.mul(0.15)), black = this.skin(vec3(0.06, 0.06, 0.07), warm.mul(0.4));
    put(new THREE.Mesh(new THREE.PlaneGeometry(W, H), sheet), 0, 3.9, 0);
    for (const x of [-1, 1]) put(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 7.1, 12), steel), x * (W / 2 + 0.22), 3.55, 0); for (const y of [1, 6.8]) put(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, W + 0.5, 10).rotateZ(Math.PI / 2), steel), 0, y, 0);
    // The projector stands to the left, between you and the screen, and looks up at it.
    const X = -3.4, Y = 1.75, Z = 6.6; put(new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.75, 1.1, 3, 0.06), black), X, Y, Z + 0.5); put(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.4, 20).rotateX(Math.PI / 2), steel), X, Y + 0.08, Z - 0.2);
    for (const a of [0, 2.1, 4.2]) { const l = put(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.55, 8), steel), X + Math.sin(a) * 0.3, 0.7, Z + 0.5 + Math.cos(a) * 0.3); l.rotation.set(-Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35); }
    for (const [y, z, r] of [[0.85, 0.05, 0.5], [0.8, 1.15, 0.5]]) {
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), q = positionGeometry.xy.div(r), l = length(q), a = atan(q.x, q.y).add(this.stuck.mul(2.2)), holes = smoothstep(0.1, 0.16, abs(l.sub(0.6)).add(smoothstep(0.1, 0.5, cos(a.mul(3)).mul(-0.5).add(0.5)).mul(0.2)));
      m.colorNode = mix(vec3(0.015), vec3(0.4, 0.4, 0.43).mul(pow(abs(cos(atan(q.x, q.y).sub(0.6))), 6).mul(0.6).add(0.25)), holes).mul(this.on.mul(0.8)); m.opacityNode = step(l, 1);
      const d = put(new THREE.Mesh(new THREE.CircleGeometry(r, 40), m), X + 0.3, Y + y, Z + z); d.rotation.y = Math.PI / 2;
    }
    // Its beam: a long thin box of light, widest at the screen.
    const pts: number[] = [], c = [X, Y + 0.08, Z - 0.4], k = [[-W / 2, 1.15], [W / 2, 1.15], [W / 2, 6.65], [-W / 2, 6.65]], share: number[] = [];
    k.forEach((e, i) => { const f = k[(i + 1) % 4]; pts.push(...c, e[0], e[1], 0.05, f[0], f[1], 0.05); share.push(0, 1, 1); });
    const beam = new THREE.BufferGeometry(); beam.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const air = addsLight(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide })), along = positionGeometry.z.sub(c[2]).div(-c[2]).abs(); air.colorNode = lamp.mul(exp(along.mul(-2.6)).mul(0.16)).mul(soft(positionGeometry.xy.mul(0.3).add(this.t.mul(0.01))).r.add(0.4)).mul(mix(0.6, 1.1, smoothstep(0.1, 1, R.y))).mul(this.on);
    put(new THREE.Mesh(beam, air), 0, 0, 0);
    this.stand(G, body, -11.5); this.spill(G, -8, 7, mix(warm.mul(0.3), lamp.mul(0.5), smoothstep(0.4, 1.2, R.y))); return G;
  }

  private cassette() {
    const G = new THREE.Group(), body = new THREE.Group(), S = this.S, R = this.tape, W = 7.2, H = 4.55, face = new THREE.MeshBasicNodeMaterial(), own = S.paint(S.hue).mul(R.z).mul(0.16);
    face.colorNode = Fn(() => {
      const q = uv().sub(0.5).mul(vec2(W, H)).toVar(), box = (c: any, h: any, r: number) => { const d = abs(q.sub(c)).sub(h).add(r); return length(max(d, 0)).add(min(max(d.x, d.y), 0)).sub(r); }, edge = (d: any) => smoothstep(0.012, -0.012, d);
      const shell = vec3(0.075, 0.075, 0.09).mul(soft(q.mul(0.5)).a.mul(0.25).add(0.85)).toVar(), label = box(vec2(0, 0.42), vec2(3.2, 1.55), 0.14), c = shell.toVar();
      // The label: cream, three stripes, and a line to write on; the felt pen has been busy.
      const y = q.y.sub(0.42), ink = sin(q.x.mul(9).add(sin(q.x.mul(3.7)).mul(2.4))).mul(0.085).mul(sin(q.x.mul(1.9).add(1)).mul(0.5).add(0.65)).add(1.05), pen = smoothstep(0.035, 0.015, abs(y.sub(ink))).mul(smoothstep(2.5, 2.4, abs(q.x.add(0.2)))).mul(smoothstep(-0.75, -0.6, sin(q.x.mul(2.3))));
      const ruled = smoothstep(0.014, 0.004, abs(y.sub(0.86))).mul(smoothstep(2.95, 2.9, abs(q.x))), band = floor(y.add(1.55).div(0.24)), striped = step(y, -0.83), stripe = S.paint(S.hue.add(band.mul(0.14))).mul(0.85).add(0.05);
      c.assign(mix(c, mix(mix(vec3(0.78, 0.72, 0.58), vec3(0.3, 0.3, 0.45), ruled), stripe, striped), edge(label))); c.assign(mix(c, vec3(0.03, 0.05, 0.22), pen.mul(edge(label))));
      // The window, the two packs of tape behind it, and the hubs with six teeth.
      const win = box(vec2(0, 0.12), vec2(2.35, 0.62), 0.3); c.assign(mix(c, vec3(0.02, 0.02, 0.024), edge(win)));
      for (const side of [-1, 1]) {
        const p = q.sub(vec2(side * 1.45, 0.12)), l = length(p), pack = side < 0 ? R.y.mul(4).add(0.55) : float(1.75).sub(R.y.mul(4)), a = atan(p.x, p.y).add(R.x), wound = smoothstep(pack.add(0.01), pack.sub(0.01), l).mul(edge(win));
        c.assign(mix(c, vec3(0.16, 0.085, 0.05).mul(sin(l.mul(120)).mul(0.12).add(0.9)).mul(pow(abs(cos(atan(p.x, p.y).sub(0.5))), 8).mul(1.3).add(0.7)), wound));
        const tooth = smoothstep(0.35, 0.55, cos(a.mul(6))).mul(0.11), rim = smoothstep(0.43, 0.41, l), inside = smoothstep(float(0.3).sub(tooth), float(0.28).sub(tooth), l); c.assign(mix(c, mix(vec3(0.82, 0.8, 0.76), vec3(0.01), inside), rim));
      }
      c.addAssign(vec3(0.5, 0.6, 0.7).mul(exp(pow(q.x.add(q.y.mul(0.6)).sub(0.7).mul(2.2), 2).negate())).mul(0.1).mul(edge(win)));
      // The music, as it is heard: a row of lights along the foot of the window.
      const k = floor(q.x.add(2).div(0.2)), lx = abs(fract(q.x.add(2).div(0.2)).sub(0.5)), lit = S.band(k.clamp(0, 19)).x, row = box(vec2(0, -1.72), vec2(2, 0.11), 0.02); c.addAssign(S.paint(S.hue.add(k.mul(0.03))).mul(lit.mul(1.3).add(0.05)).mul(smoothstep(0.42, 0.34, lx)).mul(edge(row)).mul(R.z).div(this.on.max(0.05)));
      for (const [x, yy] of [[-3.38, 2.05], [3.38, 2.05], [-3.38, -2.05], [3.38, -2.05], [0, -1.95]]) { const l = length(q.sub(vec2(x, yy))); c.assign(mix(c, vec3(0.3, 0.3, 0.32).mul(smoothstep(0.02, 0.04, abs(q.y.sub(yy).add(q.x.sub(x))))), smoothstep(0.1, 0.085, l))); }
      const lamp = exp(length(q.sub(vec2(-1, 1.4))).mul(-0.16)).mul(0.62);
      return c.mul(lamp).mul(this.on);
    })();
    const put = (m: THREE.Mesh, x: number, y: number, z: number) => { m.position.set(x, y, z); body.add(m); return m; }, plastic = this.skin(vec3(0.11, 0.11, 0.13), own);
    put(new THREE.Mesh(new RoundedBoxGeometry(W + 0.12, H + 0.12, 0.9, 4, 0.1), plastic), 0, H / 2 + 0.1, -0.46); put(new THREE.Mesh(new THREE.PlaneGeometry(W, H), face), 0, H / 2 + 0.1, 0.01); put(new THREE.Mesh(new RoundedBoxGeometry(W * 0.62, 0.95, 1.14, 4, 0.08), this.skin(vec3(0.09, 0.09, 0.11), own)), 0, 0.55, -0.46).visible = false;
    for (const b of [body]) b.rotation.y = -0.22;
    this.stand(G, body, -8.5); G.children[1].rotation.y = -0.22; this.spill(G, -5.5, 6, S.paint(S.hue).mul(R.z).mul(0.28).add(0.03)); return G;
  }
}
