// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The inks: what happens to the Minterator's finished picture before it reaches you. Each is a way of
// colouring (or bending) whatever is on stage, so every one of them works with every element, and a
// scene wears one at a time. They run in the final grade, on a single look at the picture where they can,
// so an ink costs next to nothing. `?ink=oil` holds one on.
//
//   oil         a 60s liquid light show poured over the picture: two oils that won't mix, bending what is under them
//   overburn    the highlights go past white and come back the wrong colour; a build pushes it, the drop snaps it clean
//   solarise    the bright parts turn negative, with a glowing line where they turn
//   thin film   petrol on a puddle: rainbows that follow the shapes and slide with the bass
//   misprint    three inks on paper, each a little out of place, slipping further on every snare
//   heat        whatever moves leaves warmth behind it, and the warmth cools
//   one colour  grey, but for the colour of the note the tune is on; a drop floods it all back
//   shards      broken mirror turning in front of the picture, each piece showing another part of it
//
// Nothing here flashes: every ink eases in and out, and none of them follows the kick with its brightness.

import { Vector3, Vector4 } from 'three/webgpu';
import { Fn, If, Loop, abs, clamp, cos, cross, dot, exp, float, fract, length, max, min, mix, normalize, pow, screenCoordinate, screenUV, select, sin, smoothstep, sqrt, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import { bendCurtain, drawCurtain } from './curtains';
import { LOOM } from './loom';
import { U } from './shaders';

export const INKS = ['oil', 'overburn', 'solarise', 'thin film', 'misprint', 'heat', 'one colour', 'shards'] as const;
export type Ink = typeof INKS[number];

const NS = 12;
/** What the show sets each frame (Inks.update). */
export const INK = {
  oil: uniform(0), overburn: uniform(0), solarise: uniform(0), 'thin film': uniform(0), misprint: uniform(0), heat: uniform(0), 'one colour': uniform(0), shards: uniform(0),
  any: uniform(0), aspect: uniform(16 / 9), t: uniform(0), press: uniform(0), slide: uniform(0), stretch: uniform(0), push: uniform(0), lead: uniform(0), slip: uniform(0), seed: uniform(0),
  ink0: uniform(new Vector3()), ink1: uniform(new Vector3()), ink2: uniform(new Vector3()),
  at: uniformArray(Array.from({ length: NS }, () => new Vector4(0, 0, -99, 1))), ax: uniformArray(Array.from({ length: NS }, () => new Vector4(1, 0, 0, 0))), ay: uniformArray(Array.from({ length: NS }, () => new Vector4(0, 1, 0, 0))),
};
const TAU = 6.28318;
const toUV = (p) => vec2(p.x.div(INK.aspect), p.y.negate()).mul(0.5).add(0.5);
const mirror = (u) => abs(fract(u.mul(0.5)).mul(2).sub(1)).oneMinus();
const paint = (t) => max(LOOM.pa.add(LOOM.pb.mul(cos(LOOM.pc.mul(t).add(LOOM.pd).mul(TAU)))), 0.0);
const lumOf = (c) => dot(c, vec3(0.3, 0.55, 0.15));
/** A colour with its hue turned by `a` radians. */
const turned = (c, a) => { const k = vec3(0.57735); return max(c.mul(cos(a)).add(cross(k, c).mul(sin(a))).add(k.mul(dot(k, c)).mul(cos(a).oneMinus())), 0); };

/** Two oils between two sheets of glass: how thick each is here. Folded into itself by sines, so it is smooth however close you look. */
const oilAt = Fn(([p0]) => {
  const p = p0.mul(2.3).toVar(), t = INK.t;
  for (let i = 1; i < 5; i++) {
    p.x.addAssign(sin(p.y.mul(i * 0.9).add(t.mul(0.21 + i * 0.04)).add(i * 1.7)).mul(0.75 / i ** 0.8));
    p.y.addAssign(cos(p.x.mul(i * 0.85).sub(t.mul(0.17 + i * 0.03)).add(i * 2.9)).mul(0.75 / i ** 0.8));
  }
  return vec2(sin(p.x.mul(0.9).add(p.y.mul(0.5))), sin(p.y.mul(1.25).sub(p.x.mul(0.35)).add(INK.press.mul(0.9))));
});

/** `look(uv)`: the picture there. `heat(uv)`: how long ago something bright was there. `kal`: how to fold a point as the kaleidoscope does. */
export function inks(look, heat, kal) {
  return Fn(() => {
    const u = screenUV.toVar(), shade = vec3(1).toVar(), shine = vec3(0).toVar();
    const p = vec2(u.x.sub(0.5).mul(2).mul(INK.aspect), float(0.5).sub(u.y).mul(2)).toVar();
    const p1 = p.toVar();
    bendCurtain(u);
    // Shards: true flat mirrors. The line of sight meets each one, and what it shows is where that line bounces to.
    If(INK.shards.greaterThan(0.002), () => {
      const d = vec3(p, -1.7), near = float(1e3).toVar(), rd = vec3(0, 0, -1).toVar(), rim = float(0).toVar(), lit = float(0).toVar(), hue = float(0).toVar();
      Loop(NS, ({ i }) => {
        const c = INK.at.element(i), ex = INK.ax.element(i), ey = INK.ay.element(i), n = cross(ex.xyz, ey.xyz);
        const dn = dot(d, n), z = dot(c.xyz, n).div(select(abs(dn).lessThan(1e-3), float(1e-3), dn)), h = d.mul(z).sub(c.xyz);
        const a = dot(h, ex.xyz).div(c.w), b = dot(h, ey.xyz).div(c.w), k = ex.w;
        // A broken piece: four straight edges, no two shards alike.
        const e = max(max(a.mul(0.94).add(b.mul(0.34)).sub(k.mul(0.35).add(0.35)), a.mul(-0.7).add(b.mul(0.71)).sub(0.5)), max(b.negate().sub(k.mul(-0.4).add(0.62)), a.mul(-0.86).sub(b.mul(0.5)).sub(k.mul(0.25).add(0.3))));
        const hit = step01(e.negate()).mul(step01(z)).mul(step01(near.sub(z)));
        near.assign(mix(near, z, hit));
        const r = d.sub(n.mul(dn.mul(2)));
        rd.assign(mix(rd, r, hit)); rim.assign(mix(rim, smoothstep(-0.055, -0.01, e), hit)); hue.assign(mix(hue, k, hit)); lit.assign(mix(lit, 1, hit));
      });
      const on = lit.mul(INK.shards), r = normalize(rd), q = r.xy.div(abs(r.z).add(0.35)).mul(1.35);
      u.assign(mix(u, mirror(toUV(q)), on));
      const lamp = pow(max(dot(r, normalize(vec3(0.5, 0.75, 0.45))), 0), 26).add(pow(max(dot(r, normalize(vec3(-0.7, 0.2, 0.6))), 0), 40));
      shade.assign(mix(vec3(1), mix(vec3(0.92, 0.97, 1), paint(hue.add(0.2)).add(0.45), 0.35).mul(1.75), on));
      shine.assign(vec3(0.8, 0.9, 1).mul(rim.mul(0.42).add(lamp.mul(0.75)).add(0.018)).mul(on));
    });
    // The oil bends what is under it, most where it is steepest (and far more when it is meant to pull words apart).
    const o = vec2(0).toVar(), film = vec2(0).toVar(), slope = vec2(0).toVar();
    If(INK.oil.add(INK['thin film']).greaterThan(0.002), () => {
      const k = kal(p), e = 0.012;
      o.assign(oilAt(k));
      const gx = oilAt(k.add(vec2(e, 0))), gy = oilAt(k.add(vec2(0, e)));
      slope.assign(vec2(gx.x.sub(o.x), gy.x.sub(o.x)).add(vec2(gx.y.sub(o.y), gy.y.sub(o.y)).mul(0.6)).div(e));
      film.assign(vec2(gx.y.sub(o.y), gy.y.sub(o.y)).div(e));
      u.assign(mirror(u.add(slope.mul(vec2(-1, 1)).mul(INK.oil).mul(INK.stretch.mul(0.05).add(0.011)))));
    });
    const c = look(u).mul(shade).toVar();
    If(INK.heat.greaterThan(0.002), () => {
      const l = lumOf(c), h = exp(max(heat(u).mul(0.6), l.mul(1.7)).mul(-1.2)).oneMinus().mul(1.12).toVar();
      const iron = mix(mix(vec3(0.012, 0.01, 0.05), vec3(0.24, 0.02, 0.5), smoothstep(0.02, 0.25, h)), mix(vec3(0.95, 0.16, 0.12), vec3(1.0, 0.74, 0.12), smoothstep(0.5, 0.82, h)), smoothstep(0.22, 0.55, h));
      c.assign(mix(c, mix(iron, vec3(1.15, 1.1, 0.95), smoothstep(0.86, 1.12, h)), INK.heat));
    });
    If(INK.solarise.greaterThan(0.002), () => {
      c.mulAssign(1.7);
      const l = clamp(max(max(c.r, c.g), c.b), 0, 1.3).toVar(), turn = INK.press.mul(0.12).add(0.26);
      const up = l.div(turn), down = clamp(float(1.15).sub(l).div(float(1.15).sub(turn)), 0, 1), past = smoothstep(turn.sub(0.03), turn.add(0.03), l);
      // Past the turn the colour goes to its opposite as well.
      const flip = vec3(l.add(min(min(c.r, c.g), c.b))).sub(c);
      const v = mix(c.div(max(l, 0.02)).mul(up).mul(0.72), max(flip, 0).div(max(l, 0.02)).mul(down).mul(0.8), past);
      const x = l.sub(turn).div(l.fwidth().mul(1.4).add(0.022)), line = exp(x.mul(x).negate());
      c.assign(mix(c, v.add(paint(INK.slide.mul(0.2).add(0.1)).add(0.25).mul(line).mul(1.1)), INK.solarise));
    });
    If(INK.overburn.greaterThan(0.002), () => {
      const x = c.mul(INK.push.mul(7).add(2.6)).toVar(), top = max(max(x.r, x.g), x.b), y = max(top.sub(0.6), 0).mul(0.8).toVar();
      // Up to white as it was; past it, on into the palette, round and round.
      const wrong = turned(paint(y.mul(0.6).add(INK.slide.mul(0.15)).add(0.45)), 2.6);
      const hot = min(x, vec3(0.95)).mul(smoothstep(0.55, 0.05, y)).add(wrong.mul(1.15).mul(smoothstep(0.12, 0.6, y)));
      c.assign(mix(c, hot, INK.overburn));
    });
    If(INK.oil.greaterThan(0.002), () => {
      const l = clamp(max(max(c.r, c.g), c.b), 0, 1.4);
      // Each oil's colour runs through the palette with how thick it is, so there are no bands and no fixed share.
      const one = paint(o.x.mul(0.3).add(INK.slide.mul(0.2))), two = turned(paint(o.x.mul(-0.24).add(o.y.mul(0.2)).add(0.5).add(INK.slide.mul(0.13))), sin(INK.t.mul(0.07).add(INK.seed.mul(TAU))).mul(0.9).add(2.3));
      const side = o.y.sub(0.1), w = length(film).mul(0.012).add(0.012), skin = smoothstep(w.negate(), w, side);
      const gel = mix(one, two, skin), sat = max(gel.sub(lumOf(gel).mul(0.35)), 0).mul(1.5);
      const edge = exp(abs(side).div(w.mul(2.2)).pow(2).negate());
      // Light through it: thin at the rim (dark), a bright line inside, a lamp's glint on the slope.
      const glint = pow(max(dot(normalize(vec3(slope.mul(-0.5), 1)), normalize(vec3(-0.5, 0.65, 0.75))), 0), 22);
      // Beads of air caught between the sheets.
      const bp = kal(p).add(vec2(sin(INK.t.mul(0.13)), INK.t.mul(0.05))).add(slope.mul(0.05)).mul(2.6), bc = bp.floor(), bh = fract(sin(vec3(bc.dot(vec2(12.99, 78.23)), bc.dot(vec2(39.35, 11.14)), bc.dot(vec2(73.16, 52.24)))).mul(43758.5));
      const br = bh.z.mul(bh.z).mul(0.2).add(0.02), bd = length(fract(bp).sub(0.5).sub(bh.xy.sub(0.5).mul(0.5))).sub(br), bead = smoothstep(0.012, 0, abs(bd)).mul(step01(bh.x.sub(0.45)));
      const lampLit = float(1.0).sub(dot(p, p).mul(0.11));
      const out = sat.mul(l.mul(1.05).add(0.17)).mul(lampLit).add(c.mul(0.3)).mul(edge.mul(0.8).oneMinus()).add(sat.add(0.3).mul(glint).mul(0.07)).add(bead.mul(sat.add(0.25)).mul(0.5));
      c.assign(mix(c, out, INK.oil));
    });
    If(INK['thin film'].greaterThan(0.002), () => {
      const l = clamp(max(max(c.r, c.g), c.b), 0, 1.4), th = l.mul(2.2).add(o.x.mul(0.5)).add(o.y.mul(0.25)).add(INK.slide.mul(0.35));
      const irid = mix(vec3(0.55, 0.6, 0.72), cos(vec3(1, 1.19, 1.43).mul(th.add(0.7)).mul(TAU)).mul(0.5).add(0.5), 0.72);
      const sheen = irid.mul(l.mul(1.9).add(pow(max(dot(normalize(vec3(slope.mul(-0.6), 1)), normalize(vec3(-0.4, 0.7, 0.6))), 0), 9).mul(0.16)).add(0.012));
      c.assign(mix(c, sheen.add(c.mul(0.22)), INK['thin film']));
    });
    If(INK['one colour'].greaterThan(0.002), () => {
      const hi = max(max(c.r, c.g), c.b), lo = min(min(c.r, c.g), c.b), l = lumOf(c);
      const pure = clamp(cos(vec3(0, 0.3333, 0.6667).add(INK.lead).mul(TAU)).mul(0.5).add(0.55), 0, 1);
      // What is nearest that colour keeps it, and so does the very brightest light.
      const like = dot(normalize(c.sub(lo).add(1e-4)), normalize(pure)), keep = smoothstep(0.86, 0.97, like).mul(smoothstep(0.05, 0.2, hi.sub(lo))).max(smoothstep(0.16, 0.5, hi).mul(0.9));
      c.assign(mix(c, mix(vec3(l).mul(1.1), pure.mul(hi).mul(1.7), keep), INK['one colour']));
    });
    If(INK.misprint.greaterThan(0.002), () => {
      const px = screenCoordinate.xy.div(screenCoordinate.y.div(screenUV.y.max(1e-4))).toVar(); // (in heights of the picture)
      const paper = vec3(0.8, 0.765, 0.68).mul(p.x.mul(31).sin().mul(p.y.mul(27).sin()).mul(0.012).add(1)).toVar();
      [[INK.ink0, 0.26, vec2(1, 0.35), 'r'], [INK.ink1, 1.31, vec2(-0.6, 0.8), 'b'], [INK.ink2, 0.0, vec2(0.2, -1), 'g']].forEach(([ink, a, way, ch], i) => {
        const s = look(mirror(u.add(way.mul(INK.slip.mul(0.006).add(0.0018))))), v = clamp(s[ch].mul(1.7).add(lumOf(s).mul(0.35)), 0, 1);
        const q = vec2(px.x.mul(Math.cos(a)).add(px.y.mul(Math.sin(a))), px.y.mul(Math.cos(a)).sub(px.x.mul(Math.sin(a)))).mul(150), g = fract(q).sub(0.5);
        const dots = smoothstep(0.09, -0.09, length(g).sub(sqrt(v.mul(0.62)))), solid = smoothstep(0.62, 0.8, v);
        paper.mulAssign(mix(vec3(1), ink, max(dots, solid).mul(0.94)));
      });
      c.assign(mix(c, paper, INK.misprint));
    });
    c.addAssign(shine);
    drawCurtain(c, p1, u, look);
    return vec4(max(c, 0), 1);
  })();
}
const step01 = (x) => select(x.greaterThan(0), float(1), float(0));

/** Riso-style sets of three: they overlap into the rest. */
const SETS = [[0xff4a7d, 0x1d6fd6, 0xffd21f], [0xff5a36, 0x157f83, 0xf6b9c8], [0xe5398f, 0x2c3aa8, 0x3fc28a], [0xff7a1a, 0x5b3fb0, 0xb9d63a]].map(s => s.map(h => new Vector3(...[h >> 16, (h >> 8) & 255, h & 255].map(x => (x / 255) ** 2.2))));

export interface InkState { s: number; dt: number; ink: Ink | null; stretch: number; energy: number; bass: number; snares: number; lead: number; tension: number; release: number; seed: number; aspect: number }

/** Moves the inks along: which is on, how the oil is pressed, how far the print has slipped, where the shards are. */
export class Inks {
  private was = -1; private slip = 0; private held = 0; private spin = 0; private set = -1;
  private shard = Array.from({ length: NS }, (_, i) => { const h = (k: number) => { const x = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); }; return { x: h(1), y: h(2), z: h(3), k: h(4), a: h(5) * 6.28, b: h(6) * 6.28, va: (h(7) - 0.5) * 1.6, vb: 0.5 + h(8) * 0.9, size: h(9), v: 0.05 + h(10) * 0.09 }; });
  update(n: InkState) {
    const k = 1 - Math.exp(-n.dt / 0.45);
    let any = 0;
    for (const name of INKS) { const u = INK[name]; u.value += ((name === n.ink ? 1 : 0) - u.value) * k; if (u.value < 0.002 && name !== n.ink) u.value = 0; any = Math.max(any, u.value); }
    // A drop snaps the overburn clean and floods the grey with colour; both creep back.
    this.held = Math.max(n.release, this.held * Math.exp(-n.dt / 2.5));
    if (n.ink === 'one colour') INK['one colour'].value = Math.min(INK['one colour'].value, 1 - this.held);
    INK.any.value = any; INK.aspect.value = n.aspect; INK.t.value += n.dt * (0.55 + n.energy * 0.6 + n.release * 1.5); INK.seed.value = n.seed;
    INK.press.value += (n.bass - INK.press.value) * (1 - Math.exp(-n.dt / 0.18));
    INK.slide.value += n.dt * (0.12 + n.bass * 0.9);
    INK.stretch.value += (n.stretch - INK.stretch.value) * k;
    INK.push.value += ((0.2 + n.energy * 0.25 + n.tension * 0.75) * (1 - this.held) - INK.push.value) * (1 - Math.exp(-n.dt / (n.release > 0.5 ? 0.12 : 0.6)));
    INK.lead.value = n.lead;
    // Every snare knocks the plates a little further out; now and then the printer straightens them.
    if (n.snares !== this.was) { if (this.was >= 0 && n.snares > this.was) this.slip = this.slip > 2.4 ? 0.1 : this.slip + 0.45; this.was = n.snares; }
    INK.slip.value += (this.slip - INK.slip.value) * (1 - Math.exp(-n.dt / 0.07));
    const set = Math.floor(n.seed * 977) % SETS.length;
    if (set !== this.set) { this.set = set; SETS[set].forEach((c, i) => INK[`ink${i}`].value.copy(c)); }
    if (INK.shards.value > 0) {
      this.spin += n.dt * (0.45 + n.energy * 0.9 + n.release * 2.5);
      for (let i = 0; i < NS; i++) {
        const q = this.shard[i], z = 2.6 + q.z * 3.4, w = z / 1.7 * n.aspect + 0.9, x = ((q.x + this.spin * q.v) % 1) * 2 - 1, out = 1 + this.held * 0.5;
        const a = q.a + this.spin * q.va, b = q.b + this.spin * q.vb, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
        INK.at.array[i].set(x * w * out, ((q.y * 2 - 1) * 0.85 + Math.sin(this.spin * 0.3 + i) * 0.12) * z / 1.7 * out, -z, 0.7 + q.size * 0.95);
        INK.ax.array[i].set(ca * cb, sa, -ca * sb, q.k); INK.ay.array[i].set(-sa * cb, ca, sa * sb, 0);
      }
    }
  }
}
