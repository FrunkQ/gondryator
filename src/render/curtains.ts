// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Six ways for the Minterator to say good night. The song's last note is known long before it comes, so each of
// these is timed backwards from it: the switch, the pop and the poke all land on that note, and what is left
// afterwards is a clean, dark screen. `?end=lava` picks one.
//
//   lava    a lava lamp: each of the last notes sends up a blob of wax; the lamp clicks off and the wax sinks
//   tv      the set is switched off: the show falls to a line, the line to a dot, and the dot takes its time
//   burn    the film jams in the gate and melts; a white screen, and the loose end flapping on the reel
//   llama   a llama strolls off into the sunset as the iris closes, then puts its head back in
//   ball    the glitterball after the party: slower and slower, its spots going out one by one (element 41)
//   tape    the batteries go: colours drag, the picture sags, two reels wind down, and the key pops up
//
// They are drawn last of all, over the finished picture, so the show plays on underneath until it is covered.

import { Vector3, Vector4 } from 'three/webgpu';
import { Fn, If, Loop, abs, atan, clamp, cos, dot, exp, float, floor, fract, hash, length, max, min, mix, mod, normalize, pow, select, sin, smoothstep, sqrt, step, uniform, uniformArray, vec2, vec3 } from 'three/tsl';
import { LOOM } from './loom';
import { softSharp } from './noise';

export const CURTAINS = ['lava', 'tv', 'burn', 'llama', 'ball', 'tape'] as const;
export type CurtainName = typeof CURTAINS[number];
/** How long before the last note each begins, and how long after it the screen is clean (seconds). */
const LEAD: Record<CurtainName, number> = { lava: 15, tv: 3, burn: 6, llama: 13, ball: 14, tape: 9 };
const AFTER: Record<CurtainName, number> = { lava: 5, tv: 3, burn: 3.2, llama: 2.6, ball: 3.5, tape: 2.2 };

const NB = 12;
const END = {
  wax: uniform(new Vector3()), water: uniform(new Vector3()),
  kind: uniform(-1), on: uniform(0), left: uniform(99), t: uniform(0), aspect: uniform(16 / 9), light: uniform(1), step: uniform(0), walk: uniform(-9), sway: uniform(0.08), iris: uniform(9), poke: uniform(0), reel: uniform(0), key: uniform(0), melt: uniform(0), slip: uniform(0), drag: uniform(0),
  blobs: uniformArray(Array.from({ length: NB }, () => new Vector4(0, -3, 0.01, 0))),
};
const TAU = 6.28318;
const is = (k: CurtainName) => END.kind.greaterThan(CURTAINS.indexOf(k) - 0.5).and(END.kind.lessThan(CURTAINS.indexOf(k) + 0.5));
/** The scene's palette as it was when the curtain began: it must not change colour half way through. */
const P = { pa: uniform(new Vector3()), pb: uniform(new Vector3()), pc: uniform(new Vector3()), pd: uniform(new Vector3()) };
const paint = (t) => max(P.pa.add(P.pb.mul(cos(P.pc.mul(t).add(P.pd).mul(TAU)))), 0.0);
/** Wax and water that go together. */
const LAMPS = [[[1.0, 0.2, 0.03], [0.32, 0.03, 0.42]], [[1.0, 0.12, 0.1], [0.75, 0.42, 0.03]], [[0.62, 1.0, 0.08], [0.02, 0.2, 0.5]], [[1.0, 0.16, 0.42], [0.08, 0.1, 0.55]]].map(p => p.map(c => new Vector3(...c)));
/** Inside is 1, with a soft edge about a pixel and a half wide. */
const fill = (d) => smoothstep(0.0025, -0.0025, d);
const seg = (p, a, b) => { const pa = p.sub(a), ba = b.sub(a), h = clamp(dot(pa, ba).div(dot(ba, ba)), 0, 1); return length(pa.sub(ba.mul(h))); };
const box = (p, w, h, r) => { const q = abs(p).sub(vec2(w - r, h - r)); return length(max(q, 0)).add(min(max(q.x, q.y), 0)).sub(r); };
const over = (c, col, a) => c.assign(mix(c, col, a));

