// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The Loom: video feedback, thread by thread. Each step, the last picture comes back moved by a little
// map of velocities, faded and turned a touch in hue, and the brightest of the live picture is woven in
// on top. That one trick is behind half the great visualisers (draw, warp, repeat, until a scribble
// becomes a world). What ours adds:
//   - it knows the song's future, so a build-up can fall into the centre and arrive exactly on the drop;
//   - trails hang in the room: turn your head and they stay where they were drawn;
//   - it runs at a fixed 60 steps a second, so it looks the same on any screen (each resample blurs a
//     little, so more steps would mean a softer picture).
//
//   FIELD    240 x 135: velocity (xy) and extra fading (w), from one of eight formulas
//   WEAVE    the history, moved, faded, recoloured, with new light laid over it (two targets, swapped)
//   compose  live picture + history, in the final grade (fx.ts)
//
// p is the picture from its centre, y up, -1..1 top to bottom; speeds are p a second.

import { RenderTarget, Vector2, Vector3, Vector4, Matrix3, Matrix4, HalfFloatType, QuadMesh, NodeMaterial, RendererUtils, TempNode, NodeUpdateType } from 'three/webgpu';
import { Fn, If, float, smoothstep, length, vec2, vec3, vec4, select, clamp, uv, screenUV, texture, passTexture, max, min, cos, sin, exp, pow, atan, log, dot, cross, mix, nodeObject, abs, fract, convertToTexture, uniform } from 'three/tsl';
import { QUALITY } from './quality';

/**
 * Keeps a pixel finite. One bad pixel (an overflow to infinity, then infinity times zero) is NaN,
 * and on WebGPU a NaN in a feedback buffer survives every frame after: it sat in the middle of the
 * screen as a magenta blob, zoomed and turned into a star by the feedback itself.
 */
export const clean = (c) => select(c.x.add(c.y).add(c.z).lessThan(3.0e4), clamp(c, 0.0, 1.0e4), vec3(0.0));

/** The ways the trails can move. 'flight' is only the zoom and spin, which every field has as well. */
export const FIELDS = ['flight', 'ripple', 'petals', 'whirlpools', 'silk', 'taffy', 'cells', 'two poles'] as const;

/** How a scene weaves its trails. */
export interface Weave {
  /** Index into FIELDS. */
  field: number;
  /** How hard that field pulls (1 = as designed). */
  amp: number;
  /** How many petals, or how many cells: a small whole number. */
  n: number;
  /** Everything also pours out (+) or in (-), and turns: a second. */
  zoom: number; spin: number;
  /** How long a trail lasts, seconds (0 = no trails). */
  tau: number;
  /** Hue drift, turns a second. */
  hue: number;
  /** Only light brighter than this is woven in, so a wash of colour never turns the trails to mud. */
  ink: number;
  /** How far the live picture steps back to let the trails show, 0..1. */
  veil: number;
  /** 0 the trails keep their own colours, 1 they are painted by age through the scene's palette. */
  map: number;
}
export const NO_WEAVE: Weave = { field: 0, amp: 0, n: 5, zoom: 0, spin: 0, tau: 0, hue: 0, ink: 0, veil: 0, map: 0 };

/** The step, seconds. */
const H = 1 / 60;

/** What the show sets each frame (FxDirector.updateLoom); the passes read it. */
export const LOOM = {
  /** Time owed to the fixed step, and whether anything is showing at all. */
  owed: 0, on: false, clear: false,
  /** Seconds until the drop we are falling into (0 = not falling), and how hard. */
  left: 0, pull: 0,
  tanV: 1, aspect: 16 / 9,
  w0: uniform(new Vector4()), w1: uniform(new Vector4()),
  zoom: uniform(0), spin: uniform(0), n: uniform(5), t: uniform(0), ripple: uniform(0), phi: uniform(0), bass: uniform(0),
  tau: uniform(0), tauNow: uniform(0), hue: uniform(0), ink: uniform(0), veil: uniform(0), map: uniform(0), fall: uniform(0), seed: uniform(0),
  /** How much of the live picture is woven in: nothing during a flash, or the flash would hang in the trails. */
  feed: uniform(1),
  amount: uniform(0), edge: uniform(0), span: uniform(0.9), phase: uniform(0),
  pa: uniform(new Vector3(0.5, 0.5, 0.5)), pb: uniform(new Vector3(0.5, 0.5, 0.5)), pc: uniform(new Vector3(1, 1, 1)), pd: uniform(new Vector3(0, 0.33, 0.67)),
};

