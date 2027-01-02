// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// At the foot of it: on the hit that ends a song's emptiest stretch, a mushroom cloud goes up over still water, and you are
// standing underneath. (The website has a small atom for this. This is what the atom was about.)
//
// It is one surface, turned like a pot on a wheel: up the stem, out under the cap, round its rim and over the top. What makes
// it a cloud is how it boils: billows stand out of it, and they travel, up the stem, and over the cap, down its outside and in
// underneath, as they do in the real thing. The fire is inside, and shows in the creases: the kick throws it up, each bar sends
// a ring of it up the stem, and the tune has the colour of the edges.
//
// The ground never moves, and nothing comes past you: the cap spreads overhead a long way up, and the ring on the water is
// spent before it gets to your feet. There is one flash, on the hit, and it is not a white one.
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, varying, positionGeometry, positionWorld, normalWorld, cameraPosition, vec2, vec3, vec4, float, mix, max, min, abs, exp, pow, dot, sin, cos, cross, length, normalize, smoothstep, select, step,
} from 'three/tsl';
import { gridAt, type Score } from '../../src/score/types';
import { soft, softSharp } from '../../src/render/noise';
import { glowing, type Scene3 } from '../../src/render/solid-forms';
import { FLOOR, addsLight } from './room';

/** How far off it stands (m), and how big it gets: the height of its cap, how wide that is, and how thick. */
const FAR = 118, HIGH = 92, WIDE = 58, THICK = 25, TAU = Math.PI * 2;
const ease = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

export class Blast {
  readonly group = new THREE.Group();
  private on = uniform(0); private flash = uniform(0); private heat = uniform(0); private kick = uniform(0); private climb = uniform(-1); private flow = uniform(0); private ring = uniform(new THREE.Vector2(1, 0));
  /** The cap's height, its width, how thick it is, and the stem's width. */ private form = uniform(new THREE.Vector4(HIGH, WIDE, THICK, 9));
  private began = -1; private ptr = 0;

  constructor(private S: Scene3) { this.cloud(); this.air(); this.rings(); this.group.traverse(o => { o.frustumCulled = false; }); }
  get meshes() { const all: THREE.Mesh[] = []; this.group.traverse(o => { if ((o as any).isMesh) all.push(o as THREE.Mesh); }); return all; }

  /** `from`: when it goes off (null: not now), `to`: when it has gone. */
  update(from: number | null, to: number, s: number, score: Score, yaw: number, warming: boolean) {
    const here = from !== null && s >= from && s < to; this.group.visible = warming || here; if (!this.group.visible) { this.began = -1; return; }
    const t = warming ? 12 : s - from!; if (!warming && this.began !== from) { this.began = from!; this.group.rotation.y = -yaw; this.ptr = 0; }
    const k = 1 - Math.exp(-t / 4.6), w = 1 - Math.exp(-t / 6);
    this.form.value.set(7 + (HIGH - 7) * k + Math.min(t, 60) * 0.12, 5 + (WIDE - 5) * w, 9 + (THICK - 9) * k, 5 + 5 * k);
    this.on.value = warming ? 1 : ease(t / 0.12) * ease((to - s) / 1.6);
    this.flash.value = warming ? 0.5 : Math.exp(-t / 0.9); this.heat.value = 0.5 + 1.6 * Math.exp(-t / 5); this.flow.value = 0.5 * (1 - Math.exp(-t / 5)) + 0.014 * t;
    // (The ring on the water: out to 85 m from the foot of it, slower and slower, and it is gone by then.)
    this.ring.value.set(6 + 79 * (1 - Math.exp(-t / 2.2)), Math.exp(-t / 2.1));
    const ev = score.events; if (this.ptr && ev[this.ptr - 1]?.t > s) this.ptr = 0; while (this.ptr < ev.length && ev[this.ptr].t <= s) { if (ev[this.ptr].kind === 'kick') this.last = ev[this.ptr].t; this.ptr++; }
    this.kick.value = warming ? 1 : s >= this.last ? Math.exp(-(s - this.last) / 0.28) : 0;
    const g = gridAt(score, s); this.climb.value = g ? (g.beat + g.beatFrac) / 4 : -1;
  }
  private last = -9;