/** Where to look in the picture for this spot of the screen: a tube shrinking, a film slipping, a tape sagging. */
export const bendCurtain = (u) => If(END.on.greaterThan(0.001), () => {
  const x = u.x.sub(0.5).mul(2), y = u.y.sub(0.5).mul(2);
  If(is('tv'), () => {
    const v = END.left.negate(), bulge = x.mul(x).add(y.mul(y)).mul(0.035).mul(END.on).add(1);
    const sy = clamp(v.div(0.17), 0, 0.996).oneMinus(), sx = clamp(v.sub(0.3).div(0.35), 0, 0.997).oneMinus();
    u.assign(vec2(x.mul(bulge).div(sx), y.mul(bulge).div(sy)).mul(0.5).add(0.5));
  }).ElseIf(is('burn'), () => {
    const near = smoothstep(0.35, 0.0, abs(length(vec2(x.mul(END.aspect), y)).sub(END.melt)));
    u.addAssign(vec2(softSharp(u.mul(1.3).add(END.t.mul(0.05))).r.sub(0.5), softSharp(u.mul(1.3).sub(END.t.mul(0.07))).g.sub(0.5)).mul(near.mul(0.12)));
    u.y.assign(fract(u.y.add(END.slip)));
  }).ElseIf(is('tape'), () => {
    const k = END.drag, wow = softSharp(vec2(u.y.mul(0.35).add(END.t.mul(0.11)), END.t.mul(0.03))).r.sub(0.5);
    u.assign(clamp(vec2(u.x.add(wow.mul(k).mul(0.16)).add(sin(u.y.mul(300)).mul(k).mul(0.0012)), u.y.sub(x.mul(x).oneMinus().mul(k).mul(k).mul(0.2))), 0.001, 0.999));
  });
});

