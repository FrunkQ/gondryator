// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// What solid things are made of. Seven skins, in one shader, so that a handful of them can be thrown about together:
//
//   gloss      painted and polished, under one high lamp        plasma    colours that swim through it
//   mirror     everything round it, bent in its faces           contours  a dark thing with bright lines climbing it
//   glass      the same seen through it, with a soap film       window    a hole cut in the world, with stars behind it
//   lava       black rock, and cracks that glare on the kick
//
// The mirror and the glass show the real place: `Around` keeps a small picture of it in all six directions, one of them
// drawn afresh each frame, and only while something is there to show it.
import * as THREE from 'three/webgpu';
import {
  Fn, If, cubeTexture, uniform, cameraPosition, positionWorld, vec3, float, mix, max, min, abs, exp, pow, dot, sin, cos, floor, fract, length, normalize, reflect, refract, smoothstep, step, fwidth,
} from 'three/tsl';
import { U } from '../../src/render/shaders';

export const SKINS = ['gloss', 'mirror', 'glass', 'plasma', 'contours', 'window', 'lava'] as const;
/** How often each turns up (one in so many is plain). */
const DEAL = [1, 3, 0, 2, 4, 1, 5, 3, 6, 2, 1, 4];
/** A skin for thing `i`: never the same for neighbours. */
const HELD = (globalThis as any).process?.env.SKIN; // (SKIN=1 puts everything in a mirror, and so on, for trying one out)
export const deal = (i: number) => HELD ? Number(HELD) : DEAL[((i % DEAL.length) + DEAL.length) % DEAL.length];
const SIDE = 192;
const LAMP = vec3(0.35, 0.82, 0.45);