  /** Where its outline is at `v` (0 the foot of the stem, 1 the top of the cap): how far out, how high. */
  private outline = Fn(([v]: any) => {
    const F = this.form, hc = F.x, R = F.y, r = F.z, st = F.w, u = v.div(0.42).clamp(0, 1).toVar(), jx = R.sub(r.mul(0.737)), jy = hc.sub(r.mul(0.574)), y = u.mul(jy).toVar();
    const stem = vec2(mix(st.mul(exp(y.div(st).mul(-1.1)).mul(1.9).add(1)), jx, pow(smoothstep(0.5, 1, u), 2)), y);
    const a = mix(float(-2.4), float(Math.PI / 2), v.sub(0.42).div(0.38).clamp(0, 1)).toVar(), rim = vec2(R.add(r.mul(cos(a))), hc.add(r.mul(0.85).mul(sin(a))));
    const q = v.sub(0.8).div(0.2).clamp(0, 1).mul(Math.PI / 2).toVar(), top = vec2(R.mul(cos(q)), hc.add(r.mul(sin(q).mul(0.5).add(0.85))));
    return select(v.lessThan(0.42), stem, select(v.lessThan(0.8), rim, top));
  });
  /** How far a billow stands out at this point of it, 0 (a crease) to 1. `look`: how to look the noise up. */
  private billow(at: any, look: (p: any) => any, fine: boolean) {
    const one = (p: any) => { const a = abs(look(p.mul(vec2(2, 1.1))).r.mul(2).sub(1)), b = abs(look(p.mul(vec2(5, 2.9)).add(0.37)).g.mul(2).sub(1)); const h = a.mul(0.62).add(b.mul(0.38)); return fine ? h.add(abs(look(p.mul(vec2(13, 7.7)).add(0.71)).r.mul(2).sub(1)).mul(0.16)) : h.add(0.05); };
    // (The stem's go up, the cap's come down the outside: the two pass into one another in the dark underneath.)
    return mix(one(vec2(at.x, at.y.sub(this.flow))), one(vec2(at.x, at.y.mul(0.9).add(this.flow.mul(0.6)))), smoothstep(0.34, 0.46, at.y));
  }

  private cloud() {
    const A = 200, B = 150, pos: number[] = [], idx: number[] = [], S = this.S;
    for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) { pos.push(i / A, j / B, 0); if (j < B && i < A) { const n = j * (A + 1) + i; idx.push(n, n + A + 1, n + 1, n + 1, n + A + 1, n + A + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }), at = positionGeometry.xy, turn = at.x.mul(TAU), amp = mix(this.form.w.mul(0.75), this.form.z.mul(0.62), smoothstep(0.3, 0.5, at.y));
    const P = this.outline(at.y), T = this.outline(at.y.add(0.012).min(1)).sub(this.outline(at.y.sub(0.012).max(0))), N2 = normalize(vec2(T.y, T.x.negate())), swell = (x: any) => x.sub(0.3);
    const P2 = P.add(N2.mul(swell(this.billow(at, softSharp, false)).mul(amp)).mul(vec2(1, smoothstep(0, 0.05, at.y))));
    m.positionNode = vec3(sin(turn).mul(max(P2.x, 0)), max(P2.y, 0), cos(turn).mul(max(P2.x, 0)));
    const nor = varying(vec3(sin(turn).mul(N2.x), N2.y, cos(turn).mul(N2.x))), size = varying(amp), where = varying(at);
    m.colorNode = Fn(() => {
      const h = this.billow(where, soft, true).toVar(), v = where.y, n0 = normalize(nor).toVar(), X = positionWorld.dFdx(), Y = positionWorld.dFdy(), a = cross(Y, n0), b = cross(n0, X), det = dot(X, a).toVar(), lift = h.mul(size);
      // (It may be seen in the water, upside down: then so is its outside.)
      const n = normalize(n0.mul(max(abs(det), 1e-6)).sub(a.mul(lift.dFdx()).add(b.mul(lift.dFdy())).mul(select(det.lessThan(0), -1, 1)).mul(0.8))).toVar(), eye = normalize(cameraPosition.sub(positionWorld)), edge = pow(abs(dot(n, eye)).oneMinus().clamp(0, 1), 2.5);
      const crease = smoothstep(0.42, 0.02, h).toVar(), under = smoothstep(0.3, -0.9, n.y).toVar(), stem = smoothstep(0.5, 0.3, v).toVar(), K = this.kick, up = this.climb.mul(0.62), wave = exp(v.sub(up).div(0.045).pow(2).negate()).mul(step(0, this.climb)).mul(smoothstep(1, 0.7, this.climb)).toVar();
      const fire = this.heat.mul(crease.mul(1.1).add(0.1)).mul(stem.mul(0.7).add(under.mul(0.8)).add(0.35)).mul(K.mul(0.9).add(0.55)).add(wave.mul(crease.mul(1.6).add(0.22))).add(this.flash.mul(crease.add(0.5)).mul(1.5)).toVar();
      const own = S.paint(S.hue.add(v.mul(0.35))), hot = vec3(1, 0.3, 0.05).mul(fire).add(vec3(0.9, 0.55, 0.12).mul(fire.mul(fire).mul(0.5))).add(vec3(0.5, 0.5, 0.45).mul(max(fire.sub(1.1), 0)));
      const ash = mix(vec3(0.05, 0.035, 0.06), vec3(0.2, 0.13, 0.17), h).mul(n.y.mul(0.25).add(0.75)).add(vec3(0.5, 0.17, 0.05).mul(under).mul(h).mul(this.heat.mul(0.3).add(K.mul(0.15)).add(0.06)));
      return ash.add(mix(hot, own.mul(fire).mul(1.1), float(0.3).sub(this.flash.mul(0.3)))).add(own.mul(edge).mul(0.42).mul(h.add(0.3))).mul(this.on).min(2.2);
    })();
    const up = new THREE.Mesh(g, m), down = new THREE.Mesh(g, m); for (const [x, y] of [[up, 1], [down, -1]] as const) { x.position.set(0, FLOOR, -FAR); x.scale.y = y; this.group.add(x); } // (the other is its reflection)
  }

