// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Two scenes in one picture: one of the Minterator's elements can be given a side of its own, and this says where
// the border runs. The big shader (shaders.ts) draws each scene only on its own side, and the inks (inks.ts) dress
// the border, so both have to ask the same question. `aside(p)` is 1 where the other scene shows.
//
//   1  burning line   an oscilloscope's line burns holes that open, glow at the edge, and heal over
//   2  swap           a swirl of light and shadow, which steps round one notch on every kick

import { Vector4 } from 'three/webgpu';
import { Fn, If, Loop, abs, atan, float, length, log, max, min, screenUV, sin, smoothstep, uniform, uniformArray, vec2 } from 'three/tsl';
import { softSharp } from './noise';

const NT = 12;
export const SIDE = {
  kind: uniform(0), other: uniform(-1), on: uniform(0), aspect: uniform(16 / 9), t: uniform(0), turn: uniform(0), arms: uniform(2), age: uniform(0),
  /** The line as it was, a fifth of a second apart: how far it swings with the bass, the tune and the drums; and where it had got to. */
  line: uniformArray(Array.from({ length: NT }, () => new Vector4(0, 0, 0, 0))),
};
export const STEP = 0.2, LINES = NT;
/** The oscilloscope's line: how high at `x`, for one moment's levels. */
export const lineAt = (x: any, v: any) => sin(x.mul(1.9).add(v.w)).mul(v.x).add(sin(x.mul(6.3).sub(v.w.mul(1.7))).mul(v.y)).add(sin(x.mul(23).add(v.w.mul(4.1))).mul(v.z));
/** Below 0 where the other scene shows; about as far from the border as it says. */
export const border = Fn(([p]: any) => {
  const d = float(9).toVar();
  If(SIDE.kind.lessThan(1.5), () => {
    const n = softSharp(p.mul(0.55).add(vec2(0, SIDE.t.mul(0.01)))).r.sub(0.5).mul(0.2).add(softSharp(p.mul(2.1)).g.sub(0.5).mul(0.07));
    Loop(NT, ({ i }) => {
      const age = float(i).add(SIDE.age).mul(STEP), open = smoothstep(0, 0.5, age).mul(smoothstep(NT * STEP, 0.7, age)).mul(0.24).sub(0.03);
      d.assign(min(d, abs(p.y.sub(lineAt(p.x, SIDE.line.element(i)))).mul(0.8).sub(open).add(n)));
    });
  }).Else(() => {
    const r = length(p), a = atan(p.y, p.x).add(log(max(r, 0.02)).mul(1.1)).add(SIDE.turn);
    d.assign(sin(a.mul(SIDE.arms)).mul(r).div(SIDE.arms));
  });
  return d;
});
/** For the big shader, which knows only where on the screen it is. */
export const aside = Fn(() => {
  const m = float(0).toVar();
  If(SIDE.kind.greaterThan(0.5), () => { m.assign(smoothstep(0.006, -0.006, border(vec2(screenUV.x.sub(0.5).mul(2).mul(SIDE.aspect), float(0.5).sub(screenUV.y).mul(2)))).mul(SIDE.on)); });
  return m;
});