const U = { aspect: uniform(16 / 9), scale: uniform(1), turn: uniform(0), tan: uniform(1), tanH: uniform(1), M: uniform(new Matrix3()), rest: uniform(0) };

const perp = (v) => vec2(v.y.negate(), v.x);
const toP = (u) => vec2(u.x.sub(0.5).mul(2).mul(U.aspect), float(0.5).sub(u.y).mul(2));
const toUV = (p) => vec2(p.x.div(U.aspect), p.y.negate()).mul(0.5).add(0.5);
const paint = (t) => max(LOOM.pa.add(LOOM.pb.mul(cos(LOOM.pc.mul(t).add(LOOM.pd).mul(6.28318)))), 0.0);

/** Where a point of the picture sat when the history was written (the camera only turns), and whether it was in view. */
const reproject = (p) => {
  const v = U.M.mul(vec3(p.mul(U.tan), -1.0));
  const ahead = v.z.lessThan(-0.05);
  return { p: v.xy.div(max(v.z.negate(), 0.05)).div(U.tanH), ok: select(ahead, float(1), float(0)) };
};

const fieldNode = Fn(() => {
  const p = toP(uv()).toVar();
  const r = max(length(p), 0.05).toVar(), a = atan(p.y, p.x).toVar();
  const er = p.div(r), ea = perp(er);
  const t = LOOM.t;
  const v = p.mul(LOOM.zoom).add(perp(p).mul(LOOM.spin)).toVar();
  // Ripple: trails bunch into rings that swell on the kick.
  If(LOOM.w0.y.greaterThan(0.001), () => { v.addAssign(er.mul(sin(r.mul(9.0).sub(t.mul(5.0))).mul(LOOM.ripple.mul(0.5).add(0.16))).mul(LOOM.w0.y)); });
  // Petals: in and out by turns round the clock, on a slow spiral.
  If(LOOM.w0.z.greaterThan(0.001), () => {
    const k = a.mul(LOOM.n).add(log(r.add(0.1)).mul(2.0)).add(t.mul(0.5));
    v.addAssign(er.mul(cos(k)).add(ea.mul(sin(k))).mul(0.42).mul(smoothstep(0.0, 0.35, r)).mul(LOOM.w0.z));
  });
  // Whirlpools: stirred cream. Four wander about, turning opposite ways, and the bass stirs them.
  If(LOOM.w0.w.greaterThan(0.001), () => {
    for (let i = 0; i < 4; i++) {
      const c = vec2(cos(t.mul(0.13 + i * 0.05).add(i * 1.7)).mul(0.55 + i * 0.22), sin(t.mul(0.17 - i * 0.03).add(i * 2.6)).mul(0.6));
      const o = p.sub(c);
      v.addAssign(perp(o).div(dot(o, o).add(0.09)).mul((i % 2 ? -1 : 1) * 0.3).mul(LOOM.bass.add(0.4)).mul(LOOM.w0.w));
    }
  });
  // Silk: the curl of a smooth hill, so it never piles up anywhere: smoke in a still room.
  If(LOOM.w1.x.greaterThan(0.001), () => {
    const waves = [[1.9, 1.1, 0.31, 0.24], [-1.3, 2.4, -0.23, 0.2], [3.7, -2.2, 0.41, 0.13], [-2.9, -4.1, 0.37, 0.1]];
    for (const [kx, ky, w, amp] of waves) {
      const c = cos(p.x.mul(kx).add(p.y.mul(ky)).add(t.mul(w)).add(kx)).mul(amp);
      v.addAssign(vec2(c.mul(-ky), c.mul(kx)).mul(LOOM.w1.x).mul(0.6));
    }
  });
  // Taffy: pulled out one way, squeezed the other; the pull changes direction on the snare.
  If(LOOM.w1.y.greaterThan(0.001), () => {
    const c = cos(LOOM.phi.mul(2)), s = sin(LOOM.phi.mul(2));
    v.addAssign(vec2(p.x.mul(c).add(p.y.mul(s)), p.x.mul(s).sub(p.y.mul(c))).mul(0.55).mul(LOOM.w1.y));
  });
  // Cells: a grid of eyes, each turning against its neighbours.
  If(LOOM.w1.z.greaterThan(0.001), () => {
    const k = LOOM.n;
    v.addAssign(vec2(sin(p.y.mul(k).add(t.mul(0.2))).negate(), sin(p.x.mul(k).sub(t.mul(0.15)))).mul(0.38).mul(LOOM.w1.z));
  });
  // Two poles: everything pours out of one point and spirals into another.
  If(LOOM.w1.w.greaterThan(0.001), () => {
    const b = float(0.95), re = p.x.mul(p.x).sub(p.y.mul(p.y)).sub(b.mul(b)), im = p.x.mul(p.y).mul(2);
    const ca = cos(LOOM.phi), sa = sin(LOOM.phi);
    const w = vec2(re.mul(ca).sub(im.mul(sa)), re.mul(sa).add(im.mul(ca))).mul(0.45);
    v.addAssign(w.mul(min(float(1), float(1.4).div(max(length(w), 0.01)))).mul(LOOM.w1.w));
  });
  v.mulAssign(min(float(1), float(3).div(max(length(v), 0.01))));
  // Where trails are sucked in they pile up into noise, so they fade faster there.
  return vec4(v, 0, max(LOOM.zoom.negate(), 0.0).mul(1.2));
});