/** The rest of it, over the coloured picture `c`. `p`: x across (−aspect..aspect), y up (−1..1). `again(uv)`: the picture elsewhere. */
export const drawCurtain = (c, p, u, again) => If(END.on.greaterThan(0.001), () => {
  const on = END.on, left = END.left, v = left.negate().toVar(); // (a variable, or only the first branch to use it would work it out)
  If(is('lava'), () => {
    const k = p.y.add(0.52).div(1.24), wide = mix(float(0.33), float(0.17), smoothstep(-0.1, 1.1, k)).add(sin(clamp(k, 0, 1).mul(3.14159)).mul(0.035)).toVar();
    const glass = max(abs(p.x).sub(wide), max(p.y.sub(0.72), float(-0.52).sub(p.y))).toVar();
    // The wax: every blob runs into its neighbours, and into the pool at the bottom. Its slope comes out of the same sums.
    const sum = exp(p.y.add(0.44).add(sin(p.x.mul(9).add(END.t)).mul(0.012)).mul(-20)).toVar(), gx = float(0).toVar(), gy = sum.toVar(), warm = float(1).mul(sum).toVar();
    Loop(NB, ({ i }) => {
      const b = END.blobs.element(i), q = p.sub(b.xy), l = length(q.mul(vec2(1, 0.86))).max(1e-3), w = exp(l.sub(b.z).mul(-20));
      sum.addAssign(w); gx.addAssign(q.x.div(l).mul(w)); gy.addAssign(q.y.div(l).mul(w)); warm.addAssign(b.w.mul(w));
    });
    const d = sum.log().div(-20), n = vec2(gx, gy).div(sum), round = smoothstep(-0.09, 0.0, d), nn = n.mul(round.mul(round)), heat = warm.div(sum);
    const L = END.light, deep = END.water, waxy = END.wax;
    // The room: a wall lit by the lamp, and the table it stands on.
    const table = p.y.lessThan(-0.88), glowAt = exp(length(p.sub(vec2(0, -0.05)).mul(vec2(1, 0.72))).mul(-1.75));
    const room = mix(waxy, deep, 0.4).mul(glowAt).mul(0.34).mul(L).add(vec3(0.006, 0.006, 0.01)).toVar();
    If(table, () => { room.assign(waxy.mul(exp(abs(p.x).mul(-2.3))).mul(0.16).mul(L).mul(smoothstep(-1.12, -0.88, p.y)).mul(softSharp(vec2(p.x.mul(0.3), p.y.mul(3.5))).r.mul(0.7).add(0.5)).mul(1.9).add(0.004)); });
    // Liquid lit from the bulb below.
    const lamp = exp(p.y.add(0.52).mul(-1.15)), edge = abs(p.x).div(wide), liquid = mix(deep, waxy, 0.1).mul(lamp.mul(0.95).add(0.1)).mul(float(1.08).sub(edge.mul(edge).mul(0.62))).mul(L);
    const under = clamp(nn.y.mul(-0.55).add(0.62), 0, 1.2), wax = mix(waxy, waxy.mul(0.5).add(vec3(0.55, 0.4, 0.2)), heat.mul(0.55)).mul(under.mul(lamp.mul(1.3).add(0.28))).mul(L).add(waxy.mul(0.012));
    const rim = pow(max(dot(nn, normalize(vec2(-0.6, 0.8))), 0), 5).mul(0.22).mul(L);
    const inside = mix(liquid.add(waxy.mul(exp(max(d, 0).mul(-15)).mul(0.24).mul(L))), wax.add(rim), smoothstep(0.004, -0.004, d)).toVar();
    // The glass: a bright line down each side.
    inside.addAssign(vec3(0.7, 0.8, 1).mul(exp(edge.sub(0.84).mul(26).pow(2).negate()).mul(0.09).add(exp(p.x.div(wide).add(0.62).mul(15).pow(2).negate()).mul(0.12))).mul(L.mul(0.8).add(0.05)).mul(smoothstep(-0.5, -0.2, p.y)));
    room.assign(mix(room, inside, fill(glass)));
    // Base and cap: spun metal.
    const kb = p.y.add(0.95).div(0.43), wb = select(kb.lessThan(0.42), mix(float(0.27), float(0.17), kb.div(0.42)), mix(float(0.17), float(0.335), kb.sub(0.42).div(0.58)));
    const kc = p.y.sub(0.72).div(0.2), metal = (e) => vec3(0.75, 0.72, 0.7).mul(pow(max(cos(e.sub(0.35).mul(2.6)), 0), 6).mul(0.42).add(pow(max(cos(e.add(0.6).mul(3.1)), 0), 14).mul(0.6)).add(0.035)).mul(L.mul(0.5).add(0.09)).add(waxy.mul(e.abs().oneMinus().max(0)).mul(0.05).mul(L));
    over(room, metal(p.x.div(wb)), fill(max(abs(p.x).sub(wb), max(p.y.add(0.52), float(-0.95).sub(p.y)))));
    const wc = mix(float(0.185), float(0.12), kc);
    over(room, metal(p.x.div(wc)), fill(max(abs(p.x).sub(wc), max(p.y.sub(0.92), float(0.72).sub(p.y)))));
    over(c, room, on);
  }).ElseIf(is('tv'), () => {
    const lines = sin(p.y.mul(760)).mul(0.13).add(0.9), inside = step(abs(u.x.sub(0.5)), 0.5).mul(step(abs(u.y.sub(0.5)), 0.5));
    c.mulAssign(mix(float(1), lines.mul(inside), on));
    const off = step(0, v);
    // All the light there was, squeezed into a line and then a dot. (It gets no brighter than a white shirt: the area shrinks as fast.)
    const sx = clamp(v.sub(0.3).div(0.35), 0, 1).oneMinus(), thin = mix(float(0.05), float(0.0045), clamp(v.div(0.2), 0, 1));
    const along = smoothstep(sx.mul(END.aspect).add(0.012), sx.mul(END.aspect).sub(0.012), abs(p.x)), line = exp(p.y.div(thin).pow(2).negate()).mul(along).mul(smoothstep(0.02, 0.17, v)).mul(smoothstep(0.75, 0.6, v));
    const r = length(p), die = exp(v.sub(0.6).max(0).mul(-1.25)), dotty = exp(r.div(0.013).pow(2).negate()).add(exp(r.mul(-26)).mul(0.22)).mul(smoothstep(0.42, 0.66, v)).mul(die).mul(smoothstep(2.9, 2.2, v));
    c.mulAssign(mix(float(1), smoothstep(0.22, 0.08, v), off));
    c.addAssign(vec3(0.82, 0.93, 1).mul(line.mul(1.1)).add(vec3(0.35, 0.55, 0.8).mul(exp(abs(p.y).mul(-11)).mul(along).mul(smoothstep(0.02, 0.17, v)).mul(smoothstep(0.75, 0.5, v)).mul(0.13))).add(vec3(0.75, 0.9, 1).mul(dotty).mul(1.2)));
  }).ElseIf(is('burn'), () => {
    // An old print: warm, a little faded, a dark bar between the frames as it slips.
    const g = dot(c, vec3(0.3, 0.55, 0.15)), slipping = END.slip.greaterThan(0.001);
    c.assign(mix(c, mix(c, g.mul(vec3(1.12, 0.93, 0.7)), 0.45).mul(0.95).add(0.012), on));
    const barAt = abs(fract(u.y.add(0.5)).sub(0.5)); // (u has already slipped: its wrap is where the frames meet)
    c.mulAssign(mix(float(1), smoothstep(0.018, 0.024, barAt), select(slipping, float(1), float(0))));
    const n1 = softSharp(p.mul(0.42)).r, n2 = softSharp(p.mul(1.9).add(0.3)).g, d = length(p.mul(vec2(0.86, 1))).add(n1.sub(0.5).mul(0.75)).add(n2.sub(0.5).mul(0.16)).sub(END.melt).toVar();
    If(END.melt.greaterThan(0.001), () => {
      const bub = softSharp(p.mul(3.3).add(vec2(0, END.t.mul(0.04)))).b;
      // From the outside in: scorched, blistered, burning, gone.
      over(c, c.mul(vec3(0.7, 0.4, 0.2)).add(vec3(0.16, 0.06, 0.01).mul(bub)), smoothstep(0.42, 0.1, d));
      over(c, vec3(0.045, 0.018, 0.008).mul(bub.mul(2).add(0.4)), smoothstep(0.16, 0.05, d));
      over(c, mix(vec3(1.0, 0.33, 0.05), vec3(1.0, 0.78, 0.35), smoothstep(0.045, 0.0, d)), smoothstep(0.055, 0.018, d));
      // The bare lamp on the screen, and the tail of the film going round.
      const turn = v.mul(3.1), flap = smoothstep(0.12, 0.0, abs(fract(turn).sub(0.18)).sub(0.05)).mul(step(0, v)), shadow = smoothstep(0.1, -0.1, p.x.sub(END.aspect).add(flap.mul(0.75)).add(p.y.mul(0.18)).negate()).mul(flap).mul(0.38);
      const bare = vec3(0.86, 0.81, 0.7).mul(float(1).sub(dot(p, p).mul(0.11))).mul(shadow.oneMinus()).mul(n1.mul(0.05).add(0.95));
      over(c, bare, smoothstep(0.02, -0.02, d));
    });
    c.mulAssign(END.light);
  }).ElseIf(is('llama'), () => {
    // The evening: three hills cut from the song's colours, and a big low sun.
    const warm = mix(paint(0.55), vec3(1.0, 0.45, 0.12), 0.55), dusk = mix(paint(0.1), vec3(0.22, 0.06, 0.28), 0.6), h = clamp(p.y.mul(0.5).add(0.5), 0, 1);
    const sky = mix(mix(vec3(1.0, 0.72, 0.32), warm, smoothstep(0.25, 0.55, h)), dusk, smoothstep(0.42, 1.0, h)).mul(0.85).toVar();
    const sun = length(p.sub(vec2(0.15, -0.12))), cloud = softSharp(vec2(p.x.mul(0.16).add(END.t.mul(0.003)), p.y.mul(0.75))).r;
    over(sky, vec3(1.0, 0.86, 0.5), fill(sun.sub(0.44))); sky.addAssign(vec3(1.0, 0.5, 0.15).mul(exp(sun.mul(-2.2))).mul(0.35));
    over(sky, warm.mul(0.75).add(0.08), smoothstep(0.56, 0.66, cloud).mul(smoothstep(-0.3, 0.3, p.y)).mul(0.6));
    [[0.18, 0.8, 0.13, 0.4, -0.2], [0.13, 1.5, 0.09, 1.9, -0.38]].forEach(([amp, f, a2, ph, y0], i) => {
      const y = sin(p.x.mul(f).add(ph)).mul(amp).add(sin(p.x.mul(f * 2.7).add(ph * 3)).mul(a2 * 0.4)).add(y0);
      over(sky, mix(warm, dusk, 0.55 + i * 0.25).mul(0.62 - i * 0.24), fill(p.y.sub(y)));
    });
    const ground = float(-0.62).add(sin(p.x.mul(1.3)).mul(0.02));
    over(sky, dusk.mul(0.13).add(0.004), fill(p.y.sub(ground)));
    const tuft = fract(p.x.mul(21)).sub(0.5), th = hash(floor(p.x.mul(21))); over(sky, dusk.mul(0.13).add(0.004), fill(p.y.sub(ground).sub(max(float(0.05).sub(abs(tuft).mul(0.16)), 0).mul(th))));
    // The llama, in its own place: feet at 0, about 0.62 tall, walking to the right.
    const llama = (q0, walking) => {
      const bob = abs(sin(END.step.mul(3.14159))).mul(0.012), q = q0.sub(vec2(0, walking ? bob : 0));
      const wool = softSharp(q.mul(2.6)).r.sub(0.62).mul(0.03);
      let d = length(q.sub(vec2(-0.02, 0.275)).mul(vec2(0.6, 1))).sub(0.118).add(wool);
      d = min(d, length(q.sub(vec2(-0.14, 0.29))).sub(0.1).add(wool)); d = min(d, length(q.sub(vec2(0.12, 0.3))).sub(0.096).add(wool));
      const top = vec2(sin(END.step.mul(3.14159)).mul(0.008).add(0.2), 0.565);
      d = min(d, seg(q, vec2(0.13, 0.32), top).sub(mix(float(0.066), float(0.04), clamp(q.y.sub(0.32).div(0.24), 0, 1))).add(wool.mul(0.5)));
      d = min(d, seg(q, top.add(vec2(0, 0.012)), top.add(vec2(0.082, -0.012))).sub(0.03)); d = min(d, length(q.sub(top.add(vec2(-0.004, 0.034)))).sub(0.032).add(wool));
      d = min(d, seg(q, top.add(vec2(-0.014, 0.04)), top.add(vec2(-0.03, 0.095))).sub(0.011)); d = min(d, seg(q, top.add(vec2(0.012, 0.042)), top.add(vec2(0.008, 0.1))).sub(0.011));
      d = min(d, length(q.sub(vec2(-0.245, 0.315)).mul(vec2(1, 0.75))).sub(0.034).add(wool));
      if (walking) [[-0.15, 0], [-0.11, 1], [0.09, 1], [0.13, 0]].forEach(([x, ph]) => {
        // (On the ground a foot goes back as fast as the llama goes forward; then it swings through, off the ground.)
        const f = fract(END.step.add(ph).mul(0.5)), down = step(f, 0.5), sw = mix(f.mul(4).sub(3), f.mul(-4).add(1), down).mul(END.sway), lift = max(sin(f.mul(6.28318)).negate(), 0).mul(0.024), knee = vec2(sw.mul(0.45).add(x), 0.12), foot = vec2(sw.add(x), lift.add(0.012));
        d = min(d, min(seg(q, vec2(x, 0.23), knee).sub(0.03), seg(q, knee, foot).sub(0.018)));
      });
      return d;
    };
    const lq = p.sub(vec2(END.walk, -0.61)).div(1.28), ld = llama(lq, true);
    over(sky, dusk.mul(0.1).add(0.003), fill(ld)); sky.addAssign(vec3(1.0, 0.6, 0.25).mul(smoothstep(-0.02, 0.0, ld)).mul(fill(ld)).mul(0.5).mul(smoothstep(0.1, 0.35, lq.y)));
    // The iris, and the head that comes back round the edge of it.
    const hole = vec2(END.aspect.mul(0.5), -0.12), ir = length(p.sub(hole)).sub(END.iris);
    If(END.poke.greaterThan(0.001), () => {
      // (It looks back at us: turned about, and close to.)
      const hq = p.sub(hole).sub(vec2(mix(float(0.62), float(0.13), END.poke), -0.86)).mul(vec2(-1, 1)).div(1.62), hd = llama(hq.add(vec2(0.2, 0.02)), false), fur = mix(vec3(0.72, 0.52, 0.34), vec3(0.98, 0.86, 0.66), smoothstep(-0.05, 0.03, hq.y.sub(0.54)));
      over(sky, fur.mul(smoothstep(-0.05, 0.004, hd).mul(-0.45).add(1)).mul(0.8), fill(hd));
      const eye = hq.add(vec2(0.2, 0.02)).sub(vec2(0.222, 0.578)), blink = smoothstep(0.06, 0.1, abs(v.sub(0.75))).max(0.12);
      over(sky, vec3(0.03, 0.02, 0.02), fill(length(eye.div(vec2(1, blink))).sub(0.0095))); over(sky, vec3(0.95), fill(length(eye.sub(vec2(0.003, 0.003))).sub(0.003)).mul(step(0.5, blink)));
      over(sky, vec3(0.12, 0.06, 0.05), fill(seg(hq.add(vec2(0.2, 0.02)), vec2(0.262, 0.542), vec2(0.3, 0.546)).sub(0.0022)));
    });
    sky.mulAssign(fill(ir).mul(smoothstep(0, -0.03, ir).mul(0.35).add(0.65)));
    over(c, sky, on);
  }).ElseIf(is('tape'), () => {
    const k = END.drag;
    // The colours arrive late: each a little further behind.
    const far = again(clamp(u.sub(vec2(k.mul(0.05), 0)), 0.001, 0.999)), mid = again(clamp(u.sub(vec2(k.mul(0.022), 0)), 0.001, 0.999));
    c.assign(mix(c, vec3(far.r, c.g, mid.b), smoothstep(0, 0.2, k)));
    const roll = smoothstep(0.09, 0, abs(fract(p.y.mul(0.5).add(END.t.mul(0.09))).sub(0.5))).mul(k), hiss = hash(floor(p.y.mul(190)).add(floor(p.x.mul(38)).mul(311)).add(floor(END.t.mul(20)).mul(7)));
    c.mulAssign(roll.mul(0.35).oneMinus()); c.addAssign(step(0.93, hiss).mul(roll).mul(0.28));
    c.mulAssign(k.mul(-0.45).add(1).mul(smoothstep(0.14, 0.0, v)));
    // The machine: a cassette behind a little window, and one key.
    const up = smoothstep(0, 1, on), q = p.sub(vec2(0, mix(float(-1.55), float(-0.3), up))).div(1.3).toVar(), lit = END.light;
    const shell = box(q, 0.56, 0.36, 0.035), ink = paint(0.35), hue2 = paint(0.7);
    const body = vec3(0.055, 0.056, 0.064).mul(q.y.mul(0.9).add(1.15)).add(vec3(0.16).mul(smoothstep(-0.012, -0.002, shell))).toVar();
    c.mulAssign(mix(float(1), smoothstep(-0.02, 0.16, shell).mul(0.6).add(0.4), up));
    const label = box(q.sub(vec2(0, 0.06)), 0.5, 0.24, 0.025); over(body, vec3(0.8, 0.76, 0.66).mul(0.8), fill(label));
    over(body, ink.mul(0.65).add(0.05), fill(label.max(abs(q.y.add(0.02)).sub(0.11)))); over(body, hue2.mul(0.65).add(0.05), fill(label.max(abs(q.y.add(0.145)).sub(0.022))));
    for (const y of [0.245, 0.19]) over(body, vec3(0.25, 0.25, 0.35), fill(label.add(0.05).max(abs(q.y.sub(y)).sub(0.0016))).mul(0.7));
    const win = box(q.sub(vec2(0, -0.02)), 0.315, 0.088, 0.085); over(body, vec3(0.03, 0.03, 0.035), fill(win.sub(0.012)));
    const inner = vec3(0.012).toVar();
    [[-0.2, 0.135, -0.05], [0.2, 0.08, 0.05]].forEach(([x, pack, more]) => {
      const h = q.sub(vec2(x, -0.02)), r = length(h), wound = END.reel.mul(0.02).clamp(0, 1).mul(more).add(pack);
      over(inner, vec3(0.13, 0.065, 0.035).mul(sin(r.mul(420)).mul(0.12).add(1)).mul(pow(abs(cos(atan(h.y, h.x))), 6).mul(1.3).add(0.6)), fill(r.sub(wound)));
      const a = atan(h.y, h.x).add(END.reel), tooth = abs(fract(a.div(TAU).mul(6)).sub(0.5)), hub = r.sub(0.062); over(inner, vec3(0.82, 0.8, 0.76), fill(hub));
      over(inner, vec3(0.02), fill(max(r.sub(0.046), select(tooth.greaterThan(0.36).and(r.greaterThan(0.028)), float(1), float(-1)))));
    });
    over(body, inner, fill(win)); body.addAssign(fill(win).mul(smoothstep(0.03, 0, abs(q.x.add(q.y).add(0.14)).sub(0.03))).mul(0.05));
    for (const [x, y] of [[-0.52, 0.32], [0.52, 0.32], [-0.52, -0.32], [0.52, -0.32]]) over(body, vec3(0.015), fill(length(q.sub(vec2(x, y))).sub(0.013)));
    over(c, body.mul(lit), fill(shell).mul(up));
    // The key: down while it plays, up with a clunk on the last note.
    const kq = q.sub(vec2(0.76, -0.24)), rise = END.key.mul(0.075), kd = box(kq.sub(vec2(0, rise)), 0.1, 0.1, 0.018), side = box(kq.sub(vec2(0, rise.mul(0.5).sub(0.012))), 0.1, 0.13, 0.018);
    over(c, vec3(0.012), fill(box(kq.sub(vec2(0, -0.004)), 0.118, 0.13, 0.024)).mul(up)); over(c, vec3(0.09).mul(lit), fill(side).mul(up)); over(c, mix(vec3(0.2), vec3(0.62, 0.6, 0.56), END.key).mul(kq.y.mul(1.3).add(0.95)).mul(lit), fill(kd).mul(up));
    const tq = kq.sub(vec2(-0.008, rise)), tri = max(abs(tq.y).mul(0.866).add(tq.x.mul(0.5)).sub(0.022), tq.x.negate().sub(0.032)); over(c, mix(vec3(0.25, 1.0, 0.4), vec3(0.05), END.key).mul(lit), fill(tri).mul(up));
  });
});