  /** The light it throws on everything: a glow round it in the haze, and a red one low down all round. */
  private air() {
    const sky = addsLight(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide })), d = normalize(positionGeometry), mid = normalize(vec3(0, this.form.x.mul(0.7), -FAR)), off = length(d.sub(mid)), low = exp(max(d.y, 0).mul(-7)), to = d.z.negate().mul(0.5).add(0.5);
    sky.colorNode = vec3(1, 0.42, 0.16).mul(exp(off.mul(-2.6)).mul(this.flash.mul(0.75).add(this.heat.mul(0.06)).add(this.kick.mul(0.05)))).add(vec3(0.75, 0.13, 0.1).mul(low).mul(to.mul(0.8).add(0.2)).mul(this.heat.mul(0.16).add(this.flash.mul(0.3)).add(0.05)))
      .mul(smoothstep(-0.01, 0.005, d.y)).mul(this.on);
    this.group.add(new THREE.Mesh(new THREE.SphereGeometry(368, 48, 32), sky));
    // Its light on the water, in broken pieces.
    const path = addsLight(new THREE.MeshBasicNodeMaterial()), q = positionGeometry, away = q.z.negate(), wide = q.x.div(away.mul(0.3).add(5)), rip = soft(vec2(q.x.mul(0.012), away.add(4).log().mul(1.9).sub(this.flow.mul(0.12)))).b;
    path.colorNode = mix(vec3(1, 0.36, 0.1), this.S.paint(this.S.hue), 0.25).mul(exp(wide.mul(wide).negate())).mul(smoothstep(0.35, 0.95, rip)).mul(smoothstep(2, 14, away)).mul(this.heat.mul(0.3).add(this.kick.mul(0.25)).add(this.flash).add(0.1)).mul(this.on).mul(0.6);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(120, 112, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, -57), path); strip.position.y = FLOOR + 0.02; strip.renderOrder = -5; this.group.add(strip);
  }

  /** The ring that runs out over the water, and two of mist that hang round the stem. */
  private rings() {
    const flat = (n: number) => new THREE.RingGeometry(0.55, 1.08, 128, n).rotateX(-Math.PI / 2);
    const wave = glowing(), r = length(positionGeometry.xz), grain = soft(vec2(positionGeometry.x, positionGeometry.z).mul(1.3)).r;
    wave.positionNode = vec3(positionGeometry.x.mul(this.ring.x), smoothstep(0.55, 1, r).mul(smoothstep(1.08, 1, r)).mul(this.ring.y).mul(5), positionGeometry.z.mul(this.ring.x));
    wave.colorNode = vec4(vec3(1, 0.5, 0.25).mul(smoothstep(0.6, 1, r).mul(smoothstep(1.08, 1, r))).mul(grain.mul(0.9).add(0.2)).mul(this.ring.y).mul(this.on), 0);
    const w = new THREE.Mesh(flat(12), wave); w.position.set(0, FLOOR + 0.05, -FAR); this.group.add(w);
    for (const [up, out] of [[0.42, 0.62], [0.64, 0.95]]) {
      const mist = glowing(), R = this.form.y.mul(out).add(this.form.w), q = positionGeometry;
      mist.positionNode = vec3(q.x.mul(R), this.form.x.mul(up).add(smoothstep(0.55, 1, r).mul(2.5)), q.z.mul(R));
      mist.colorNode = vec4(this.S.paint(this.S.hue.add(up)).mul(0.5).add(vec3(0.3, 0.22, 0.2)).mul(smoothstep(0.62, 0.92, r).mul(smoothstep(1.08, 0.95, r))).mul(soft(q.xz.mul(0.9).add(up)).r.mul(1.2)).mul(0.26).mul(smoothstep(20, 60, this.form.x)).mul(this.on), 0);
      const x = new THREE.Mesh(flat(6), mist); x.position.set(0, FLOOR, -FAR); this.group.add(x);
    }
  }
}