const _size = new Vector2(), _m = new Matrix4();
const _quad = new QuadMesh();
let _state;

class LoomNode extends TempNode {
  static get type() { return 'LoomNode'; }

  /** @param live the picture so far (a texture node). @param mask 0..1 per pixel: where trails may show. */
  constructor(live, camera, mask) {
    super('vec4');
    this.live = live; this.camera = camera; this.mask = mask;
    const rt = (w, h) => new RenderTarget(w, h, { depthBuffer: false, type: HalfFloatType });
    this._field = rt(240, 135); this._new = rt(1, 1); this._old = rt(1, 1);
    this._history = passTexture(this, this._new.texture); // what the grade reads
    this._past = texture(this._old.texture);              // what the weave reads
    this._fieldTex = texture(this._field.texture);
    this._rot = new Matrix3(); this._tan = 1; this._seen = false; this._wasOn = false;
    this.updateBeforeType = NodeUpdateType.FRAME;
  }

  getTextureNode() { return this._history; }

  /** Point the shaders from now's camera back to the one the history was written with. */
  _aim(now) {
    const e = this._seen ? this._rot.clone().transpose().multiply(now) : new Matrix3();
    U.M.value.copy(e); U.tan.value = LOOM.tanV; U.tanH.value = this._seen ? this._tan : LOOM.tanV;
  }