export interface CurtainState { s: number; dt: number; bow: number; aspect: number; beat: number; beatLen: number; notes: number; energy: number }
/** Moves an ending along. */
export class Curtain {
  /** Set when the outro is planned; null leaves it to the older endings. */
  name: CurtainName | null = null;
  private wax = Array.from({ length: NB }, () => ({ x: 0, y: -0.62, r: 0.05, heat: 0, vy: 0, ph: Math.random() * 6 }));
  private heard = 0; private next = 0; private reel = 0;
  starts(bow: number) { return this.name ? bow - LEAD[this.name] : Infinity; }
  ends(bow: number) { return this.name ? bow + AFTER[this.name] : Infinity; }
  /** The show underneath can't be seen. */
  get covers() { return (this.name === 'lava' || this.name === 'llama') && END.on.value > 0.98; }
  update(n: CurtainState) {
    const name = this.name, left = n.bow - n.s, on = !!name && left < LEAD[name] && name !== 'ball';
    if (!on) { END.on.value = 0; END.kind.value = -1; this.heard = n.notes; return; }
    if (END.on.value === 0) { this.wax.forEach((b, i) => { b.y = i < 5 ? -0.38 + i * 0.2 : -0.62; b.x = Math.sin(i * 2.4) * 0.11; b.heat = i < 5 ? 0.95 - i * 0.12 : 0; b.r = i < 5 ? 0.095 - i * 0.012 : 0.06; b.vy = 0; }); this.reel = 0; this.heard = n.notes; for (const k of ['pa', 'pb', 'pc', 'pd']) P[k].value.copy(LOOM[k].value); const L = LAMPS[Math.floor(n.bow * 7) % LAMPS.length]; END.wax.value.copy(L[0]); END.water.value.copy(L[1]); }
    const u = (a: number, b: number) => Math.min(1, Math.max(0, (a - left) / (a - b))), ease = (x: number) => x * x * (3 - 2 * x), v = -left, E = END;
    E.kind.value = CURTAINS.indexOf(name); E.left.value = left; E.t.value += n.dt; E.aspect.value = n.aspect; E.light.value = 1;
    E.on.value = Math.max(0.002, ease(u(LEAD[name], LEAD[name] - (name === 'tape' ? 2 : 1.6))));
    if (name === 'lava') {
      // The switch is on the note; the bulb's heat takes longer to go.
      E.light.value = left > 0 ? 1 : (0.3 * Math.exp(-v / 0.12) + 0.42 * Math.exp(-v / 1.3)) * Math.max(0, 1 - v / 4.8);
      // (And a slow one of its own now and then, so it is never still.)
      if (n.notes !== this.heard || (left > 0 && n.s > this.next + 1.6)) {
        this.heard = n.notes;
        // A note: the coolest blob goes up again.
        const b = this.wax.reduce((a, b) => (b.y - b.heat < a.y - a.heat ? b : a));
        if (b.y < -0.35 && n.s > this.next) { this.next = n.s + 0.4; b.heat = 1; b.x = (Math.random() - 0.5) * 0.26; b.y = -0.46; b.vy = 0.1; b.r = 0.055 + Math.random() * 0.055; }
      }
      this.wax.forEach((b, i) => {
        b.heat = Math.max(0, b.heat - n.dt * (left > 0 ? 0.075 + Math.max(0, b.y) * 0.11 : 0.5));
        b.vy += ((b.heat - 0.42) * (left > 0 ? 0.42 : 0.3) - b.vy) * (1 - Math.exp(-n.dt / 0.7));
        b.y = Math.max(-0.6, Math.min(0.6 - b.r, b.y + b.vy * n.dt)); if (b.y < -0.55) b.vy = Math.max(0, b.vy);
        const w = 0.22 - (b.y + 0.52) * 0.09 - b.r; b.x += Math.sin(E.t.value * 0.5 + b.ph) * n.dt * 0.02; b.x = Math.max(-w, Math.min(w, b.x));
        E.blobs.array[i].set(b.x, b.y, b.r * (1 + 0.05 * Math.sin(E.t.value * 1.3 + b.ph)), b.heat);
      });
    } else if (name === 'burn') {
      const jam = u(3.6, 2.9);
      E.slip.value = left > 3.6 ? Math.max(0, Math.sin(n.s * 9)) * 0.004 : left > 2.9 ? (jam * 2.4 * (1 - jam * 0.45)) % 1 : 0.32;
      E.melt.value = left > 2.9 ? 0 : 0.05 + 2.55 * u(2.9, 0) ** 2.1; // (all white as the last note sounds)
      if (left < 0) E.melt.value = 3.2;
      E.light.value = v > 2.2 ? Math.max(0, 1 - (v - 2.2) / 0.8) : 1;
    } else if (name === 'llama') {
      // A step to a beat (two, if the song is so slow that they would be too long), each as long as the ground it covers.
      const way = 2 * n.aspect + 0.75, go = way / (13 - 2.6) * n.beatLen / 1.28 / 2, twice = go > 0.13 ? 2 : 1;
      E.step.value = n.beat * twice; E.sway.value = go / twice;
      E.walk.value = -n.aspect - 0.3 + way * u(13, 2.6);
      const shut = ease(u(6.5, 1)), open = 2.6 * (1 - shut) + 0.36 * shut;
      E.iris.value = v < 1.5 ? open : 0.36 * Math.max(-0.2, 1 - ((v - 1.5) / 0.35) ** 2);
      E.poke.value = v < 0 ? ease(u(0.14, 0)) * 0.6 : Math.min(1, 0.6 + v / 0.12) * (1 + 0.12 * Math.exp(-v / 0.12) * Math.sin(v * 26)) * (v > 1.3 ? Math.max(0, 1 - (v - 1.3) / 0.25) : 1);
    } else if (name === 'tape') {
      E.drag.value = left > 0 ? u(7, 0) ** 1.6 : 1;
      this.reel += n.dt * 3.4 * (left > 0 ? 1 - 0.93 * u(6.5, 0) ** 1.5 : 0); E.reel.value = this.reel;
      E.key.value = v < 0 ? 0 : 1 + Math.exp(-v / 0.09) * Math.sin(v * 40) * 0.35;
      E.light.value = v < 0 ? 1 : Math.max(0, 1 - Math.max(0, v - 0.9) / 1.1);
    }
  }
}