/** The place all round, as a mirror at the middle of it would see it. */
export class Around {
  private things = new THREE.CubeRenderTarget(SIDE, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
  private sky = new THREE.CubeRenderTarget(SIDE, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
  // (Each side is drawn flat, just as the eyes are, so that no shader has to be built twice; then copied to its place.)
  private flat = [new THREE.RenderTarget(SIDE, SIDE, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true }), new THREE.RenderTarget(SIDE, SIDE, { type: THREE.HalfFloatType, depthBuffer: false })]; private at = new THREE.Vector3(); private ready = false;
  private cams: THREE.PerspectiveCamera[]; private face = 0;
  /** What wears a mirror or glass: left out of the picture (a texture can't be read while it is drawn). */
  readonly worn: THREE.Object3D[] = [];
  /** The kick, for what glares on it. */
  readonly kick = uniform(0);
  constructor() {
    const c = new THREE.CubeCamera(0.1, 1000, this.things); c.coordinateSystem = THREE.WebGPUCoordinateSystem; c.updateCoordinateSystem(); c.updateMatrixWorld(true); this.cams = c.children as THREE.PerspectiveCamera[];
    for (const x of this.cams) { x.coordinateSystem = THREE.WebGPUCoordinateSystem; x.updateProjectionMatrix(); }
  }
  /** The light that comes from direction `d`. */
  light(d: any) { const a = cubeTexture(this.things.texture, d).level(0), b = cubeTexture(this.sky.texture, d).level(0); return a.rgb.add(b.rgb.mul(a.a.clamp(0, 1).oneMinus())).min(5); }
  /** One more of its six sides (`all`: every one). */
  draw(renderer: any, scene: THREE.Object3D, sky: THREE.Object3D, all: boolean) {
    if (!this.ready) { this.ready = true; renderer.initRenderTarget(this.things); renderer.initRenderTarget(this.sky); }
    const was = this.worn.map(m => m.visible); for (const m of this.worn) m.visible = false;
    for (let n = all ? 6 : 1; n > 0; n--) { const f = this.face = (this.face + 1) % 6, c = this.cams[f]; this.at.z = f;
      [[this.things, scene], [this.sky, sky]].forEach(([to, what], i) => { renderer.setRenderTarget(this.flat[i]); renderer.render(what, c); renderer.copyTextureToTexture(this.flat[i].texture, to.texture, null, this.at); });
    }
    renderer.setRenderTarget(null); this.worn.forEach((m, i) => { m.visible = was[i]; });
  }
  get wanted() { return this.worn.some(m => m.visible); }
}
export const AROUND = new Around();

const film = (x: any) => cos(vec3(0, 2.1, 4.2).add(x.mul(6.283))).mul(0.5).add(0.5);

/**
 * The light from a solid thing's surface. `kind`: which of SKINS; `n`: its face's direction; `p`: where on the thing, about
 * -1 to 1; `tint`: its colour, as bright as its note; `round`: the way out from its middle.
 */
export const skin = Fn(([kind, n, p, tint, round]: any) => {
  const v = normalize(cameraPosition.sub(positionWorld)).toVar(), N = normalize(n).toVar(), t = U.showTime, loud = max(max(tint.x, tint.y), max(tint.z, 0.001)).toVar(), c = tint.div(loud).toVar(), out = vec3(0).toVar();
  const edge = pow(abs(dot(N, v)).oneMinus().clamp(0, 1), 3).toVar(), lit = dot(N, LAMP).mul(0.5).add(0.5).toVar(), shine = pow(max(dot(N, normalize(v.add(LAMP))), 0), 50).toVar(), on = loud.min(2).toVar();
  // (Each face bulges a little, so that it shows a piece of the place and not one flat colour.)
  const B = normalize(N.add(round.sub(N.mul(dot(round, N))).mul(0.38))).toVar();
  If(kind.lessThan(0.5), () => { out.assign(tint.mul(lit.mul(lit).mul(0.85).add(0.06).add(edge.mul(0.8)).add(shine.mul(1.6)))); })
    .ElseIf(kind.lessThan(1.5), () => {
      // (The place is dark, and a mirror in the dark is black: so it also sees a pale line all along the horizon and a soft light overhead.)
      const d = reflect(v.negate(), B).toVar(), room = mix(vec3(0.75, 0.85, 1), c, 0.35).mul(exp(abs(d.y.sub(0.04)).mul(-11)).mul(0.5).add(smoothstep(0.25, 1, d.y).mul(0.2))).mul(on.mul(0.4).add(0.6));
      out.assign(AROUND.light(d).mul(mix(vec3(1.7), c.mul(1.7), 0.18)).add(room).add(c.mul(edge.mul(0.3).add(0.012))).add(shine.mul(0.9)));
    })
    .ElseIf(kind.lessThan(2.5), () => {
      out.assign(AROUND.light(refract(v.negate(), B, 0.7)).mul(mix(vec3(1.3), c, 0.2)).add(AROUND.light(reflect(v.negate(), B)).mul(edge.mul(0.8).add(0.1))).add(film(edge.mul(1.6).add(p.y.mul(0.35)).add(sin(p.x.mul(3).add(t)).mul(0.1))).mul(edge.mul(0.9).add(0.05)).mul(on.mul(0.5).add(0.5))).add(shine));
    })
    .ElseIf(kind.lessThan(3.5), () => {
      const s = sin(p.x.mul(4.3).add(t.mul(1.1))).add(sin(p.y.mul(5.1).sub(t.mul(1.4)))).add(sin(p.z.add(p.x).mul(3.7).add(t.mul(0.8)))).add(sin(length(p.add(vec3(sin(t.mul(0.6)), cos(t.mul(0.5)), 0).mul(0.5))).mul(8).sub(t.mul(1.7))));
      out.assign(film(s.mul(0.17).add(c.x.mul(0.3)).add(c.y.mul(0.6))).mul(mix(vec3(1), c, 0.35)).mul(on.mul(0.5).add(0.35)).mul(lit.mul(0.5).add(0.6)).add(edge.mul(0.3)));
    })
    .ElseIf(kind.lessThan(4.5), () => {
      const x = dot(p, vec3(0.35, 0.86, 0.35)).add(sin(p.x.mul(3).add(p.z.mul(2)).add(t.mul(0.5))).mul(0.12)).mul(5.5).sub(t.mul(0.6)), a = abs(fract(x).sub(0.5)).mul(2), w = fwidth(x).mul(2).min(1);
      out.assign(c.mul(smoothstep(w.add(0.26), 0.2, a).mul(on.mul(0.9).add(0.35))).add(c.mul(edge.mul(0.9).add(lit.mul(0.05)))).add(shine.mul(0.5)));
    })
    .ElseIf(kind.lessThan(5.5), () => {
      // (Looked up by direction alone, so they are as far off as real ones, whatever the thing in front does.)
      const d = v.negate(), stars = (k: number, big: number) => { const q = d.mul(k), g = floor(q), h = fract(sin(dot(g, vec3(12.99, 78.23, 37.72))).mul(43758.5)), o = vec3(h, fract(h.mul(57.3)), fract(h.mul(91.7))).mul(0.6).add(0.2); return smoothstep(big, big * 0.3, length(fract(q).sub(o))).mul(step(0.55, h)).mul(h.mul(1.6)); };
      const cloud = sin(d.x.mul(5).add(sin(d.y.mul(7)).mul(1.3))).mul(sin(d.y.mul(6).add(sin(d.z.mul(5).add(2)).mul(1.5)))).mul(0.5).add(0.5);
      out.assign(vec3(stars(34, 0.13)).add(vec3(0.7, 0.85, 1).mul(stars(17, 0.1)).mul(1.5)).add(mix(c, c.zxy, cloud).mul(cloud.mul(cloud)).mul(0.28)).add(c.mul(pow(edge, 0.6)).mul(on.mul(0.9).add(0.3))));
    })
    .Else(() => {
      const q = p.mul(3.4).add(sin(p.yzx.mul(4.1).add(c.mul(3))).mul(0.9)), r = min(min(abs(sin(q.x.add(q.y))), abs(sin(q.y.sub(q.z.mul(1.2))))), abs(sin(q.z.add(q.x.mul(0.8)).add(1)))), hot = exp(r.mul(-9)).mul(AROUND.kick.mul(1.5).add(on.mul(0.5)).add(0.25));
      out.assign(vec3(0.05, 0.045, 0.06).mul(lit.mul(1.4)).add(vec3(1, 0.26, 0.05).mul(hot)).add(vec3(0.9, 0.75, 0.3).mul(hot.mul(hot).mul(0.55))).add(c.mul(edge).mul(0.25)).add(shine.mul(0.25)));
    });
  return out;
}, 'vec3');