  updateBefore(frame) {
    const { renderer } = frame;
    if (!LOOM.on) { this._wasOn = false; this._seen = false; LOOM.owed = 0; return; }
    if (LOOM.clear || !this._wasOn) { this._seen = false; LOOM.clear = false; }
    this._wasOn = true;
    let steps = Math.floor(LOOM.owed / H + 1e-4);
    LOOM.owed -= steps * H;
    if (!this._seen) steps = Math.max(1, steps);
    steps = Math.min(steps, 3);
    U.aspect.value = LOOM.aspect;
    const now = new Matrix3().setFromMatrix4(_m.extractRotation(this.camera.matrixWorld));
    this._aim(now);
    if (steps) {
      _state = RendererUtils.resetRendererState(renderer, _state);
      _quad.material = this._fieldMat; _quad.name = 'Loom field';
      renderer.setRenderTarget(this._field); _quad.render(renderer);
      // The history has a size of its own, and either target may still be the old size: sampling by
      // proportion, the trails carry straight over when the governor changes the resolution.
      renderer.getDrawingBufferSize(_size);
      const k = QUALITY.level >= 3 ? 1 : QUALITY.level === 2 ? 0.75 : 0.5;
      const w = Math.max(1, Math.round(_size.x * k)), h = Math.max(1, Math.round(_size.y * k));
      _quad.material = this._weaveMat; _quad.name = 'Loom weave';
      for (let i = 0; i < steps; i++) {
        // Falling into the drop: a pull that grows as the time left shrinks, so wherever a trail began
        // it reaches the centre exactly then (over a step, this scale is exact).
        const left = LOOM.left - i * H;
        const f = LOOM.pull > 0 && left > 0;
        U.scale.value = f ? Math.max(0.55, Math.max(0, (left - H) / left) ** (1.5 * LOOM.pull)) : 1;
        U.turn.value = f ? Math.min(1.2, 0.3 * LOOM.pull / Math.max(left, 0.05)) * H : 0;
        LOOM.tauNow.value = this._seen ? LOOM.tau.value : 0;
        const t = this._old; this._old = this._new; this._new = t;
        this._new.setSize(w, h);
        this._past.value = this._old.texture;
        renderer.setRenderTarget(this._new); _quad.render(renderer);
        this._rot.copy(now); this._tan = LOOM.tanV; this._seen = true;
        this._aim(now);
        LOOM.seed.value = 0;
      }
      this._history.value = this._new.texture;
      RendererUtils.restoreRendererState(renderer, _state);
    }
    U.rest.value = LOOM.owed;
  }

