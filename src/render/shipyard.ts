// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// What the starship's scenery is made of. One material paints it all, as shaders.ts does for the rides on
// the ground, but these are the things space is full of: plated hulls with lit windows, painted panels,
// energy, solar cells, cratered rock, giants with storms, a living world, and creatures that glow.

import * as THREE from 'three/webgpu';
import { Fn, attribute, vec2, vec3, float, mix, max, abs, exp, pow, dot, sin, normalize, length, fract, floor, hash, smoothstep, step, select, cameraPosition, positionWorld, positionGeometry, normalGeometry, normalWorldGeometry, varying, fwidth, atan } from 'three/tsl';
import { instancePosition, instanceSeed, instanceSize, instanceTint } from './instancing';
import { SURF } from './model-kit';
import { soft, relief } from './noise';
import { SPACE } from './space';
import { U, palette } from './shaders';

/** Surfaces only space has (the rest are SURF's: metal is hull plating, glass is energy). */
export const YARD = { engine: 40, ocean: 41, ring: 42, flesh: 43, cells: 44 };
/** The light of the star, as a direction (the world's sun sits there on this ride). */
export const STAR = new THREE.Vector3(-0.76, 0.33, 0.56).normalize();

let shared: THREE.Material | undefined;
/** The one every ship's main window shares. */
export const shipyard = () => shared ??= makeShipyardMaterial();

/** `trip`: 0..1, how far everything lights itself in the colours of the vortex (the other window). */
export function makeShipyardMaterial(trip: any = float(0)): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const id = varying(attribute('mat', 'float'), 'vYard'), is = (k: number) => step(abs(id.sub(k)), 0.45);
  const base = attribute('color', 'vec3').mul(instanceTint), seed = instanceSeed;
  const n = normalGeometry, P = positionGeometry.mul(instanceSize), D = length(positionWorld.sub(cameraPosition));
  const an = abs(n), flat = select(an.y.greaterThan(an.x.max(an.z)), P.xz, select(an.x.greaterThan(an.z), P.zy, P.xy)).toVar();
  const near = exp(D.mul(-0.012));
  const V = normalize(cameraPosition.sub(positionWorld)), Nw = normalize(normalWorldGeometry), face = abs(dot(V, Nw)), rim = face.oneMinus();
  const sunny = dot(Nw, vec3(STAR.x, STAR.y, STAR.z));

  // --- hulls: plates in two sizes, each its own shade; seams; grime streaked aft; rows of lit windows
  const plate = (u: any, w: number, h: number) => { const r = floor(u.y.div(h)), x = u.x.div(w).add(hash(r.add(seed.mul(77))).mul(7)), c = floor(x), f = vec2(fract(x), fract(u.y.div(h))); const e = f.min(f.oneMinus()).mul(vec2(w, h)); return [hash(c.add(r.mul(57)).add(seed.mul(31))), e.x.min(e.y), f]; };
  const [h1, e1] = plate(flat, 3.4, 1.5), [h2, e2] = plate(flat.add(9), 0.9, 0.5), split = step(0.45, h1);
  const wide = fwidth(flat).x.max(fwidth(flat).y).max(0.012);
  const seam = smoothstep(wide.mul(1.6), 0, e1).max(smoothstep(wide.mul(1.2), 0, e2).mul(split).mul(0.7)).mul(smoothstep(0.5, 0.1, wide));
  const shade = h1.mul(0.24).add(h2.mul(split).mul(0.16)).add(0.68);
  const dirt = soft(vec2(flat.x.mul(0.03), flat.y.mul(0.14)).add(seed)).r, scuff = soft(flat.mul(0.22).add(seed)).g;
  const hull = shade.mul(mix(0.62, 1.12, dirt)).mul(seam.mul(0.72).oneMinus());
  const wc = floor(vec2(flat.x.div(0.62), flat.y.div(0.75))), wf = abs(fract(vec2(flat.x.div(0.62), flat.y.div(0.75))).sub(0.5)), wh = hash(wc.x.add(wc.y.mul(131)).add(seed.mul(900)));
  const deck = step(0.72, hash(wc.y.add(seed.mul(50)))).mul(step(an.y, 0.6)), pane = smoothstep(0.3, 0.24, wf.x).mul(smoothstep(0.2, 0.14, wf.y)).mul(deck).mul(step(0.35, wh));
  const windows = mix(vec3(1.0, 0.62, 0.28), vec3(0.72, 0.88, 1.0), step(0.82, wh)).mul(pane).mul(fract(wh.mul(17)).mul(1.1).add(0.5)).mul(is(SURF.metal));

  // --- rock: mottled, pitted, a crater here and there, bright where it is freshly broken
  const w3 = an.mul(an).mul(an).toVar(), sum = w3.x.add(w3.y).add(w3.z), tri = (k: number) => soft(P.zy.mul(k).add(seed)).mul(w3.x).add(soft(P.xz.mul(k).add(seed.mul(3))).mul(w3.y)).add(soft(P.xy.mul(k).add(seed.mul(5))).mul(w3.z)).div(sum);
  const g2 = tri(0.13), g3 = tri(0.55), g1 = g2;
  const lump = g1.r.mul(0.5).add(g2.g.mul(0.32)).add(g3.r.mul(0.18));
  const rock = mix(vec3(0.42, 0.38, 0.36), vec3(1.25, 1.16, 1.04), smoothstep(0.25, 0.75, lump)).mul(g2.b.mul(0.5).add(0.6));

  // --- gas giants: bands of many widths, torn along their edges, with storms rolling between them
  const up = normalize(n), lat = up.y, lon = atan(up.z, up.x).div(6.28318).add(seed.mul(5)).add(U.showTime.mul(0.0015));
  const curl = soft(vec2(lon.mul(4), lat.mul(1.6).add(seed))).rg.sub(0.5), eddy = soft(vec2(lon.mul(11).add(curl.x.mul(0.5)), lat.mul(4.6))).rg.sub(0.5);
  const bl = lat.add(curl.y.mul(0.05)).add(eddy.y.mul(0.028)).toVar(), belt = soft(vec2(seed.mul(9), bl.mul(0.42).add(seed.mul(3)))).r, fineBelt = soft(vec2(seed.mul(4).add(lon.mul(0.6)), bl.mul(2.3))).g, wisps = soft(vec2(lon.mul(7).add(eddy.x.mul(0.35)), bl.mul(7))).r;
  const st = vec2(fract(lon).sub(0.42).mul(float(1).sub(lat.mul(lat)).max(0.1).sqrt()).mul(6.283), lat.add(0.28)), spot = length(st.mul(vec2(1, 1.8))).toVar(), eye = smoothstep(0.2, 0.13, spot), swirl = sin(spot.mul(70).sub(atan(st.y, st.x).mul(2))).mul(0.5).add(0.5);
  const cream = vec3(1.18, 1.08, 0.92), rust = vec3(0.62, 0.36, 0.24), slate = vec3(0.6, 0.7, 0.88);
  const giant = mix(mix(cream, rust, smoothstep(0.35, 0.7, belt)), slate, smoothstep(0.55, 0.95, abs(lat))).mul(fineBelt.mul(0.45).add(0.72)).mul(wisps.mul(0.4).add(0.78));
  const gas = mix(giant, vec3(1.2, 0.55, 0.36).mul(swirl.mul(0.35).add(0.75)), eye);

  // --- a living world: seas, coasts, ice, cloud, and cities on its night side
  const land0 = soft(up.xy.mul(0.31).add(up.z.mul(0.23)).add(seed)).r.mul(0.62).add(soft(up.zy.mul(1.1).add(up.x.mul(0.7))).g.mul(0.38)), land = smoothstep(0.5, 0.515, land0);
  const dry = soft(up.xz.mul(0.8)).r, ice = smoothstep(0.78, 0.84, abs(lat).add(dry.sub(0.5).mul(0.14)));
  const ground = mix(mix(vec3(0.05, 0.12, 0.035), vec3(0.34, 0.25, 0.13), smoothstep(0.4, 0.65, dry)), vec3(0.8, 0.85, 0.9), ice), sea = mix(vec3(0.008, 0.035, 0.085), vec3(0.03, 0.15, 0.19), smoothstep(0.42, 0.5, land0));
  const cl = soft(vec2(lon.mul(3).add(U.showTime.mul(0.001)), lat.mul(1.1))).r.mul(0.6).add(soft(vec2(lon.mul(8).add(curl.x.mul(0.6)), lat.mul(3.4))).g.mul(0.4)), cloud = smoothstep(0.5, 0.72, cl);
  const world = mix(mix(mix(sea, ground, land), vec3(0.8, 0.85, 0.9), ice), vec3(0.95), cloud.mul(0.92));
  const cities = smoothstep(0.62, 0.8, soft(up.xy.mul(5.1).add(up.z.mul(3.3))).a).mul(smoothstep(0.45, 0.7, soft(up.zx.mul(1.3)).r)).mul(land).mul(ice.oneMinus()).mul(smoothstep(0.02, -0.2, sunny)).mul(cloud.mul(0.8).oneMinus());

  // --- living skin: pale below, dark above, spots that light in waves along the body
  const spots = smoothstep(0.62, 0.86, soft(vec2(P.x.mul(0.028), P.y.mul(0.07).add(P.z.mul(0.03))).add(seed)).b), wave = sin(P.x.mul(0.35).sub(U.showTime.mul(2.4)).add(seed.mul(40))).mul(0.5).add(0.5);

  let col: any = base;
  const lay = (k: number, c: any) => { col = mix(col, c, is(k)); };
  lay(SURF.metal, base.mul(hull)); lay(SURF.paint, base.mul(hull.mul(0.35).add(0.62)).mul(mix(1, 0.5, smoothstep(0.62, 0.75, scuff).mul(0.8))));
  lay(SURF.rock, base.mul(rock).mul(0.62)); lay(SURF.gas, base.mul(gas)); lay(YARD.ocean, world); lay(YARD.ring, base);
  lay(SURF.glass, base.mul(0.12)); lay(SURF.glow, base.mul(0.2)); lay(YARD.engine, vec3(0.02));
  const cell = abs(fract(flat.mul(vec2(1.6, 2.2))).sub(0.5)), wire = smoothstep(0.47, 0.49, cell.x.max(cell.y)).mul(near);
  lay(YARD.cells, mix(vec3(0.012, 0.022, 0.075), vec3(0.42, 0.44, 0.5), wire)); lay(YARD.flesh, mix(base, base.mul(vec3(0.3, 0.4, 0.62)), smoothstep(-0.35, 0.6, n.y)).mul(scuff.mul(0.3).add(0.8)));

  const tripCol = pow(palette(P.y.mul(0.018).add(P.x.mul(0.009)).add(seed.mul(0.5)).add(U.hue).add(0.45)), vec3(1.5));
  m.colorNode = mix(col, col.mul(0.6).add(tripCol.mul(0.16)), trip);
  m.metalnessNode = is(SURF.metal).mul(0.72).add(is(SURF.paint).mul(0.15)).add(is(YARD.cells).mul(0.85));
  m.roughnessNode = float(0.92).sub(is(SURF.metal).mul(h2.mul(0.22).add(0.4).sub(scuff.mul(0.15)))).sub(is(SURF.paint).mul(0.42)).sub(is(YARD.cells).mul(0.7)).sub(is(SURF.glass).mul(0.5)).sub(is(YARD.ocean).mul(land.oneMinus().mul(cloud.oneMinus()).mul(0.5))).sub(is(YARD.flesh).mul(0.5));
  m.normalNode = relief(is(SURF.metal).mul(seam.mul(-0.025).add(h1.mul(0.012)).add(pane.mul(-0.02))).add(is(SURF.paint).mul(seam.mul(-0.01))).add(is(SURF.rock).mul(lump.mul(P.y.mul(0).add(1.5)).add(g2.b.mul(-0.22)))).mul(near.add(0.12)));

  // --- light of its own
  const air = pow(rim, 2.6).mul(smoothstep(-0.25, 0.5, sunny)), pulse = U.kick.mul(0.5).add(0.8);
  // (Veins of light seen through each face, sliding as you pass, brighter along the edges between faces.)
  const deep = flat.mul(0.11).add(V.xy.mul(0.35)).add(vec2(seed, U.showTime.mul(-0.05))), flow = soft(deep).b.mul(0.65).add(soft(deep.mul(2.7).add(V.yz.mul(0.5))).b.mul(0.35));
  const energy = base.mul(pow(rim, 1.7).mul(1.25).add(pow(flow, 4).mul(2.2)).add(0.05)).mul(pulse);
  const energyFire = vec3(1.5, 0.6, 0.2).mul(SPACE.holeGlow).mul(smoothstep(0.05, 0.26, SPACE.holeSize)).mul(pow(max(dot(V.negate(), vec3(SPACE.hole)), 0), 5)).mul(flow.mul(1.1).add(pow(rim, 2)).add(0.1));
  let own: any = windows.add(base.mul(is(SURF.glow)).mul(1.7).mul(pulse)).add(energy.add(energyFire).mul(is(SURF.glass)));
  own = own.add(mix(vec3(0.25, 0.7, 1.6), vec3(2.2, 2.6, 3.0), pow(face, 2)).mul(is(YARD.engine)).mul(U.energy.mul(0.8).add(0.9)));
  own = own.add(base.mul(is(YARD.ring)).mul(0.5)); // (sunlight comes through the ice)
  own = own.add(vec3(1.0, 0.62, 0.36).mul(base).mul(air).mul(0.55).mul(is(SURF.gas))).add(vec3(0.18, 0.46, 1.1).mul(air).mul(1.1).add(vec3(1.5, 0.85, 0.32).mul(cities)).mul(is(YARD.ocean)));
  own = own.add(mix(vec3(0.12, 0.75, 0.95), base, 0.35).mul(spots.mul(wave.mul(wave).mul(1.6).add(0.15)).add(pow(rim, 2.2).mul(0.6))).mul(is(YARD.flesh)));
  // (The gases light the shadows a little; the fire of the black hole rakes everything as it nears.)
  const fill = mix(vec3(SPACE.gasA), vec3(SPACE.gasB), smoothstep(-1, 1, Nw.x)).mul(0.055), burn = vec3(1.3, 0.46, 0.13).mul(SPACE.holeGlow).mul(pow(max(dot(Nw, vec3(SPACE.hole)), 0), 1.5).mul(0.7).add(pow(rim, 3).mul(0.5))).mul(smoothstep(0.05, 0.26, SPACE.holeSize)).mul(1.4);
  own = own.add(col.mul(fill)).add(col.add(0.05).mul(burn));
  m.emissiveNode = own.add(tripCol.mul(pow(rim, 1.8).mul(0.8).add(0.05)).mul(trip).mul(pulse));

  // Creatures swim: a slow beat that travels down the body.
  m.positionNode = Fn(() => {
    const p = instancePosition().toVar(), q = positionGeometry, k = step(abs(attribute('mat', 'float').sub(YARD.flesh)), 0.45);
    const t = U.showTime.mul(1.5).add(seed.mul(30)), tail = smoothstep(6, -16, q.x);
    p.y.addAssign(sin(t.sub(q.x.mul(-0.16))).mul(tail).mul(2.2).mul(k).mul(instanceSize.y));
    return p;
  })();
  return m;
}