  setup(builder) {
    const live = this.live, past = this._past, field = this._fieldTex;
    if (!this._fieldMat) {
      const f = this._fieldMat = new NodeMaterial(); f.name = 'Loom field'; f.fragmentNode = fieldNode();
      const m = this._weaveMat = new NodeMaterial(); m.name = 'Loom weave';
      m.fragmentNode = Fn(() => {
        const u0 = uv(), p = toP(u0).toVar();
        const f = field.sample(u0).toVar();
        // Half a step back, look again: rings stay round.
        const mid = field.sample(clamp(toUV(p.sub(f.xy.mul(H * 0.5))), 0, 1)).xy;
        const c = cos(U.turn), s = sin(U.turn);
        const q = p.sub(mid.mul(H));
        const from = vec2(q.x.mul(c).add(q.y.mul(s)), q.y.mul(c).sub(q.x.mul(s))).div(U.scale);
        const was = reproject(from);
        const uh = toUV(was.p).toVar();
        // Off the edge: mirrored, so nothing drags black in, or fading out where trails fall inwards
        // (mirrored, those would hang a ghost frame round the picture).
        const over = abs(uh.sub(0.5)).sub(0.48).mul(25);
        const inside = clamp(max(over.x, over.y), 0, 1).oneMinus();
        const um = abs(fract(uh.mul(0.5)).mul(2).sub(1)).oneMinus();
        const old = past.sample(um);
        const alive = select(LOOM.tauNow.greaterThan(0.01), exp(float(-H).mul(float(1).div(max(LOOM.tauNow, 0.01)).add(f.w))), float(0)).mul(was.ok).mul(mix(float(1), inside, LOOM.edge)).mul(this.mask)
          // The middle never fills: wound round and round, every trail ended there in one bright blob.
          .mul(exp(exp(dot(p, p).mul(-9)).mul(-7 * H)));
        const o = max(clean(old.rgb).mul(alive).sub(0.04 * H), 0.0).toVar();
        // A true turn of hue about the grey axis: the channels are never averaged, so no pastel wash.
        const h = LOOM.hue.mul(6.28318 * H), k = vec3(0.57735);
        o.assign(max(o.mul(cos(h)).add(cross(k, o).mul(sin(h))).add(k.mul(dot(k, o)).mul(cos(h).oneMinus())), 0.0));
        const heat = clamp(old.a, 0, 4).mul(alive);
        const n = clean(live.sample(u0).rgb).toVar();
        const lum = max(max(n.r, n.g), n.b).toVar();
        // Only what stands out from its surroundings is ink: a line, a spark, an edge. A wash of colour gives
        // nothing, so the trails never turn to mud. (Four looks round about, a hundredth of the height away.)
        const o1 = vec2(0.012, 0.007), o2 = vec2(-0.007, 0.012), sq = vec2(float(1).div(U.aspect), 1);
        const peak = (c) => max(max(c.r, c.g), c.b);
        const round = peak(live.sample(u0.add(o1.mul(sq))).rgb).add(peak(live.sample(u0.sub(o1.mul(sq))).rgb)).add(peak(live.sample(u0.add(o2.mul(sq))).rgb)).add(peak(live.sample(u0.sub(o2.mul(sq))).rgb)).div(4);
        const stands = smoothstep(0.02, 0.16, lum.sub(clamp(round, 0, 8)));
        // In a fall, only the rim is fed: the middle empties.
        const r = length(p);
        n.mulAssign(mix(float(1), stands, smoothstep(0.0, 0.1, LOOM.ink)));
        n.mulAssign(smoothstep(LOOM.ink.mul(0.6), LOOM.ink.mul(1.4).add(0.001), lum).mul(mix(float(1), smoothstep(0.35, 0.95, r), LOOM.fall)).mul(LOOM.feed).mul(this.mask));
        const ray = pow(cos(atan(p.y, p.x).mul(LOOM.n)).abs(), 10), star = exp(r.mul(r).div(ray.mul(0.012).add(0.0004)).negate()).mul(LOOM.seed);
        n.addAssign(mix(vec3(1), paint(r.mul(6).add(LOOM.phase)), 0.8).mul(star).mul(2.2));
        return vec4(min(max(o, n), 8.0), max(heat, max(max(n.r, n.g), n.b)));
      })();
    }
    const props = builder.getNodeProperties(this);
    props.live = live; // (so the live picture is drawn before this)
    return this._history;
  }

  dispose() {
    super.dispose();
    for (const t of [this._field, this._new, this._old]) t.dispose();
    this._fieldMat?.dispose(); this._weaveMat?.dispose();
  }
}

/** The live picture with its trails, as a colour: `at(uv)`, wherever you ask; `heat(uv)` is how bright it was there, fading. `mask`: where trails may show, 0..1 per pixel. */
export function loom(node, camera, mask) {
  const live = convertToTexture(node);
  const n = nodeObject(new LoomNode(live, camera, mask));
  const history = n.getTextureNode();
  const at = Fn(([u]) => {
    const now = clean(live.sample(u).level(0).rgb).toVar();
    If(LOOM.amount.greaterThan(0.001), () => {
      // Between steps the trails carry on moving by the time left over, and by however far you turned.
      const p = toP(u);
      const was = reproject(p.sub(n._fieldTex.sample(u).level(0).xy.mul(U.rest)));
      const h = history.sample(clamp(toUV(was.p), 0, 1)).level(0);
      const a = clamp(h.a, 0, 2);
      const mapped = paint(a.mul(LOOM.span).add(LOOM.phase)).mul(pow(a, 1.4)).mul(1.3);
      const k = LOOM.amount.mul(mask);
      now.assign(max(now.mul(float(1).sub(LOOM.veil.mul(k))), mix(clean(h.rgb), mapped, LOOM.map).mul(k)));
    });
    return now;
  });
  const heat = Fn(([u]) => clamp(history.sample(clamp(toUV(reproject(toP(u)).p), 0, 1)).level(0).a, 0, 2).mul(LOOM.amount).mul(mask));
  return { at, heat };
}
