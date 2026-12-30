// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Procedural surface shading (TSL, runs on WebGPU and the WebGL2 fallback). Every scenery model
// carries a per-vertex surface id (`mat`); one shared material turns that id plus the model-space
// position into bricks, corrugated metal, roof tiles, concrete, glass, foliage, wood or straw.
// No textures are downloaded: the patterns are computed per pixel and fade out with distance
// (via screen-space derivatives) so far buildings never shimmer.
//
// The same material carries the "trip" layer: a music-driven, flowing cosine-palette paint that
// the effects director blends in on some sections.

import { EYES } from './flags';
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, attribute, vec2, vec3, vec4, float, mix, select, abs, floor, fract, sin, cos, clamp, smoothstep, step,
  positionGeometry, normalGeometry, positionWorld, normalWorld, vertexColor, fwidth, length, max, min, dot, bumpMap, time,
  mx_noise_float, hash, cameraPosition, pow, atan, acos, materialColor, viewportSharedTexture, screenUV, uv, positionLocal, normalLocal,
  asin, texture, exp, normalize, cross, If, Discard, Loop, mod, log2, sqrt, cameraViewMatrix, normalViewGeometry, normalWorldGeometry, varying } from 'three/tsl';
import { instancePosition, instanceTint, instanceSeed, instanceSize } from './instancing';
import { nearCell, softSharp } from './noise';
import { SIDE, aside } from './sides';
import { AIR, leafLit } from './sky';
import { meadow, LUSH, DRY } from './meadow';
import { hillside } from './horizon';
import { FAR, PAPER, UNDER, farAngle } from './farworld';

/** Uniforms shared by every procedural material and the post effects; the FX director writes them. */
export const U = {
  kick: uniform(0),     // 0..1, decays after each kick
  snare: uniform(0),
  hat: uniform(0),
  energy: uniform(0.5), // section energy 0..1
  trip: uniform(0),     // 0..1 how much the psychedelic paint replaces real surfaces
  tripFar: uniform(0),  // the same, for the far side of a two-window ride (z > the camera) only
  night: uniform(0),    // 0..1 how many windows are lit
  hue: uniform(0),      // palette phase, advances with the music
  beatPhase: uniform(0),// 0..1 within the current beat
  showTime: uniform(0),
  rain: uniform(0),      // 0..1 raindrops on the carriage windows
  wet: uniform(0),       // 0..1 how wet the land is out of the main window (render/weather.ts)
  speed: uniform(0),     // travel speed, m/s (drops streak backwards)
  // The world's palette (see PALETTES): starts as the rainbow, the FX director moves it per section.
  pa: uniform(new THREE.Vector3(0.5, 0.5, 0.5)), pb: uniform(new THREE.Vector3(0.5, 0.5, 0.5)),
  pc: uniform(new THREE.Vector3(1, 1, 1)), pd: uniform(new THREE.Vector3(0, 0.33, 0.67)),
};

export const SURF = {
  plaster: 0, brick: 1, concrete: 2, metal: 3, tile: 4, glass: 5, foliage: 6, wood: 7, straw: 8, grass: 9, stone: 10, paint: 11,
  gas: 12, rock: 13, glow: 14, lavender: 15,
  // Leaf sprays (foliage.ts); fronts drawn whole by the shader: houses, and brick works; birch bark.
  leaf: 16, facade: 17, works: 18, birch: 19,
  // Hills under wood and pasture.
  hill: 20,
  // Cut card (models-paper.ts): from 21 in the middle to 21.4 at the edge.
  card: 21,
  // The solid inside of a crown or hedge, under its leaves (foliage.ts): dark and matt, wet or dry.
  core: 23,
  // A car's paint: each copy of the model gets its own colour.
  car: 24,
  // Worn setts, with puddles after rain or tide (a quay).
  setts: 25,
} as const;

type Vec3 = [number, number, number];
/** A two-colour cosine palette: it swings from `x` to `y` and back. */
const two = (x: Vec3, y: Vec3): [Vec3, Vec3, Vec3, Vec3] => [
  [(x[0] + y[0]) / 2, (x[1] + y[1]) / 2, (x[2] + y[2]) / 2], [(x[0] - y[0]) / 2, (x[1] - y[1]) / 2, (x[2] - y[2]) / 2], [0.5, 0.5, 0.5], [0, 0, 0]];
/**
 * Cosine palettes (Inigo Quilez): colour = a + b * cos(2pi * (c * t + d)). Mostly two- and
 * three-colour harmonies (c at 0.5 sweeps half the hue circle, not all of it): a full rainbow on
 * every scene reads as one look. The rainbow is kept, as one of many. Packs pick theirs by name
 * (pack.palettes); the Minterator uses them all.
 */
export const PALETTES: Record<string, [Vec3, Vec3, Vec3, Vec3]> = {
  embers: [[0.5, 0.25, 0.15], [0.5, 0.3, 0.15], [0.5, 0.5, 0.5], [0, 0.1, 0.2]],
  ocean: [[0.1, 0.35, 0.5], [0.1, 0.3, 0.4], [0.5, 0.5, 0.5], [0.5, 0.55, 0.6]],
  'pink-cyan': [[0.5, 0.4, 0.6], [0.5, 0.4, 0.4], [0.5, 0.5, 0.5], [0, 0.5, 0.25]],
  sunset: [[0.6, 0.35, 0.35], [0.4, 0.3, 0.3], [0.5, 0.5, 0.5], [0, 0.1, 0.35]],
  forest: [[0.3, 0.5, 0.25], [0.25, 0.4, 0.2], [0.5, 0.5, 0.5], [0.2, 0.1, 0.35]],
  'gold-violet': [[0.5, 0.4, 0.5], [0.45, 0.35, 0.45], [0.5, 0.5, 0.5], [0, 0.15, 0.5]],
  ice: [[0.6, 0.75, 0.9], [0.3, 0.25, 0.15], [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]],
  acid: [[0.5, 0.5, 0.4], [0.5, 0.5, 0.4], [0.5, 0.5, 0.5], [0.5, 0, 0.5]],
  'peach-teal': [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 0.7, 0.4], [0, 0.15, 0.2]],
  terracotta: [[0.8, 0.5, 0.4], [0.2, 0.4, 0.2], [2, 1, 1], [0, 0.25, 0.25]],
  ultraviolet: [[0.5, 0.2, 0.6], [0.5, 0.4, 0.4], [0.5, 0.5, 0.5], [0.6, 0.1, 0.3]],
  rainbow: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 1, 1], [0, 0.33, 0.67]],
  // Two-colour ones: a colour and its partner.
  pumpkin: two([1.0, 0.42, 0.05], [0.42, 0.08, 0.62]),
  blood: two([0.9, 0.05, 0.06], [0.16, 0.0, 0.05]),
  toxic: two([0.4, 1.0, 0.2], [0.38, 0.05, 0.58]),
  moonlight: two([0.78, 0.84, 1.0], [0.08, 0.1, 0.28]),
  'cyan-magenta': two([0.1, 0.95, 1.0], [0.95, 0.1, 0.75]),
  'gold-navy': two([1.0, 0.78, 0.25], [0.05, 0.1, 0.4]),
  'lime-blue': two([0.7, 1.0, 0.2], [0.1, 0.25, 0.9]),
  // Moody ones: a colour fading into near-black, so the scene is drenched in one hue at night.
  graveyard: two([0.35, 0.78, 0.22], [0.02, 0.06, 0.03]),
  bruise: two([0.5, 0.16, 0.66], [0.03, 0.0, 0.08]),
  witchlight: two([0.1, 0.72, 0.62], [0.12, 0.02, 0.2]),
  'ember-dusk': two([0.85, 0.32, 0.05], [0.05, 0.03, 0.18]),
  swamp: two([0.48, 0.52, 0.14], [0.06, 0.04, 0.02]),
  'cold-moon': two([0.36, 0.52, 0.74], [0.01, 0.02, 0.06]),
};
/** What a ride cycles through when its pack names none: everything but the rainbow, which is a treat. */
export const DEFAULT_PALETTES = Object.keys(PALETTES).filter(k => !['pumpkin', 'blood', 'toxic', 'moonlight'].includes(k));

/** The palette everything in the world paints with; the FX director sets it per section. */
// Never below zero: some two-colour palettes dip under it, and a negative colour put through
// pow() is NaN on WebGPU. A NaN pixel, even on a mesh faded to nothing, sticks to the screen (it
// showed as a magenta, later black, blob that followed the view).
export const palette = Fn(([t]: [any]) => max(U.pa.add(U.pb.mul(cos(U.pc.mul(t).add(U.pd).mul(6.28318)))), 0.0));

/** 2D coordinates on whichever axis-aligned plane the surface mostly faces. */
const planar = (p: any, n: any) => {
  const an = abs(n);
  return select(an.y.greaterThan(max(an.x, an.z)), p.xz, select(an.x.greaterThan(an.z), p.zy, p.xy));
};
/** Horizontal coordinate along a wall (for corrugation and planks). */
const along = (p: any, n: any) => select(abs(n.x).greaterThan(abs(n.z)), p.z, p.x);

/** Pattern contrast that fades as the pattern gets smaller than ~2 pixels. */
const aaFade = (uv: any, cell: number) => clamp(float(1).sub(length(fwidth(uv)).mul(1 / cell).mul(2.2)), 0, 1);

/** ?plain: the scenery without its procedural surfaces. */
export function makePlainMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
  m.positionNode = instancePosition();
  m.colorNode = vertexColor().rgb.mul(instanceTint);
  return m;
}

export function makeSceneryMaterial(opts: { trip?: any } = {}): THREE.MeshStandardNodeMaterial {
  const TRIP = opts.trip ?? U.trip;
  // (Both sides drawn: leaves are single triangles.)
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  m.userData.solidShadow = true; // (three-tuning.ts)
  // vertexColors stays off: colorNode multiplies the baked vertex colour itself so the trip layer
  // can replace it; the per-object tint goes on top.
  const id = attribute('mat', 'float');
  // Patterns are laid out in metres at the object's true size (a stretched wall gets more bricks, not
  // longer ones), and each copy starts somewhere else in them.
  const n = normalGeometry, P = positionGeometry.mul(instanceSize), seed = instanceSeed;
  const p = P.add(vec3(floor(seed.mul(97)).mul(3), 0, floor(seed.mul(53)).mul(3)));
  const is = (k: number) => step(abs(id.sub(k)), 0.5);

  const uv = planar(p, n);
  const big = mx_noise_float(p.mul(0.35)).mul(0.5).add(0.5);      // 0..1 blotches
  const fine = mx_noise_float(p.mul(6.0));                         // -1..1 grain
  const fadeFine = aaFade(p.xy, 0.15);

  // --- bricks: 0.25 x 0.075 m, stretcher bond, mortar joints, per-brick colour
  const bUV = vec2(uv.x.div(0.25), uv.y.div(0.075));
  const bRow = floor(bUV.y);
  const bCellX = bUV.x.add(fract(bRow.mul(0.5)));
  const bId = vec2(floor(bCellX), bRow);
  const bF = vec2(fract(bCellX), fract(bUV.y));
  const mortar = float(1).sub(smoothstep(0.0, 0.07, bF.x).mul(smoothstep(1.0, 0.93, bF.x)).mul(smoothstep(0.0, 0.14, bF.y)).mul(smoothstep(1.0, 0.86, bF.y)));
  const bFade = aaFade(bUV, 1);
  const brickVar = hash(bId.x.add(bId.y.mul(57.0))).mul(0.3).add(0.82);
  const brickCol = mix(float(1), mix(brickVar, float(1.25), mortar), bFade);
  const brickH = mortar.oneMinus().mul(bFade);

  // --- stone: irregular cells
  const wor = nearCell(p.mul(1.6));
  const stoneEdge = smoothstep(0.08, 0.0, wor).mul(aaFade(p.xy, 0.6));
  const stoneCol = float(0.88).add(hash(floor(p.mul(1.6)).dot(vec3(1, 17, 113))).mul(0.18)).sub(stoneEdge.mul(0.25));

  // --- corrugated metal on walls, standing seams on roofs; rust in blotches
  const corr = sin(along(p, n).mul(6.28318 / 0.16));
  const corrFade = aaFade(p.xy, 0.16).mul(float(1).sub(abs(n.y)));
  const rust = smoothstep(0.62, 0.85, big.add(fine.mul(0.15)));
  const metalCol = float(0.92).add(corr.mul(0.08).mul(corrFade));
  const metalH = corr.mul(corrFade);

  // --- roof tiles: rows down the slope, staggered, per-tile shade
  const tUV = vec2(uv.x.div(0.3), uv.y.div(0.22));
  const tRow = floor(tUV.y);
  const tId = vec2(floor(tUV.x.add(fract(tRow.mul(0.5)))), tRow);
  const tF = fract(tUV.y);
  const tFade = aaFade(tUV, 1);
  const tileCol = mix(float(1), hash(tId.x.add(tId.y.mul(31.0))).mul(0.25).add(0.82).mul(float(0.75).add(tF.mul(0.3))), tFade);
  const tileH = tF.mul(tFade);

  // --- concrete: formwork panels, blotches, pits
  const cUV = vec2(uv.x.div(3.0), uv.y.div(1.5));
  const cF = vec2(fract(cUV.x), fract(cUV.y));
  const joint = float(1).sub(smoothstep(0.0, 0.01, cF.x).mul(smoothstep(0.0, 0.02, cF.y))).mul(aaFade(cUV, 1));
  const concCol = float(0.86).add(big.mul(0.2)).add(fine.mul(0.04).mul(fadeFine)).sub(joint.mul(0.18));

  // --- plaster / render: soft blotches and rain streaks down from the top
  const streak = smoothstep(0.3, 0.9, mx_noise_float(vec3(p.x.mul(3.0), p.y.mul(0.25), p.z.mul(3.0))));
  const plasterCol = float(0.86).add(big.mul(0.16)).sub(streak.mul(0.16)).add(fine.mul(0.05).mul(fadeFine));

  // --- glass: per-window cell; some windows lit at night, curtains vary
  const winCell = floor(p.mul(vec3(0.9, 0.9, 0.9)));
  const winRnd = hash(winCell.dot(vec3(7.1, 113.3, 41.7)));
  const lit = step(float(1).sub(U.night.mul(0.7)), winRnd);

  // --- foliage: clumps of leaves
  const leaf = nearCell(p.mul(2.2));
  const leafCol = float(0.65).add(leaf.mul(0.7)).add(fine.mul(0.08)).mul(float(0.9).add(big.mul(0.2)));
  // --- wood: grain along the length
  const grain = sin(p.y.mul(30.0).add(mx_noise_float(p.mul(vec3(4, 0.5, 4))).mul(5.0))).mul(0.06).mul(fadeFine);
  // --- straw / hay: fibres
  const fibre = mx_noise_float(p.mul(vec3(30, 3, 30))).mul(0.12).mul(fadeFine);
  // --- grass: hills, mown stripes
  const grassCol = float(0.85).add(big.mul(0.25)).add(sin(p.x.mul(0.25).add(big.mul(2.0))).mul(0.05));

  // --- gas giant: latitude bands that swirl; rocky moons: craters; lavender: purple flower spikes
  const lat = p.y.mul(0.08).add(mx_noise_float(p.mul(0.05)).mul(1.4));
  const gasCol = float(0.75).add(sin(lat.mul(9.0)).mul(0.2)).add(sin(lat.mul(23.0).add(1.0)).mul(0.08));
  const crater = nearCell(p.mul(0.12));
  // Big craters for moons, small pits for asteroids, and a mottled tone so rocks never look banded.
  const pits = nearCell(p.mul(0.9));
  const mottle = mx_noise_float(p.mul(0.45)).mul(0.5).add(0.5);
  const rockCol = float(0.55).add(smoothstep(0.05, 0.3, crater).mul(0.25)).add(smoothstep(0.02, 0.18, pits).mul(0.2)).add(mottle.mul(0.18)).add(fine.mul(0.06).mul(fadeFine));
  const spikes = mx_noise_float(p.mul(vec3(9.0, 2.0, 9.0))).mul(0.5).add(0.5);
  const lavCol = float(0.7).add(spikes.mul(0.5));
  // --- fronts: storeys and bays of windows at true size, each copy with its own spacing, frames and
  // curtains; brick works get tall many-paned ones. Everything here is in metres from the bay's middle.
  const isFacade = is(SURF.facade), isWorks = is(SURF.works), isFront = isFacade.add(isWorks);
  const rs = (k: number) => hash(seed.mul(k).add(k));
  const upright = step(abs(n.y), 0.5).mul(isFront);
  const storey = mix(float(2.75).add(rs(91).mul(0.5)), float(4.6), isWorks);
  const bay = mix(float(1.75).add(rs(37).mul(0.9)), float(2), isWorks);
  const wallX = along(P, n), cX = wallX.div(bay).add(mix(rs(71), float(0.5), isWorks)), cY = P.y.sub(mix(float(0.35), float(0.6), isWorks)).div(storey);
  const winId = floor(vec2(cX, cY)), fx = fract(cX).sub(0.5).mul(bay), fy = fract(cY).sub(0.52).mul(storey);
  const hx = mix(float(0.4).add(rs(13).mul(0.18)), float(0.7), isWorks), hy = mix(float(0.62).add(rs(29).mul(0.16)), float(1.6), isWorks);
  const boxD = (w: any, h: any) => max(abs(fx).sub(w), abs(fy).sub(h));
  const px = length(fwidth(P)).mul(0.6).add(0.001);
  const soft = (d: any) => smoothstep(px, px.negate(), d);
  const winR = hash(winId.x.mul(7.3).add(winId.y.mul(57.1)).add(seed.mul(311)).add(n.x.mul(13)));
  const ground = step(cY, 1).mul(isFacade);                                        // the ground floor has a door
  const door = ground.mul(step(0.72, winR));
  const isWin = upright.mul(step(0, cY)).mul(step(winR, 0.94));
  const hole = soft(boxD(hx, hy)).mul(isWin);
  const barX = mix(abs(fx), abs(fract(fx.div(0.47)).sub(0.5)).mul(0.47), isWorks), barY = mix(abs(fy.sub(0.22)), abs(fract(fy.div(0.53)).sub(0.5)).mul(0.53), isWorks);
  const pane = soft(boxD(hx.sub(0.07), hy.sub(0.07))).mul(soft(float(0.03).sub(barX))).mul(soft(float(0.025).sub(barY))).mul(hole);
  const sillD = max(abs(fy.add(hy).add(0.07)).sub(0.06), abs(fx).sub(hx.add(0.14)));
  const lintelD = max(abs(fy.sub(hy).sub(0.1)).sub(0.09), abs(fx).sub(hx.add(0.14)));
  const dressing = max(soft(sillD), soft(lintelD).mul(step(0.35, rs(43)))).mul(isWin);
  const cornice = soft(abs(fy.sub(storey.mul(0.47))).sub(0.05)).mul(upright).mul(step(0.5, rs(67))).mul(isFacade);
  // In the shade of the reveal at the top and the sunny side; curtains drawn to different widths.
  const reveal = smoothstep(0.0, 0.3, hy.sub(fy)).mul(0.65).add(0.35);
  const curtain = step(0.3, winR).mul(step(hx.mul(fract(winR.mul(7)).mul(0.9).add(0.12)), abs(fx))).mul(isFacade);
  // Weather: damp rising from the ground, streaks under the sills, moss where it stays wet.
  const drip = smoothstep(1.3, 0.0, fy.add(hy).negate()).mul(step(fy, hy.negate())).mul(smoothstep(hx.add(0.2), hx.sub(0.1), abs(fx))).mul(isWin).mul(mx_noise_float(vec3(wallX.mul(7), P.y.mul(0.4), seed.mul(9))).mul(0.5).add(0.5));
  const damp = smoothstep(1.5, 0.0, P.y.add(big.sub(0.5).mul(1.6)));
  const roofy = is(SURF.tile), walls = is(SURF.brick).add(is(SURF.plaster)).add(is(SURF.stone)).add(is(SURF.concrete)).add(isFront);
  const mossN = mx_noise_float(p.mul(0.7).add(seed.mul(40))).mul(0.5).add(0.5).add(fine.mul(0.12));

  // --- leaves: which side of the spray the sun is on
  const isLeaf = is(SURF.leaf);
  const sunSide = dot(normalWorldGeometry, AIR.sunDir);
  const behind = smoothstep(0.1, -0.35, sunSide);
  const patternF = float(1)
    .add(is(SURF.brick).add(isWorks).mul(brickCol.sub(1)))
    .add(is(SURF.stone).mul(stoneCol.sub(1)))
    .add(is(SURF.metal).mul(metalCol.sub(1)))
    .add(is(SURF.tile).mul(tileCol.sub(1)))
    .add(is(SURF.concrete).mul(concCol.sub(1)))
    .add(is(SURF.plaster).add(isFacade).mul(plasterCol.sub(1)))
    .add(is(SURF.foliage).mul(leafCol.sub(1)))
    .add(is(SURF.wood).mul(grain))
    .add(is(SURF.straw).mul(fibre))
    .add(is(SURF.grass).mul(grassCol.sub(1)))
    .add(is(SURF.gas).mul(gasCol.sub(1)))
    .add(is(SURF.rock).mul(rockCol.sub(1)))
    .add(is(SURF.lavender).mul(lavCol.sub(1)));

  const base = vertexColor().rgb;
  let real: any = base.mul(patternF);
  const pickCar = fract(seed.mul(61.7).add(floor(id.sub(SURF.car).mul(10).add(0.5)).mul(0.37))), CARS = [[0.42, 0.43, 0.44], [0.62, 0.61, 0.57], [0.03, 0.035, 0.04], [0.07, 0.13, 0.24], [0.26, 0.035, 0.03], [0.17, 0.2, 0.2], [0.1, 0.17, 0.12], [0.5, 0.42, 0.28]];
  let coat: any = vec3(0.3);
  CARS.forEach((c, i) => { coat = mix(coat, vec3(c[0], c[1], c[2]), step(i / CARS.length, pickCar)); });
  real = mix(real, coat, is(SURF.car));
  // Setts: rows of small stones, no two the same tone, dark joints, and puddles that shine.
  // (On its sides, courses of bigger blocks.)
  const flat = step(0.5, abs(n.y)), across = mix(p.x.add(p.z).div(0.8), p.x.div(0.2), flat), down = mix(P.y.div(0.37), p.z.div(0.15), flat);
  const row = floor(down), sx = across.add(row.mul(0.5)), sett = hash(floor(sx).add(row.mul(57)).add(4000));
  const gap = smoothstep(0.36, 0.48, max(abs(fract(sx).sub(0.5)), abs(fract(down).sub(0.5)))), nearBy = smoothstep(34, 9, length(positionWorld.sub(cameraPosition)));
  const pool = smoothstep(0.12, 0.3, mx_noise_float(positionWorld.xz.mul(vec2(0.22, 0.42)))).mul(is(SURF.setts)).mul(normalWorldGeometry.y.max(0));
  const broad = mx_noise_float(positionWorld.xz.mul(0.13).add(40)).mul(0.22).add(1);
  real = mix(real, base.mul(broad).mul(mix(float(1), sett.mul(0.42).add(0.8), nearBy)).mul(gap.mul(nearBy).mul(0.55).oneMinus()).mul(pool.mul(0.5).oneMinus()), is(SURF.setts));
  // Where a wall meets the ground it is dark: damp, splashed, and out of the light.
  real = real.mul(smoothstep(0.55, 0.0, P.y).mul(walls.add(is(SURF.wood)).min(1)).mul(0.45).oneMinus());
  // Rust streaks on walls, less on roofs (which the rain washes).
  real = mix(real, vec3(0.22, 0.1, 0.04), is(SURF.metal).mul(rust).mul(float(0.5).sub(abs(n.y).mul(0.35))));
  // Dirt and moss on walls and roofs, then the windows let into them.
  real = mix(real, real.mul(vec3(0.62, 0.6, 0.52)), damp.mul(walls).mul(0.75));
  real = mix(real, real.mul(vec3(0.6, 0.57, 0.52)), drip.mul(0.95));
  real = mix(real, vec3(0.075, 0.095, 0.032), smoothstep(0.52, 0.72, mossN).mul(roofy.mul(0.75).add(walls.mul(damp).mul(0.5))));
  const own = float(0.84).add(rs(17).mul(0.26));                 // each building's own paint, a little
  real = real.mul(mix(vec3(1), vec3(own.add(rs(19).mul(0.05)), own, own.sub(rs(19).mul(0.07))), walls.add(roofy).min(1)));
  real = mix(real, mix(vec3(0.5, 0.47, 0.41), vec3(0.34, 0.31, 0.27), isWorks), max(dressing, cornice).mul(0.85));
  real = mix(real, mix(vec3(0.5, 0.49, 0.46), vec3(0.07, 0.09, 0.09), isWorks), hole.mul(pane.oneMinus()));
  const inWin = mix(vec3(0.022, 0.027, 0.032), mix(vec3(0.4, 0.36, 0.29), vec3(0.28, 0.32, 0.33), fract(winR.mul(13))), curtain);
  real = mix(real, inWin.mul(reveal), pane);
  real = mix(real, hillside(positionWorld), is(SURF.hill));
  // Leaves: green where the sun strikes them, brighter and yellower where it shines through.
  const green = real.mul(mix(vec3(1), vec3(1.35, 1.02, 0.62), pow(seed, 3.0).mul(0.8)));
  real = mix(real, mix(green.mul(0.95), green.mul(vec3(1.9, 1.75, 0.75)), behind), isLeaf);
  real = mix(real, vec3(0.05, 0.045, 0.04), is(SURF.birch).mul(smoothstep(0.25, 0.45, mx_noise_float(p.mul(vec3(3, 9, 3))))));
  // Glass: dark, slightly blue, with curtains of varied colour behind.
  real = mix(real, vec3(0.25, 0.27, 0.3).add(winRnd.mul(0.1)), is(SURF.glass));

  // --- the trip layer: flowing bands of colour in world space, pulsing on kicks
  const wp = positionWorld;
  const flow = mx_noise_float(wp.mul(0.02).add(vec3(0, U.showTime.mul(0.05), 0)));
  const bands = wp.y.mul(0.08).add(flow.mul(1.5)).add(U.hue).add(dot(wp.xz, vec2(0.004, 0.002)));
  const trippy = pow(palette(bands), vec3(2.2)).mul(float(0.45).add(U.kick.mul(0.25)));
  // Stripes ride up the buildings with the beat.
  const stripe = smoothstep(0.42, 0.5, fract(wp.y.mul(0.25).sub(U.beatPhase))).mul(smoothstep(0.58, 0.5, fract(wp.y.mul(0.25).sub(U.beatPhase))));
  const tripCol = mix(trippy, palette(bands.add(0.5)), stripe.mul(0.7));
  // --- card: flat colour with a white cut edge; with the ink gone, cream with a pencil outline and hatching
  const isCard = step(20.6, id).mul(step(id, 22)), rim = id.sub(21).div(0.4).clamp(0, 1);
  const wide = clamp(length(fwidth(p)).mul(3), 0, 0.35); // (a line far off is drawn wider, or it would vanish)
  const pen = smoothstep(float(0.42).sub(wide), float(0.55).sub(wide), rim.add(mx_noise_float(p.mul(2.3)).mul(0.16))).mul(smoothstep(0.98, 0.8, rim));
  const hatch = smoothstep(0.3, 0.1, abs(fract(p.x.add(p.y).mul(1.6)).sub(0.5))).mul(aaFade(p.xy, 0.62)).mul(smoothstep(0.35, 0.1, dot(base, vec3(0.3, 0.6, 0.1)))).mul(0.5);
  const inked = mix(base, vec3(0.88, 0.85, 0.77), smoothstep(0.62, 0.7, rim)), drawn = mix(vec3(0.74, 0.62, 0.42), vec3(0.035, 0.045, 0.09), max(pen, hatch).mul(0.95));
  real = mix(real, mix(drawn, inked, PAPER.ink).mul(fine.mul(0.05).mul(fadeFine).add(1)), isCard);
  const TRIPPED = TRIP.mul(isCard.oneMinus());
  // Rain darkens everything and gives it a shine, most of all what faces up.
  const wetHere = U.wet.mul(step(positionWorld.z, cameraPosition.z)).mul(isCard.oneMinus());
  m.colorNode = mix(real.mul(wetHere.mul(0.3).oneMinus()), tripCol, TRIPPED).mul(instanceTint);

  m.roughnessNode = float(0.9).sub(wetHere.mul(normalWorldGeometry.y.max(0).mul(0.25).add(0.3)))
    .sub(is(SURF.metal).mul(float(0.5).sub(rust.mul(0.35))))
    .sub(max(is(SURF.glass), pane.mul(curtain.mul(0.5).oneMinus())).mul(0.86))
    .sub(isLeaf.mul(0.32))
    .add(is(SURF.core))
    .sub(pool.mul(0.72))
    .sub(is(SURF.tile).mul(0.25))
    .sub(is(SURF.paint).add(is(SURF.car)).mul(0.55))
    .add(is(SURF.foliage).mul(0.05))
    .add(TRIP.mul(0.3)).min(1);
  m.metalnessNode = is(SURF.metal).mul(float(0.55).sub(rust.mul(0.45))).add(is(SURF.glass).mul(0.9)).mul(float(1).sub(TRIP));

  const height = float(0)
    .add(is(SURF.brick).add(isWorks).mul(brickH).mul(hole.oneMinus()))
    .add(isFront.mul(hole.mul(-2.5).add(dressing.mul(1.5)).add(cornice)))
    .add(is(SURF.stone).mul(stoneEdge.oneMinus()))
    .add(is(SURF.metal).mul(metalH.mul(0.5)))
    .add(is(SURF.tile).mul(tileH))
    .add(is(SURF.concrete).mul(joint.oneMinus().add(fine.mul(0.2).mul(fadeFine))))
    .add(is(SURF.foliage).mul(leaf))
    .add(is(SURF.plaster).mul(fine.mul(0.15).mul(fadeFine)))
    .add(is(SURF.rock).mul(smoothstep(0.0, 0.25, crater).mul(0.6).add(smoothstep(0.0, 0.15, pits).mul(0.4))))
    .add(is(SURF.lavender).mul(spikes));
  // A leaf with the sun behind it is lit from behind: its normal turns to the sun (see its colour above).
  const leafN = cameraViewMatrix.mul(vec4(normalize(normalWorldGeometry.sub(AIR.sunDir.mul(sunSide.min(0).mul(2)))), 0)).xyz;
  m.normalNode = mix(bumpMap(height, 0.035), leafN, isLeaf).normalize();
  // Trip looks make the scenery dance: a squash on the kick and a wobble that travels up.
  // (Once placed, the model is in world-aligned mesh space, ground at y = 0, so only shear and
  // squash about the ground: no scaling about the far-away mesh origin.)
  m.positionNode = sway(TRIP, is(SURF.leaf).add(is(SURF.core)));

  // Lit windows at dusk; in trip mode surfaces glow with the kick.
  // Every room has its own lamp: amber or cooler, bright or barely on, and it falls off towards the ceiling.
  const winGlow = mix(vec3(1.0, 0.5, 0.18), vec3(1.0, 0.82, 0.6), fract(winR.mul(57)).pow(2)).mul(fract(winR.mul(91)).mul(0.8).add(0.22)).mul(max(lit.mul(is(SURF.glass)), step(float(1).sub(U.night.mul(0.6)), fract(winR.mul(29))).mul(pane).mul(curtain.mul(0.4).add(0.6)))).mul(U.night).mul(1.05).mul(mix(float(1), clamp(fy.div(hy.max(0.1)).mul(0.35).add(0.75), 0.4, 1.1), pane)); // (brightest near the ceiling)
  const tripGlow = tripCol.mul(TRIPPED).mul(float(0.12).add(U.kick.mul(1.2)).add(stripe.mul(1.5)));
  // Glowing parts (beacons, comet tails, stars) light themselves.
  // Lamps and signs: lit by day, blazing at night.
  // (A lamp's glass is brightest where you look straight into it.)
  const selfGlow = base.mul(is(SURF.glow)).mul(abs(dot(normalWorldGeometry, normalize(cameraPosition.sub(positionWorld)))).mul(0.6).add(0.4)).mul(float(0.7).add(U.night.mul(1.5)));
  m.emissiveNode = winGlow.add(tripGlow).add(selfGlow).add(real.mul(isCard).mul(PAPER.lamp))
    .add(real.mul(UNDER).mul(step(cameraPosition.z, positionWorld.z)).mul(normalWorldGeometry.y.negate().mul(0.5).add(0.62).clamp(0, 1)));
  return m;
}

/** The scenery's leaves (the sprays of render/foliage.ts), apart from the rest because there are so many. */
export function makeLeafMaterial(opts: { trip?: any } = {}): THREE.MeshLambertNodeMaterial {
  const TRIP = opts.trip ?? U.trip;
  const wp = positionWorld;
  const green = vertexColor().rgb.mul(mix(vec3(1), vec3(1.35, 1.02, 0.62), pow(instanceSeed, 3.0).mul(0.8))).mul(instanceTint);
  const trippy = varying(pow(palette(wp.y.mul(0.08).add(U.hue).add(sin(wp.x.mul(0.05).add(U.showTime.mul(0.3))).mul(0.4))), vec3(2.2)).mul(float(0.55).add(U.kick.mul(0.5))), 'vLeafTrip');
  const m = leafLit(mix(green, trippy, TRIP), vec3(1.6, 1.52, 0.74));
  m.positionNode = sway(TRIP, float(1));
  return m;
}
/** Where a placed vertex goes: the trip's dance, and leaves stirring in the wind. */
const sway = (TRIP: any, leaf: any) => Fn(() => {
  const at = instancePosition().toVar();
  const h = at.y.max(0);
  const lean = sin(U.beatPhase.mul(6.28318).add(at.x.mul(0.02))).mul(0.05).mul(TRIP);
  const sq = U.kick.mul(0.12).mul(TRIP);
  // A slow lean and a quick shiver.
  const stir = leaf.mul(h.mul(0.006).add(0.012)).mul(sin(U.showTime.mul(1.7).add(at.x.mul(0.2))).add(sin(U.showTime.mul(6.1).add(at.x.mul(3)).add(at.y.mul(2.3))).mul(0.5)));
  return vec3(at.x.add(h.mul(lean)).add(stir), at.y.sub(h.mul(sq)), at.z.add(h.mul(lean).mul(0.4)));
})();

/** The ground: the themed field texture with grass and soil detail, plus the trip paint. */
export function makeGroundMaterial(map: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ map, roughness: 1, metalness: 0 });
  m.userData.solidShadow = true; // (three-tuning.ts)
  const wp = positionWorld;
  const n1 = mx_noise_float(vec3(wp.x.mul(0.08), 0, wp.z.mul(0.08))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(wp.x.mul(1.3), 0, wp.z.mul(1.3)));
  const detail = float(0.85).add(n1.mul(0.3));
  const { texture: _t } = { texture: null };
  void _t;
  const flow = mx_noise_float(vec3(wp.x.mul(0.01), U.showTime.mul(0.08), wp.z.mul(0.01)));
  const rings = length(wp.xz.sub(cameraPosition.xz)).mul(0.03).sub(U.showTime.mul(0.5)).add(flow);
  const tripCol = pow(palette(rings.add(U.hue)), vec3(2.2)).mul(float(0.35).add(U.kick.mul(0.4)));
  // The painted map says which field is which; the shader makes them: its edges wander, its colours are
  // brought down to those of real crops and soil, and it grows the meadow's own grass by the line.
  const wander = vec2(mx_noise_float(wp.xz.mul(0.06)), mx_noise_float(wp.xz.mul(0.06).add(31))).mul(3.5).add(vec2(n2).mul(0.35));
  const crop = pow(texture(map, uv().add(wander.div(vec2(60, 5200 / 3)))).rgb, vec3(2.1)).mul(vec3(0.85, 0.86, 0.5));
  const t = meadow(wp.xz);
  const lawn = mix(LUSH, DRY, smoothstep(0.42, 0.75, t)).mul(1.15);
  const out = smoothstep(21, 36, abs(wp.z).add(n2.mul(4)));
  const far = length(fwidth(wp.xz));
  const clump = mx_noise_float(wp.xz.mul(vec2(1.1, 2.3))).mul(0.5).add(0.5), stalk = mx_noise_float(wp.xz.mul(vec2(7, 3.5))).mul(0.5).add(0.5);
  const texel = mix(float(1), clump.mul(0.55).add(0.72), clamp(float(1).sub(far.mul(0.8)), 0, 1)).mul(mix(float(1), stalk.mul(0.7).add(0.65), clamp(float(1).sub(far.mul(4)), 0, 1)));
  // Ploughland and rows of crops in about half the fields, running away from the line, so they turn like
  // the spokes of a wheel as the train goes by. Gone where a row is finer than a pixel.
  const plot = vec2(wp.x.add(wander.x).div(74), wp.z.add(wander.y.mul(1.5)).div(58)).floor(), pick = hash(dot(plot, vec2(17, 131)).add(9000));
  const gap = mix(1.1, 2.3, fract(pick.mul(7.7))), row = wp.x.add(n2.mul(0.12)).div(gap).mul(6.28318);
  const fine = clamp(float(1).sub(fwidth(wp.x).div(gap).mul(2.6)), 0, 1).mul(step(0.45, pick)).mul(smoothstep(24, 30, abs(wp.z).add(n2.mul(3))));
  const ridge = sin(row).mul(0.5).add(0.5).toVar();
  const soil = mix(vec3(0.085, 0.055, 0.032), vec3(0.15, 0.105, 0.062), clump), sown = mix(crop.mul(1.1), vec3(0.09, 0.15, 0.03), step(0.72, pick));
  const field = mix(mix(lawn, crop, out.mul(0.85)), mix(soil, sown, smoothstep(0.35, 0.75, ridge.add(clump.sub(0.5).mul(0.5)))), fine).mul(texel);
  // One ground runs under both windows: on a two-window ride only the far side takes the paint.
  const trip = max(U.trip, U.tripFar.mul(smoothstep(0.0, 4.0, wp.z.sub(cameraPosition.z))));
  // Rain: the soil darkens, and water stands in the hollows, by the ballast and between the rows, and shines.
  const soaked = U.wet.mul(step(wp.z, cameraPosition.z)), hollow = mx_noise_float(wp.xz.mul(vec2(0.11, 0.3)).add(7)).mul(0.6).add(clump.sub(0.5).mul(0.5)).sub(ridge.mul(fine).mul(0.25)).add(smoothstep(10, 6, abs(wp.z)).mul(0.2));
  const pool = smoothstep(float(0.66).sub(soaked.mul(0.38)), float(0.72).sub(soaked.mul(0.38)), hollow.sub(smoothstep(12, 60, abs(wp.z)).mul(0.22))).mul(smoothstep(0.1, 0.4, soaked));
  const paint = vec4(mix(field.mul(detail).mul(soaked.mul(0.36).oneMinus()).mul(pool.mul(0.72).oneMinus()), tripCol, trip.mul(0.85)), 1);
  m.roughnessNode = mix(float(1).sub(soaked.mul(0.35)), float(0.05), pool);
  // Out among the planets there is no ground at all beyond the ballast.
  m.colorNode = Fn(() => {
    const a = farAngle();
    Discard(wp.z.sub(cameraPosition.z).greaterThan(3.3).and(a.greaterThan(FAR.open.from)).and(a.lessThan(FAR.open.to)));
    return paint;
  })();
  m.normalNode = bumpMap(pool.oneMinus().mul(ridge.mul(fine).mul(2.2).add(clump.mul(0.8).add(stalk.mul(0.4)).mul(clamp(float(1).sub(far.mul(1.5)), 0, 1)))), 0.35);
  m.emissiveNode = tripCol.mul(trip).mul(U.kick.mul(0.5));
  return m;
}

/** Stage floor for perform packs: polished dark floor with a tile grid that lights up on the beat. */
export function makeDanceFloorMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.25, metalness: 0.2 });
  const wp = positionWorld;
  const cell = floor(wp.xz.div(1.2));
  const f = fract(wp.xz.div(1.2));
  const edge = float(1).sub(smoothstep(0.0, 0.04, f.x).mul(smoothstep(1.0, 0.96, f.x)).mul(smoothstep(0.0, 0.04, f.y)).mul(smoothstep(1.0, 0.96, f.y)));
  // (hash() gives every negative number the same answer, which lit half the floor as one: keep it positive.)
  const r = hash(cell.x.add(64).add(cell.y.add(64).mul(131.0)));
  const ring = floor(length(cell).mul(0.5));
  const wave = fract(ring.mul(0.17).sub(U.showTime.mul(0.5)).add(r.mul(0.2)));
  const on = step(0.78, fract(r.add(floor(U.hue.mul(8.0)).mul(0.37)))).mul(U.kick.mul(0.8).add(0.2)).add(smoothstep(0.9, 1.0, wave).mul(U.energy));
  const col = palette(r.add(U.hue).add(ring.mul(0.05)));
  m.colorNode = mix(vec3(0.06, 0.055, 0.07), vec3(0.6), edge.mul(0.2));
  m.emissiveNode = col.mul(on).mul(float(1).sub(edge)).mul(1.4);
  m.roughnessNode = float(0.18).add(edge.mul(0.5)).add(mx_noise_float(wp.mul(2.0)).mul(0.05));
  // Indoors it mirrors the wall of light, not the sky: banks of colour that rise on the kick, dark above.
  const inV = normalize(wp.sub(cameraPosition)), az = atan(inV.x, inV.z).div(6.28318).mul(16), bank = floor(az), hill = fract(az).sub(0.5).abs().mul(2).oneMinus();
  const wallTop = hill.mul(U.kick.mul(0.35).add(0.12)).add(0.05);
  m.envNode = pow(palette(bank.mul(0.13).add(U.hue)), vec3(1.6)).mul(smoothstep(wallTop.add(0.12), wallTop.sub(0.05), inV.y.negate())).mul(0.7).add(0.012);
  return m;
}

/** The sky beyond the other window when the train crosses into space: stars of several sizes,
 * slow nebula clouds in the palette. The ball goes all the way under: there is no floor out there. */
export function makeSpaceMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
  m.colorNode = Fn(() => {
    const d = positionWorld.sub(cameraPosition).normalize(), a = farAngle();
    Discard(a.lessThan(FAR.space.from).or(a.greaterThan(FAR.space.to)));
    // Stars in three sizes, thicker along a band that runs up and across the sky.
    const band = exp(pow(dot(d, vec3(0.42, 0.8, -0.43)), 2.0).mul(-9)), dust = mx_noise_float(d.mul(4.3).add(11)).mul(0.5).add(0.5);
    const stars = (k: number, th: number, size: number) => {
      const q = d.mul(k), h = hash(floor(q).dot(vec3(1, 57, 113))), f = fract(q).sub(0.5).add(vec3(hash(h.mul(91)), hash(h.mul(57)), hash(h.mul(33))).sub(0.5).mul(0.5));
      return step(th, h.add(band.mul(dust).mul(0.02))).mul(smoothstep(size, 0.0, length(f))).mul(pow(fract(h.mul(711)), 3.0).mul(1.6).add(0.15));
    };
    const twinkle = sin(U.showTime.mul(3).add(hash(floor(d.mul(300)).dot(vec3(3, 7, 11))).mul(40))).mul(0.25).add(0.75);
    const field = stars(300, 0.985, 0.3).mul(twinkle).add(stars(120, 0.993, 0.22).mul(2.2)).add(stars(45, 0.997, 0.12).mul(5));
    const neb = mx_noise_float(d.mul(1.7).add(vec3(0, U.showTime.mul(0.01), 3))).mul(0.5).add(0.5);
    const cloud = pow(max(neb.mul(dust).mul(1.5), 0.0), 2.4).add(band.mul(dust).mul(0.35));
    const tint = pow(palette(neb.mul(0.4).add(U.hue).add(0.55)), vec3(1.8));
    return vec4(vec3(0.004, 0.006, 0.015).add(tint.mul(cloud).mul(float(0.42).add(U.kick.mul(0.25)))).add(vec3(0.9, 0.95, 1).mul(field)), 1);
  })();
  return m;
}

/** The starship's canopy: almost nothing, a faint sheen and a lattice that shimmers on the kick. */
export function makeCanopyMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const p = uv().mul(vec2(60.0, 90.0));
  const row = floor(p.y);
  const q = vec2(p.x.add(row.mul(0.5)), p.y);
  const f = fract(q).sub(0.5);
  const cell = max(abs(f.x), abs(f.y));
  const lattice = smoothstep(0.44, 0.5, cell);
  // The lattice shows towards the canopy's edges and frame; the middle stays clear.
  const edge = smoothstep(0.05, 0.0, uv().x).add(smoothstep(0.95, 1.0, uv().x)).add(smoothstep(0.04, 0.0, abs(uv().x.sub(0.5))).mul(0.4));
  const pulse = float(0.25).add(U.kick.mul(0.9)).add(U.hat.mul(0.2));
  const sweep = smoothstep(0.08, 0.0, abs(fract(uv().y.mul(2.0).sub(U.showTime.mul(0.25))).sub(0.5))).mul(0.3);
  const tint = mix(vec3(0.45, 0.85, 1.0), pow(palette(uv().y.add(U.hue)), vec3(1.5)), U.trip.mul(0.8));
  const a = lattice.mul(clamp(edge, 0, 1)).mul(pulse.add(sweep)).mul(0.35);
  // Additive: the canopy can only ever add light, so the view through it is never dimmed.
  m.blending = THREE.AdditiveBlending;
  m.colorNode = tint.mul(a.add(0.012));
  return m;
}

/**
 * The Minterator's sky: a whole sphere of classic 2D effects in angle space (azimuth,
 * elevation), each fed by a different stream of the score. `V` holds the scene's uniforms (see
 * render/visualiser.ts, which writes them every frame):
 *   palette a, b, c, d   cosine palette of the current scene
 *   shape (vec4)         plasma frequency, swirl, kaleidoscope segments (0 = off), drift speed
 *   mixes (vec4)         weights of plasma, rings round the zenith, tunnel stripes, phase offset
 *   gaze (vec3)          where the viewer looks: the bass pulses blast out from there
 *   pulse0..3            seconds since the last four bass notes (big = none)
 *   boltAz, boltT, boltSeed  lightning on the snare: where, how long ago, which shape
 *   wave (texture)       the melody's pitch over the next/last few seconds, laid round the horizon
 *   crash                0..1 flash when the scene is torn down for a fresh one
 *   rise, bright         build-ups and brightness
 */
/**
 * `far`: the disco on the far side of a train or starship: drawn by direction from the camera (so
 * a floor plane can wear it too), faded in by `far.reveal`.
 */
/** How long a cued firework's rocket climbs before it bursts on its hit, seconds. */
export const SHELL_RISE = 1.3;

export function makeVisualiserMaterial(V: any, far?: { reveal: any; floor?: boolean }): THREE.MeshBasicNodeMaterial {
  // (The floor writes depth, so the ground under it stays hidden.)
  const m = new THREE.MeshBasicNodeMaterial({ side: far?.floor ? THREE.DoubleSide : THREE.BackSide, fog: false, depthWrite: !!far?.floor });
  // (The floor is polished: it shows the picture above it, upside down and rippled, never the empty half below.)
  const look = positionWorld.sub(cameraPosition).normalize();
  const shake = far?.floor ? mx_noise_float(positionWorld.xz.mul(vec2(0.35, 1.1))).mul(0.035) : float(0);
  const d = !far ? positionLocal.normalize() : far.floor ? vec3(look.x.add(shake), abs(look.y).add(shake.abs()), look.z).normalize() : look;
  if (far) { m.transparent = true; m.opacityNode = far.reveal; }
  // In the show all round you there is no ground, so the horizon need not stay level: tilt.x leans
  // it (radians) about a level axis that turns slowly (tilt.y), so the horizon-hugging elements
  // (spectrum, fire, mountains, the sun, the scroller, the floor) swing up over your head and down
  // again. tilt.z mirrors the floor into a ceiling, so you ride a corridor. Gaze-centred elements
  // keep the true direction (d); the horizon frame is dH.
  const tkx = cos(V.tilt.y), tkz = sin(V.tilt.y), ct = cos(V.tilt.x), st = sin(V.tilt.x);
  const kd = tkx.mul(d.x).add(tkz.mul(d.z));
  const dT = far ? d : vec3(
    d.x.mul(ct).sub(tkz.mul(d.y).mul(st)).add(tkx.mul(kd).mul(ct.oneMinus())),
    d.y.mul(ct).add(tkz.mul(d.x).sub(tkx.mul(d.z)).mul(st)),
    d.z.mul(ct).add(tkx.mul(d.y).mul(st)).add(tkz.mul(kd).mul(ct.oneMinus())));
  const dH = far ? d : vec3(dT.x, mix(dT.y, abs(dT.y).negate(), V.tilt.z), dT.z);
  const az = atan(dT.x, dT.z.negate());             // 0 ahead (-z), +/- pi behind
  // Patterns use the azimuth mirrored about the front-back line: the raw angle jumps from +pi to
  // -pi right behind you, which showed as a seam; |az| meets itself there, so nothing can tear.
  // A soft fold (not a hard abs) so the mirror line straight ahead is not a crease either.
  const azP = sqrt(az.mul(az).add(0.0016)).sub(0.04);
  const el = asin(clamp(dT.y, -1.0, 1.0));          // -pi/2 .. pi/2
  // The pattern's clock: visualiser.ts advances it, faster as the song winds up for a lift.
  const t = V.phase;
  const F = V.shape.x;
  // Symmetry: mirror the sky about the horizon (layers.w).
  // Smoothly, so the fold at the horizon does not show as a horizontal seam.
  const elM = mix(el, sqrt(el.mul(el).add(0.0025)).sub(0.05), V.layers.w);
  // Kaleidoscope: fold the azimuth into mirrored segments.
  const segs = max(floor(V.shape.z.add(0.5)), 1.0);
  const seg = fract(az.div(6.28318).mul(segs).add(0.5));
  const azK = select(V.shape.z.greaterThan(0.5), abs(seg.sub(0.5)).mul(6.28318).div(segs), azP);
  // Swirl: the further from the horizon, the more it turns.
  const azS = azK.add(elM.mul(V.shape.y).add(sin(t.mul(0.3)).mul(V.shape.y).mul(0.5)));
  // Sub breathe (element 10): the whole pattern swells with the bass.
  const breathe = float(1.0).add(V.E2.z.mul(V.bands.y).mul(0.35));
  const px0 = azS.mul(F).mul(breathe), py0 = elM.mul(F).mul(1.3).mul(breathe);
  // Deep kaleidoscope (fold.x levels, 0..5): fold the pattern's plane over and over, turning and
  // stretching between folds, so one plasma becomes a mandala of mandalas. fold.y is the turn per
  // level, fold.z the stretch, fold.w how far each level slides (it drifts with the music).
  const folded = Fn(() => {
    const pt = vec2(px0, py0).toVar();
    for (let i = 0; i < 5; i++) {
      const on = step(float(i + 0.5), V.fold.x);
      const an = V.fold.y.mul(i + 1).add(sin(t.mul(0.21 * (i + 1))).mul(0.3));
      const ca = cos(an), sa = sin(an);
      const fo = abs(pt);
      const ro = vec2(fo.x.mul(ca).sub(fo.y.mul(sa)), fo.x.mul(sa).add(fo.y.mul(ca)));
      const nx = ro.mul(V.fold.z).sub(vec2(V.fold.w.add(U.kick.mul(0.25)), V.fold.w.mul(0.6)));
      pt.assign(mix(pt, nx, on));
    }
    return pt;
  })();
  const px = folded.x, py = folded.y;
  const plasma = sin(px.add(t))
    .add(sin(py.sub(t.mul(1.1))))
    .add(sin(px.add(py).mul(0.7).add(t.mul(0.7))))
    .add(sin(length(vec2(px, py.mul(2.0))).mul(1.5).sub(t.mul(1.3)).add(U.kick.mul(1.5))))
    .mul(0.25);
  const rings = sin(elM.mul(F).mul(4.0).sub(t.mul(2.0)).add(U.kick.mul(2.0)));
  // The outline of everything pulsing out from your gaze (pulseShape: sides, star, spin, lobes):
  // a radius multiplier by the angle round the gaze, so rings become polygons, stars or blobs.
  const right = normalize(vec3(V.gaze.z.negate(), 0.0, V.gaze.x));
  const up = normalize(vec3(V.gaze.y.negate().mul(V.gaze.x), V.gaze.x.mul(V.gaze.x).add(V.gaze.z.mul(V.gaze.z)), V.gaze.y.negate().mul(V.gaze.z)));
  const PS = V.pulseShape;
  const th = atan(dot(d, up), dot(d, right)).add(U.showTime.mul(PS.z));
  const pn = max(PS.x, 3.0), psec = float(6.28318).div(pn);
  const ploc = abs(fract(th.div(psec)).sub(0.5)).mul(psec);
  const pPoly = cos(psec.mul(0.5)).div(cos(ploc)).mul(float(1.0).sub(PS.y.mul(abs(ploc).div(psec.mul(0.5)).oneMinus()).mul(0.45)));
  const pMul = mix(float(1.0), pPoly, step(2.5, PS.x)).mul(float(1.0).add(sin(th.mul(PS.w).add(U.showTime)).mul(0.16).mul(step(0.5, PS.w))));
  const tunnel = sin(acos(clamp(dot(d, V.gaze), -1.0, 1.0)).div(pMul).mul(F).mul(3.0).sub(t.mul(3.0)).add(azK.mul(2.0)));
  const v = plasma.mul(V.mixes.x).add(rings.mul(V.mixes.y)).add(tunnel.mul(V.mixes.z))
    .add(V.mixes.w).add(U.hue.mul(0.5)).add(mx_noise_float(d.mul(2.0).add(t.mul(0.1))).mul(0.25));
  // Every element colours itself from the scene's palette, so a scene reads as one colour story.
  const paletteAt = (x: any) => max(V.pa.add(V.pb.mul(cos(V.pc.mul(x).add(V.pd).mul(6.28318)))), 0.0);
  const pal = paletteAt(v);
  const glow = float(0.1).add(U.energy.mul(0.12)).add(U.kick.mul(0.28)).add(V.rise.mul(0.25)).add(V.bright.mul(0.08));
  // Contrast: thin bright filaments over darkness, and drifting black voids, so it reads as a
  // pattern rather than a wash.
  const fil = pow(sin(v.mul(9.0)).mul(0.5).add(0.5), 3.0);
  const voids = smoothstep(0.35, 0.75, mx_noise_float(d.mul(1.3).add(vec3(0.0, t.mul(0.08), 0.0))).mul(0.5).add(0.5));
  const base = pow(pal, vec3(2.2)).mul(glow).mul(fil.mul(0.85).add(0.15)).mul(voids.mul(0.85).add(0.15));
  // Bass: rings blasting out from wherever you are looking.
  const ang = acos(clamp(dot(d, V.gaze), -1.0, 1.0));
  const ring = (p: any) => { const x = ang.sub(p.mul(2.2).mul(pMul)).div(0.07); return exp(x.mul(x).negate()).mul(exp(p.mul(-1.6))); };
  const rings4 = ring(V.pulse0).add(ring(V.pulse1)).add(ring(V.pulse2)).add(ring(V.pulse3));
  // Horizon (bassMode 1): each bass note sends a waveform line off the horizon, rolling down over
  // the floor towards you and fading, a stack of them like an old Fairlight's waterfall display.
  const wline = (p: any, k: number) => {
    const y = float(0.04).sub(p.mul(0.5));
    const wav = sin(az.mul(7.0 + k * 3).add(p.mul(4.0)).add(k * 1.7)).mul(0.5).add(sin(az.mul(19.0 + k * 5).sub(p.mul(6.0))).mul(0.25));
    const x = el.sub(y.add(wav.mul(0.07).mul(exp(p.mul(-1.2))))).div(0.009);
    return exp(x.mul(x).negate()).mul(exp(p.mul(-1.4)));
  };
  const horizon = wline(V.pulse0, 0).add(wline(V.pulse1, 1)).add(wline(V.pulse2, 2)).add(wline(V.pulse3, 3))
    .add(exp(abs(el).mul(-60.0)).mul(0.15));
  // Several circles (bassMode 2): 2, 4 or 6 centres round your gaze, each pulsing on the bass.
  let multi = float(0);
  for (let k = 0; k < 6; k++) {
    const on = step(float(k + 0.5), V.bassMode.y);
    const a = float(6.28318 * k).div(max(V.bassMode.y, 1.0)).add(U.showTime.mul(0.15));
    const c = normalize(V.gaze.mul(0.84).add(right.mul(cos(a)).add(up.mul(sin(a))).mul(0.54)));
    const ca = acos(clamp(dot(d, c), -1.0, 1.0));
    const cr = (p: any) => { const x = ca.sub(p.mul(0.9).mul(pMul)).div(0.04); return exp(x.mul(x).negate()).mul(exp(p.mul(-2.2))); };
    multi = multi.add(cr(V.pulse0).add(cr(V.pulse1)).add(cr(V.pulse2)).mul(on));
  }
  // Road (bassMode 3): a road on the floor running off to the horizon where you look; each bass
  // note is a bar of light racing down it towards you, and the kerbs glow with the bass.
  const gdir = normalize(vec2(V.gaze.x, V.gaze.z).add(vec2(0.0001, 0.0)));
  const gp = dH.xz.div(max(dH.y.negate(), 0.015)).mul(2.7);
  const along = dot(gp, gdir), across = gp.x.mul(gdir.y).sub(gp.y.mul(gdir.x));
  const onRoad = smoothstep(-0.01, -0.06, dH.y).mul(step(0.0, along));
  const bar = (p: any) => { const x = along.sub(float(60.0).mul(exp(p.mul(-2.6)))).div(along.mul(0.04).add(0.2)); return exp(x.mul(x).negate()).mul(exp(p.mul(-1.0))); };
  const road = bar(V.pulse0).add(bar(V.pulse1)).add(bar(V.pulse2)).add(bar(V.pulse3)).mul(smoothstep(1.6, 1.2, abs(across)))
    .add(smoothstep(0.12, 0.0, abs(abs(across).sub(1.6))).mul(V.bands.y.mul(0.8).add(0.15)))
    .add(smoothstep(0.08, 0.0, abs(across)).mul(step(0.5, fract(along.mul(0.15).add(U.showTime.mul(2.0))))).mul(0.3))
    .mul(onRoad).mul(smoothstep(400.0, 20.0, along));
  // Filter swell (bassMode 4): no shape at all, the whole sky swells and opens up on each bass
  // note, brightest round the horizon, like a filter sweeping open.
  const swellP = (p: any) => exp(p.mul(-3.5));
  const swell = swellP(V.pulse0).add(swellP(V.pulse1)).add(swellP(V.pulse2)).add(swellP(V.pulse3))
    .mul(float(0.12).add(exp(abs(el).mul(-3.0)).mul(0.35)));
  const bm = V.bassMode.x;
  const inMode = (lo: number, hi: number) => step(float(lo), bm).mul(step(bm, float(hi)));
  const bass = rings4.mul(inMode(-1, 0.5)).add(horizon.mul(inMode(0.5, 1.5))).add(multi.mul(inMode(1.5, 2.5)))
    .add(road.mul(inMode(2.5, 3.5))).add(swell.mul(inMode(3.5, 9)));
  const bassCol = max(V.pa.add(V.pb.mul(cos(V.pc.mul(v.add(0.5)).add(V.pd).mul(6.28318)))), 0.0).mul(bass).mul(1.4);
  // Melody: a wave of light round the horizon. Ahead of your gaze is what is coming, behind it what has played.
  const rel = atan(sin(az.sub(V.gazeAz)), cos(az.sub(V.gazeAz)));
  const w = texture(V.wave, vec2(rel.div(6.28318).add(0.5), 0.5));
  const target = w.r.sub(0.5).mul(1.6);
  const near = abs(el.sub(target));
  const waveA = smoothstep(0.035, 0.0, near).mul(1.6).add(smoothstep(0.22, 0.0, near).mul(0.3)).mul(w.g);
  const waveCol = paletteAt(rel.div(6.28318).mul(0.5).add(U.hue.mul(0.3))).mul(0.7).add(0.3).mul(waveA);
  // Lightning on the snare: a jagged bolt from the zenith down at boltAz.
  const dAz = atan(sin(az.sub(V.boltAz)), cos(az.sub(V.boltAz)));
  const jag = mx_noise_float(vec2(el.mul(9.0), V.boltSeed)).mul(0.12).add(mx_noise_float(vec2(el.mul(31.0), V.boltSeed.add(7.0))).mul(0.035));
  const boltLine = exp(abs(dAz.sub(jag)).mul(-90.0)).mul(smoothstep(-0.6, 0.2, el));
  const bolt = boltLine.mul(exp(V.boltT.mul(-9.0))).mul(1.8).add(exp(V.boltT.mul(-14.0)).mul(0.12));
  // Hats: sparks.
  const cell = floor(d.mul(160.0));
  const spark = step(0.985, hash(cell.dot(vec3(1.0, 57.0, 113.0)))).mul(smoothstep(0.4, 0.0, length(fract(d.mul(160.0)).sub(0.5))));
  const sparks = spark.mul(U.hat.mul(1.6).add(0.08));
  // Vector shapes hung in front of you (layers.x): nested spinning polygons or stars, drawn on
  // the plane facing your gaze, punching outwards on the kick. poly = (sides, nesting, spin, starriness).
  const fwd = max(dot(d, V.gaze), 0.001);
  const q = vec2(dot(d, right), dot(d, up)).div(fwd);
  const qa = atan(q.y, q.x), qr = length(q);
  let shapes = float(0);
  for (let i = 0; i < 5; i++) {
    const n = V.poly.x;
    const turn = U.showTime.mul(V.poly.z).mul(i % 2 ? -1.0 : 1.0).add(i * 0.4);
    const sector = float(6.28318).div(n);
    const aa = qa.add(turn);
    const local = abs(fract(aa.div(sector)).sub(0.5)).mul(sector);
    // Polygon edge distance, bent towards a star by poly.w.
    const edge = cos(sector.mul(0.5)).div(cos(local)).mul(float(1.0).sub(V.poly.w.mul(abs(local).div(sector.mul(0.5)).oneMinus()).mul(0.45)));
    const size = float(0.18 + i * 0.22).mul(float(1.0).add(U.kick.mul(0.25))).mul(step(float(i), V.poly.y));
    const dist = abs(qr.sub(size.mul(edge)));
    shapes = shapes.add(smoothstep(0.012, 0.0, dist).mul(step(0.01, size)).mul(1.0 - i * 0.12));
  }
  const shapeCol = paletteAt(qr.mul(0.5).add(V.mixes.w)).mul(shapes).mul(float(0.7).add(U.kick.mul(0.6)));
  // Band ribbons round the horizon (layers.y): drums low, bass in the middle, the rest high, each as
  // thick as its stem is loud and rippling with it.
  const ribbon = (y: number, lvl: any, freq: number, colShift: number) => {
    const yy = float(y).add(sin(az.mul(freq).add(U.showTime.mul(1.3 + freq * 0.2))).mul(lvl.mul(0.12)));
    const a = smoothstep(lvl.mul(0.05).add(0.004), 0.0, abs(el.sub(yy)));
    return max(V.pa.add(V.pb.mul(cos(V.pc.mul(float(colShift).add(azP.div(6.28318))).add(V.pd).mul(6.28318)))), 0.0).mul(a).mul(lvl);
  };
  const ribbons = ribbon(-0.35, V.bands.x, 6.0, 0.0).add(ribbon(-0.05, V.bands.y, 3.0, 0.33)).add(ribbon(0.3, V.bands.z, 9.0, 0.66)).mul(1.4);
  // Starfield (3): stars streaming out of your gaze, faster with the energy.
  const lanes = qa.mul(90.0 / 6.28318), lane = floor(lanes), lh = hash(lane);
  const head = fract(lh.mul(13.7).add(U.showTime.mul(float(0.15).add(lh.mul(0.3)).mul(float(0.6).add(U.energy).add(V.rise))))).mul(2.4);
  const streak = smoothstep(head.sub(float(0.04).add(U.kick.mul(0.08))), head, qr).mul(float(1).sub(smoothstep(head, head.add(0.01), qr)))
    .mul(step(0.6, hash(lane.add(3.0)))).mul(smoothstep(0.5, 0.1, abs(fract(lanes).sub(0.5)))).mul(step(0.0, dot(d, V.gaze)))
    .mul(smoothstep(0.03, 0.15, qr)); // (the lanes crowd into noise at the very centre)
  const stars = mix(vec3(0.8, 0.9, 1.0), paletteAt(lh), 0.4).mul(streak).mul(1.6);
  // Kick tunnel (4): a polygon ring flung outwards from your gaze on every kick.
  const kx = qr.sub(V.kickT.mul(1.8).mul(pMul)).div(0.03);
  const kx2 = qr.sub(V.kickT.mul(1.8).add(0.35).mul(pMul)).div(0.02);
  const kickRing = exp(kx.mul(kx).negate()).mul(exp(V.kickT.mul(-1.8))).add(exp(kx2.mul(kx2).negate()).mul(exp(V.kickT.mul(-2.5))).mul(0.5));
  const kickCol = paletteAt(V.kickT.add(U.hue)).mul(kickRing).mul(1.5).mul(step(0.0, dot(d, V.gaze)));
  // Drum floor (7): a grid on the ground streaming towards you; cells flash with the drums.
  const below = smoothstep(-0.02, -0.12, dH.y);
  const fp = dH.xz.div(max(dH.y.negate(), 0.02)).mul(2.0).add(vec2(0.0, U.showTime.mul(3.0)));
  const fl = fract(fp), fc = floor(fp);
  const lines = smoothstep(0.06, 0.0, min(min(fl.x, fl.y), min(fl.x.oneMinus(), fl.y.oneMinus())));
  const lit = step(float(1.0).sub(V.bands.x.mul(0.6)).sub(U.kick.mul(0.25)), hash(fc.dot(vec2(1.0, 57.0)).add(floor(U.showTime.mul(4.0)))));
  const fade = smoothstep(-0.02, -0.4, dH.y);
  const floorCol = paletteAt(hash(fc.dot(vec2(7.0, 3.0))).add(U.hue)).mul(lit.mul(0.8).add(lines.mul(0.6))).mul(below).mul(fade.mul(0.8).add(0.2));
  // Bass mountains (9): a wireframe range on the horizon as tall as the bass is loud.
  const hgt = float(0.03).add(V.bands.y.mul(float(0.12).add(mx_noise_float(vec2(azP.mul(3.0), U.showTime.mul(0.15))).mul(0.5).add(0.5).mul(0.3))));
  const outline = smoothstep(0.012, 0.0, abs(el.sub(hgt)));
  const hatch = smoothstep(0.15, 0.0, abs(fract(azP.mul(40.0)).sub(0.5))).mul(step(el, hgt)).mul(smoothstep(-0.06, 0.0, el)).mul(0.35);
  const mountains = paletteAt(el.mul(2.0).add(0.2)).mul(outline.add(hatch)).mul(float(0.6).add(V.bands.y));
  // Note circle (13): the twelve note names in a ring round your gaze; each lights as it is played.
  const pcIdx = floor(qa.div(6.28318).add(0.5).mul(12.0));
  const act = texture(V.notes, vec2(pcIdx.add(0.5).div(16.0), 0.5)).r;
  const band = smoothstep(0.08, 0.0, abs(qr.sub(0.75))).mul(smoothstep(0.45, 0.4, abs(fract(qa.div(6.28318).add(0.5).mul(12.0)).sub(0.5))));
  const circle = palette(pcIdx.div(12.0)).mul(band).mul(act.mul(1.8).add(0.05)).mul(step(0.0, dot(d, V.gaze)));
  // Aurora (14): curtains of light across the sky, swaying with the pads.
  const ax = azP.mul(3.0).add(mx_noise_float(vec2(azP.mul(1.5), U.showTime.mul(0.08))).mul(1.5));
  const curtain = pow(abs(sin(ax.mul(4.0).add(U.showTime.mul(0.2)))), 6.0).mul(smoothstep(0.12, 0.45, el)).mul(smoothstep(1.3, 0.6, el));
  const aurora = mix(vec3(0.1, 1.0, 0.6), paletteAt(el.add(azP.div(6.28318))), 0.5).mul(curtain).mul(V.pad.mul(1.4).add(0.1));
  // Nebula (15): soft clouds that bloom with the pads.
  const neb = pow(mx_noise_float(d.mul(1.8).add(U.showTime.mul(0.02))).mul(0.5).add(0.5).mul(mx_noise_float(d.mul(4.2).add(3.0)).mul(0.5).add(0.5)), 2.0);
  const nebula = paletteAt(neb.add(U.hue)).mul(neb).mul(V.pad.mul(1.6).add(0.15));
  // Fractal kaleidoscope (16): a Kali-style fold-and-invert fractal (p = |p| / p.p - c, nine
  // times over), entered through a kaleidoscope of frac.x mirrors round your gaze. Every fold of
  // the formula mirrors all three axes at once, so it is a kaleidoscope of kaleidoscopes. The slice
  // drifts through the fractal over time, the bass breathes its scale and the kick jolts it.
  const rightK = normalize(vec3(V.gaze.z.negate(), 0.0, V.gaze.x).add(vec3(0.0001, 0.0, 0.0)));
  const upK = normalize(cross(rightK, V.gaze));
  const ka = atan(dot(d, upK), dot(d, rightK));
  const kr = acos(clamp(dot(d, V.gaze), -1.0, 1.0));
  const ksec = float(6.28318).div(max(V.frac.x, 1.0));
  const kaF = abs(fract(ka.div(ksec).add(0.5)).sub(0.5)).mul(ksec).add(U.showTime.mul(V.frac.w).mul(0.2));
  const kScale = V.frac.y.mul(float(1.0).add(V.bands.y.mul(0.25)));
  const fract3 = Fn(() => {
    const pp = vec3(cos(kaF).mul(kr), sin(kaF).mul(kr), sin(U.showTime.mul(V.frac.w).mul(0.13)).mul(0.6))
      .mul(kScale).add(vec3(0.0, 0.0, 0.3)).toVar();
    const cc = vec3(V.frac.z, V.frac.z.mul(0.86), V.frac.z.mul(0.62).add(U.kick.mul(0.05)));
    const trapLine = float(9.0).toVar();
    const trapDot = float(9.0).toVar();
    for (let i = 0; i < 9; i++) {
      pp.assign(abs(pp).div(max(dot(pp, pp), 0.02)).sub(cc));
      trapLine.assign(min(trapLine, abs(pp.y)));
      trapDot.assign(min(trapDot, length(pp.xz)));
    }
    return vec2(trapLine, trapDot);
  })();
  const kFil = exp(fract3.x.mul(-28.0)), kDot = exp(fract3.y.mul(-5.0));
  // Kept off the very centre of your gaze, so it frames the view rather than staring back at you.
  const kCentre = smoothstep(0.08, 0.7, kr);
  const fractCol = paletteAt(fract3.y.mul(0.9).add(V.mixes.w)).mul(kFil.mul(0.75).add(kDot.mul(0.25)))
    .mul(float(0.4).add(U.kick.mul(0.3)).add(V.rise.mul(0.25))).mul(kCentre.mul(0.85).add(0.15));
  // The mix: each element times its weight (E0..E3 hold the 16 weights; see visualiser.ts ELEMENTS).
  // The costly elements (the fractal's nine folds, the bass's circles and waveforms, the noise
  // clouds) are only worked out while they show: each sits behind its weight in a branch. What
  // they share with the rest (d, az, el, the pulse outline...) is built above, outside any branch.
  const gated = (wt: any, node: () => any) => Fn(() => {
    const o = vec3(0.0).toVar();
    If(wt.greaterThan(0.001), () => { o.assign(node().mul(wt)); });
    return o;
  })();
  // (Two scenes at once: one element may have a side of its own, sides.ts, and everything else keeps to the other.)
  const there = aside().toVar();
  const col = base.mul(V.E0.x).add(shapeCol.mul(V.E0.y)).add(ribbons.mul(V.E0.z)).add(stars.mul(V.E0.w))
    .add(kickCol.mul(V.E1.x)).add(gated(V.E1.y, () => vec3(0.85, 0.9, 1.0).mul(bolt))).add(vec3(sparks).mul(V.E1.z)).add(floorCol.mul(V.E1.w))
    .add(gated(V.E2.x, () => bassCol)).add(gated(V.E2.y, () => mountains))
    .add(waveCol.mul(V.E2.w)).add(circle.mul(V.E3.y))
    .add(gated(V.E3.z, () => aurora)).add(gated(V.E3.w, () => nebula))
    .add(gated(V.E4.x, () => fractCol)).mul(there.oneMinus())
    .add(moreElements(V, { there, d, az, azP, el, q, qa, qr, paletteAt, front: step(0.0, dot(d, V.gaze)) }));
  // The song's arc (visualiser.ts updateArc): muted and dim early on, full colour at the climax;
  // greyer and darker while it holds its breath before a drop, then a burst of light as it lets go.
  // Three journeys, one per era (journey = weights of colour rise, complexity bloom, thaw):
  //   colour rise       saturation and light both climb with the arc
  //   complexity bloom  full colour all along; visualiser.ts adds elements and folds instead
  //   thaw              icy monochrome that warms into the scene's palette
  const grey = dot(col, vec3(0.3, 0.5, 0.2));
  const satRise = float(0.25).add(V.arc.mul(0.95));
  const sat = clamp(satRise.mul(V.journey.x).add(V.journey.y).add(V.journey.z)
    .sub(V.tension.mul(0.45)).add(V.release.mul(0.5)), 0.0, 1.3);
  const level = float(0.35).add(V.arc.mul(0.85)).mul(V.journey.x)
    .add(float(0.8).add(V.arc.mul(0.25)).mul(V.journey.y))
    .add(float(0.6).add(V.arc.mul(0.5)).mul(V.journey.z))
    .mul(float(1.0).sub(V.tension.mul(0.35))).add(V.release.mul(0.6))
    // While flowers, bubbles and the like are on, the backdrop steps back so they read on top of it.
    .mul(float(1.0).sub(V.dim));
  const satCol = max(mix(vec3(grey), col, sat), vec3(0.0));
  const icy = vec3(0.35, 0.62, 1.0).mul(grey).mul(1.4);
  const thawed = mix(icy, satCol, min(smoothstep(0.25, 0.9, V.arc).add(V.release.mul(0.4)), 1.0));
  const arcLin = mix(satCol, thawed, V.journey.z).mul(level);
  // A soft shoulder so layered elements never blow out to white: colours stay colours.
  let arcCol = arcLin.div(float(1.0).add(dot(arcLin, vec3(0.3, 0.5, 0.2)).mul(0.8)));
  // Winding up for a lift (V.tension): rings converge on your gaze faster and faster, and the
  // light breathes on the beat, deeper as the moment nears.
  // Not always rings: the wind-up takes the scene's bass style. Rings (shaped like the pulses) for
  // rings and circles, lines closing in on the horizon for the horizon and the road, a spiral for the swell.
  const angT0 = acos(clamp(dot(d, V.gaze), -1.0, 1.0));
  // The angle round the gaze jumps by a full turn along one line (straight out to the left of your
  // gaze), so the spiral takes a whole number of arms (two) per turn: the jump lands on itself and
  // leaves no seam. The shockwave, a single ring, never spirals.
  const angS = select(bm.lessThan(0.5).or(bm.greaterThan(1.5).and(bm.lessThan(2.5))), angT0.div(pMul),
    select(bm.lessThan(3.5), abs(el).mul(1.3), angT0));
  const angT = angS.add(select(bm.greaterThan(3.5), th.mul(2.0 / (2.5 * 6.28318)), float(0.0)));
  const conv = pow(fract(angT.mul(2.5).add(U.showTime.mul(float(0.6).add(V.tension.mul(3.0))))), 18.0);
  // (One soft dip a beat. It was a strobe of eighths, then sixteenths: over a whole window, more than three
  // flashes a second can bring on a seizure.)
  const strobe = U.beatPhase.mul(6.28318).cos().oneMinus().mul(0.5).mul(smoothstep(0.35, 0.9, V.tension)).mul(V.steady.oneMinus());
  // The lift lands (V.releaseT seconds ago): a shockwave out of your gaze.
  const shockX = angS.sub(V.releaseT.mul(2.6)).div(0.09);
  const shock = exp(shockX.mul(shockX).negate()).mul(exp(V.releaseT.mul(-1.2)));
  const windUp = paletteAt(angS.mul(0.3).add(V.mixes.w)).mul(conv.mul(V.tension).mul(0.9).mul(V.steady.oneMinus())).add(paletteAt(angS.mul(0.3).add(V.mixes.w).add(0.5)).mul(0.5).add(0.08).mul(shock));
  arcCol = arcCol.mul(float(1.0).sub(strobe.mul(0.25))).add(windUp);
  // The crash: a flash in the new scene's own colours, bursting from your gaze, that hides the old one going.
  // (It was the picture inverted: on a dark stage, a white screen going grey for half a second.)
  const burst = paletteAt(angS.mul(0.35).add(V.mixes.w)).add(0.03).mul(exp(angT0.mul(-1.5)).mul(1.5).add(0.12));
  const shown = arcCol.mul(V.crash.add(1.0)).add(burst.mul(V.crash.mul(V.crash)));
  if (far?.floor) {
    // A dance floor of 3 m tiles, faintly lit always and brighter in a few places on each kick, streaming by.
    const q = positionWorld.xz.div(3), cell = floor(q), f = abs(fract(q).sub(0.5)), w = length(fwidth(q));
    const r = hash(cell.x.add(cell.y.mul(91))), on = step(0.8, fract(r.mul(13.7).add(floor(U.hue.mul(8)).mul(0.37))));
    const joint = smoothstep(0.47, float(0.45).sub(w.min(0.4)), max(f.x, f.y)), near = smoothstep(260, 20, length(positionWorld.sub(cameraPosition)));
    m.colorNode = shown.mul(0.55).add(palette(r.mul(0.3).add(U.hue)).mul(joint).mul(near.mul(0.8).add(0.2)).mul(on.mul(U.kick.mul(0.5).add(0.12)).add(0.05)));
  } else m.colorNode = shown;
  return m;
}

/**
 * The sprites the visualiser's spawners throw into the sky (flowers, bubbles, starbursts, confetti,
 * snowflakes): additive, coloured per instance. 'petal' is bright at the heart with veins, 'flat'
 * is an even glow (rings, confetti), 'spike' fades from a hot centre out along the arms.
 */
export function makeSpriteMaterial(style: 'petal' | 'flat' | 'spike' = 'petal'): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.blending = THREE.AdditiveBlending;
  // positionGeometry, not positionLocal: on an instanced mesh positionLocal is already moved by
  // the instance matrix, so the shape would be lost (that is why the flowers were slivers).
  const r = length(positionGeometry.xy);
  if (style === 'flat') m.colorNode = vec3(0.9);
  else if (style === 'spike') m.colorNode = vec3(smoothstep(0.25, 0.0, r).mul(1.8).add(smoothstep(1.0, 0.0, r).mul(0.8)));
  else {
    const heart = smoothstep(0.35, 0.0, r).mul(1.6);
    const petal = smoothstep(1.0, 0.3, r).mul(0.7);
    const veins = sin(atan(positionGeometry.y, positionGeometry.x).mul(18.0)).mul(0.15).add(0.85);
    m.colorNode = vec3(heart.add(petal.mul(veins)));
  }
  return m;
}

/**
 * The second set of sky elements (slots 21..50; visualiser.ts ELEMENTS has the list).
 * Each one is only worked out while its weight is above zero (one branch per element), so a big
 * library costs nothing while it waits its turn. Inspirations: classic music visualisers (the bar
 * spectrum, Milkdrop's caustics), the demoscene (checker tunnels, copper bars, rotozoomers,
 * metaballs, Julia sets, truchet tiles, fire) and club lighting (lasers, the glitterball).
 */
function moreElements(V: any, g: any) {
  // (an Fn, because If and Loop need a shader function to put their branches in)
  return Fn(() => moreElementsBody(V, g))();
}

function moreElementsBody(V: any, g: any) {
  // Shared inputs are worked out up front: a node first used inside one element's branch would
  // only be computed there, and every later branch would read it as zero.
  const { paletteAt } = g;
  const d = g.d.toVar(), azP = g.azP.toVar(), el = g.el.toVar(), q = g.q.toVar(), qa = g.qa.toVar(), qr = g.qr.toVar(), front = g.front.toVar();
  const az = g.az.toVar(), there = g.there.toVar();
  const out = vec3(0.0).toVar();
  const E = [V.E0, V.E1, V.E2, V.E3, V.E4, V.E5, V.E6, V.E7, V.E8, V.E9, V.E10, V.E11, V.E12];
  const w = (i: number) => E[i >> 2][['x', 'y', 'z', 'w'][i & 3]];
  const on = (i: number, build: () => any) => {
    const part = w(i).mul(select(abs(SIDE.other.sub(i)).lessThan(0.5), mix(float(1.0), there, step(0.5, SIDE.kind)), there.oneMinus()));
    If(part.greaterThan(0.001), () => { out.addAssign(build().mul(part)); });
  };
  const T = U.showTime;
  // 42 Scroller: the song's name in chrome. Six ways, as every demo had its own: 0 the sine wave round the
  // horizon; 1 a ring turning round your gaze; 2 letters bouncing, mirrored in water; 3 a carpet of text
  // running off to the vanishing point; 4 wrapped on a roller; 5 three lines crossing at different speeds.
  on(42, () => {
    // (Seen from inside the sphere, az grows to the right on screen: the text runs with it, and the time term
    // makes it scroll to the left, new letters arriving from the right, like a demo's.)
    const k = V.demo.x, u = az.div(6.28318).mul(2.0).add(T.mul(0.035)).toVar(), v = float(-1.0).toVar(), lit = float(1.0).toVar();
    If(k.lessThan(0.5), () => {
      const yc = float(0.22).add(sin(u.mul(40.0).add(T.mul(3.0))).mul(float(0.05).add(V.bands.z.mul(0.08))));
      v.assign(el.sub(yc).div(0.16).add(0.5));
    }).ElseIf(k.lessThan(1.5), () => {
      // (Read clockwise, feet inwards.)
      u.assign(qa.negate().div(6.28318).add(T.mul(0.03)));
      const R = float(0.62).add(sin(qa.mul(6.0).add(T.mul(2.5))).mul(V.bands.z.mul(0.06).add(0.015))).add(U.kick.mul(0.03));
      v.assign(qr.sub(R).div(0.15).add(0.5)); lit.assign(front);
    }).ElseIf(k.lessThan(2.5), () => {
      const hop = abs(sin(T.mul(3.1416).add(u.mul(22.0)))).mul(float(0.06).add(V.bands.y.mul(0.16)));
      const wet = step(el, 0.0), e = abs(el).add(wet.mul(sin(el.mul(90.0).add(T.mul(4.0))).mul(0.012)));
      v.assign(e.sub(hop.add(0.02)).div(0.17)); lit.assign(mix(float(1.0), float(0.3), wet));
    }).ElseIf(k.lessThan(3.5), () => {
      const down = float(0.12).sub(q.y).max(0.001), z = float(0.32).div(down);
      u.assign(q.x.mul(z).mul(0.16).add(0.5).add(floor(z.mul(0.8).sub(T.mul(0.35))).mul(0.17)));
      v.assign(fract(z.mul(0.8).sub(T.mul(0.35))).sub(0.5).mul(1.25).add(0.5));
      lit.assign(smoothstep(0.07, 0.24, down).mul(front));
    }).ElseIf(k.lessThan(4.5), () => {
      const y = el.sub(0.12).div(0.24), roll = asin(clamp(y, -1.0, 1.0)).div(3.14159);
      const row = roll.mul(3.0).add(T.mul(0.4));
      u.addAssign(floor(row).mul(0.31)); v.assign(select(abs(y).lessThan(1.0), fract(row), float(-1.0)));
      lit.assign(sqrt(max(float(1.0).sub(y.mul(y)), 0.0)));
    }).Else(() => {
      const row = floor(el.add(0.12).div(0.22)), way = mod(row, 2.0).mul(2.0).sub(1.0);
      u.assign(az.div(6.28318).mul(2.0).add(T.mul(way.mul(0.04).add(row.mul(0.012)))));
      v.assign(select(row.greaterThan(-0.5).and(row.lessThan(2.5)), fract(el.add(0.12).div(0.22)).sub(0.12).div(0.76), float(-1.0)));
      lit.assign(select(row.equal(1.0), float(1.0), float(0.45)));
    });
    const inside = step(0.0, v).mul(step(v, 1.0)).mul(lit);
    // (level(0): the wrap round the back would otherwise pick the smallest copy, a grey seam.)
    const tx = texture(V.scroll, vec2(fract(u), v)).level(0);
    return tx.rgb.mul(tx.a).mul(inside).mul(float(0.8).add(U.kick.mul(0.5))).mul(1.6).add(paletteAt(u.add(T.mul(0.1))).mul(tx.a).mul(inside).mul(0.3));
  });
  // 21 Spectrum: the classic bar analyser round the horizon, with its reflection below.
  on(21, () => {
    const sb = azP.div(3.14159).mul(48.0), sbi = floor(sb);
    const k = mod(sbi, 3.0);
    const lv = select(k.lessThan(0.5), V.bands.x, select(k.lessThan(1.5), V.bands.y, V.bands.z))
      .mul(float(0.55).add(hash(sbi.add(floor(T.mul(7.0)))).mul(0.45)));
    const h = float(0.03).add(lv.mul(0.45));
    const ae = abs(el);
    const bar = step(ae, h).mul(smoothstep(0.5, 0.36, abs(fract(sb).sub(0.5))));
    const seg = step(0.3, fract(ae.mul(60.0)));
    return paletteAt(sbi.div(48.0).add(U.hue.mul(0.5))).mul(bar).mul(seg).mul(mix(float(0.3), float(1.0), smoothstep(-0.08, 0.08, el))).mul(ae.div(h).add(0.4));
  });
  // 22 Checker tunnel: falling down a chequered tube round your gaze; the bass speeds the fall.
  on(22, () => {
    const tu = qa.div(6.28318).mul(10.0).add(T.mul(0.08));
    // (Depth runs on a clock that only moves forward, faster with the bass: a kick added straight
    // to it shoved the tube on and let it slide back, a rocking that looked janky.)
    const tv = float(0.6).div(qr.add(0.04)).add(V.twPhase.mul(1.3));
    const chk = abs(step(0.5, fract(tu)).sub(step(0.5, fract(tv))));
    return paletteAt(floor(tv).mul(0.07).add(U.hue)).mul(chk.mul(0.75).add(0.12)).mul(smoothstep(0.0, 0.5, qr)).mul(front).mul(0.8);
  });
  // 23 Copper bars: Amiga raster bars bouncing up and down the sky.
  on(23, () => {
    // Five ways: level; leaning, and turning; bent into waves; rings round your gaze; crossing in two sets.
    const acc = vec3(0.0).toVar(), k = V.demo.y, lean = T.mul(0.21), along = el.toVar(), other = el.toVar();
    If(k.greaterThan(0.5), () => {
      If(k.lessThan(1.5), () => { along.assign(q.y.mul(cos(lean)).add(q.x.mul(sin(lean)))); other.assign(along); })
        .ElseIf(k.lessThan(2.5), () => { along.addAssign(sin(az.mul(3.0).add(T.mul(1.3))).mul(float(0.06).add(V.bands.z.mul(0.12)))); other.assign(along); })
        .ElseIf(k.lessThan(3.5), () => { along.assign(qr.sub(0.65)); other.assign(along); })
        .Else(() => { along.assign(q.x); });
    });
    for (let i = 0; i < 6; i++) {
      const y = sin(T.mul(0.7 + i * 0.13).add(i * 1.1)).mul(0.55);
      const x = (i % 2 ? along : other).sub(y).div(0.05);
      const bar = exp(x.mul(x).negate());
      acc.addAssign(paletteAt(float(i / 6).add(U.hue)).mul(pow(bar, 0.7)).mul(float(0.5).add(bar.mul(0.8))));
    }
    return acc.mul(float(0.6).add(U.kick.mul(0.5)));
  });
  // 24 Synthwave sun: a striped sun sinking into the horizon ahead of you, swelling with the bass.
  on(24, () => {
    const dA = atan(sin(az.sub(V.gazeAz)), cos(az.sub(V.gazeAz)));
    const rho = length(vec2(dA, el.sub(0.14)));
    const R = float(0.3).mul(float(1.0).add(V.bands.y.mul(0.2)).add(U.kick.mul(0.05)));
    const disk = smoothstep(R, R.sub(0.008), rho);
    const cut = mix(float(1.0), step(0.38, fract(float(0.14).sub(el).mul(24.0).sub(T.mul(0.5)))), step(el, 0.14));
    const sun = mix(vec3(1.0, 0.85, 0.25), vec3(1.0, 0.18, 0.55), smoothstep(0.44, -0.16, el)).mul(disk).mul(cut).mul(1.3);
    const halo = exp(rho.sub(R).max(0.0).mul(-7.0)).mul(0.35).mul(float(1.0).sub(disk));
    return sun.add(mix(vec3(1.0, 0.3, 0.6), paletteAt(rho), 0.3).mul(halo)).mul(smoothstep(-0.04, 0.01, el));
  });
  // 25 Metaballs: five blobs orbiting your gaze, swelling with the bass, merging and parting.
  on(25, () => {
    const field = float(0.0).toVar();
    for (let i = 0; i < 5; i++) {
      const c = vec2(cos(T.mul(0.5 + i * 0.11).add(i * 1.3)), sin(T.mul(0.7 + i * 0.13).add(i * 2.1))).mul(0.5);
      const r = float(0.11 + i * 0.01).mul(float(1.0).add(V.bands.y.mul(0.7)).add(U.kick.mul(0.3)));
      const dd = q.sub(c);
      field.addAssign(r.mul(r).div(dot(dd, dd).add(0.0001)));
    }
    const edge = smoothstep(0.25, 0.0, abs(field.sub(1.0)));
    const fill = smoothstep(0.9, 1.6, field);
    return paletteAt(field.mul(0.15).add(U.hue)).mul(edge.mul(1.2).add(fill.mul(0.35))).mul(front);
  });
  // 26 Julia set: its shape is steered by the melody's pitch, so the tune bends the fractal.
  on(26, () => {
    const a = V.pitches.x.mul(0.21).add(T.mul(0.04));
    const c = vec2(cos(a), sin(a)).mul(0.7885);
    const ca = cos(T.mul(0.05)), sa = sin(T.mul(0.05));
    const z = vec2(q.x.mul(ca).sub(q.y.mul(sa)), q.x.mul(sa).add(q.y.mul(ca))).mul(1.5).toVar();
    const n = float(0.0).toVar();
    Loop(28, () => {
      z.assign(clamp(vec2(z.x.mul(z.x).sub(z.y.mul(z.y)), z.x.mul(z.y).mul(2.0)).add(c), -100.0, 100.0)); // (escaped: kept finite)
      n.addAssign(step(dot(z, z), 4.0));
    });
    const f = n.div(28.0);
    return paletteAt(f.mul(1.5).add(U.hue)).mul(pow(f, 1.6)).mul(1.4).mul(front).mul(smoothstep(1.8, 1.1, qr));
  });
  // 27 Stained glass: cells on the sky with glowing leading; cells flash on the hats.
  on(27, () => {
    const p = d.mul(5.0).add(vec3(0.0, T.mul(0.05), 0.0));
    const f1 = nearCell(p);
    const lead = smoothstep(0.5, 0.8, f1);
    const cellId = floor(p.add(0.5));
    const flash = step(0.82, hash(cellId.dot(vec3(1.0, 57.0, 113.0)).add(floor(T.mul(6.0))))).mul(U.hat.add(0.15));
    return paletteAt(hash(cellId.dot(vec3(7.0, 3.0, 11.0))).add(U.hue)).mul(float(1.0).sub(lead).mul(flash.mul(0.9).add(0.12))).add(vec3(lead.mul(0.25)));
  });
  // 28 Moire: two sets of rings drifting through each other.
  on(28, () => {
    const p1 = vec2(sin(T.mul(0.23)), cos(T.mul(0.17))).mul(0.35), p2 = vec2(cos(T.mul(0.19)), sin(T.mul(0.29))).mul(0.35);
    const m = sin(length(q.sub(p1)).mul(70.0).sub(T.mul(2.0))).mul(sin(length(q.sub(p2)).mul(70.0).sub(T.mul(2.3))));
    return paletteAt(length(q.sub(p1)).add(U.hue)).mul(smoothstep(0.2, 0.9, m)).mul(0.7).mul(front).mul(smoothstep(2.2, 0.6, qr));
  });
  // 29 Lissajous: the oscilloscope classic, its frequencies picked by the melody and bass notes.
  on(29, () => {
    const fa = V.figure.x, fb = V.figure.y;
    const dmin = float(9.0).toVar();
    Loop(120, ({ i }) => {
      const sP = float(i).div(120.0).mul(6.28318);
      const p = vec2(sin(fa.mul(sP).add(T.mul(0.6))), sin(fb.mul(sP))).mul(0.62);
      dmin.assign(min(dmin, length(q.sub(p))));
    });
    return paletteAt(T.mul(0.05).add(U.hue)).mul(smoothstep(0.014, 0.0, dmin).mul(1.6).add(smoothstep(0.08, 0.0, dmin).mul(0.25))).mul(front).mul(float(0.7).add(V.bands.z));
  });
  // 30 Hex pulse: a honeycomb in front of you; each kick sends a ripple out through the cells.
  on(30, () => {
    const hs = q.mul(7.0);
    const r = vec2(1.0, 1.732), h = r.mul(0.5);
    const a = mod(hs, r).sub(h), b = mod(hs.sub(h), r).sub(h);
    const gv = select(dot(a, a).lessThan(dot(b, b)), a, b);
    const id = hs.sub(gv);
    const hd = max(dot(abs(gv), normalize(vec2(1.0, 1.732))), abs(gv).x);
    const x = length(id).div(7.0).sub(V.kickT.mul(1.2)).div(0.09);
    const ring = exp(x.mul(x).negate()).mul(exp(V.kickT.mul(-1.2)));
    return paletteAt(length(id).mul(0.04).add(U.hue)).mul(smoothstep(0.42, 0.5, hd).mul(0.35).add(ring.mul(float(0.5).sub(hd)).mul(2.5))).mul(front);
  });
  // 31 Galaxy: a spiral turning overhead, its stars thickening with the pads.
  on(31, () => {
    const ra = acos(clamp(d.y, -1.0, 1.0));
    const th = atan(d.z, d.x);
    const arms = sin(th.mul(3.0).sub(log2(ra.add(0.02)).mul(4.0)).add(T.mul(0.4)));
    const spiral = pow(arms.mul(0.5).add(0.5), 4.0).mul(smoothstep(1.3, 0.05, ra));
    const dust = step(0.985, hash(floor(d.mul(240.0)).dot(vec3(1.0, 57.0, 113.0)))).mul(spiral.add(0.1));
    return paletteAt(ra.mul(0.6).add(U.hue)).mul(spiral.mul(V.pad.mul(0.8).add(0.35))).add(vec3(dust.mul(1.4)));
  });
  // 32 Lasers: fans of beams from below the horizon, sweeping; the snare fires them.
  on(32, () => {
    const acc = float(0.0).toVar();
    for (let o = -1; o <= 1; o++) {
      const dA = atan(sin(az.sub(V.gazeAz).sub(o * 0.7)), cos(az.sub(V.gazeAz).sub(o * 0.7)));
      const v = vec2(dA, el.add(0.3));
      for (let k = 0; k < 7; k++) {
        const ph = float(-1.0 + k * 0.33).add(sin(T.mul(1.1 + o * 0.3).add(k)).mul(0.25));
        const dist = abs(v.x.mul(cos(ph)).sub(v.y.mul(sin(ph))));
        const along = v.x.mul(sin(ph)).add(v.y.mul(cos(ph)));
        acc.addAssign(exp(dist.mul(-260.0)).mul(step(0.0, along)).mul(smoothstep(1.6, 0.0, along)));
      }
    }
    return paletteAt(el.mul(0.5).add(U.hue)).mul(acc).mul(U.snare.mul(1.6).add(0.25));
  });
  // 33 Truchet: arcs tiled in front of you that flip, tile by tile, on the beat.
  on(33, () => {
    const p = q.mul(6.0);
    const cid = floor(p);
    const flip = step(0.5, hash(cid.dot(vec2(1.0, 57.0)).add(floor(T.mul(2.0)))));
    const f = fract(p);
    const ff = vec2(mix(f.x, float(1.0).sub(f.x), flip), f.y);
    const dd = min(abs(length(ff).sub(0.5)), abs(length(ff.sub(1.0)).sub(0.5)));
    return paletteAt(hash(cid.dot(vec2(3.0, 7.0))).add(U.hue)).mul(smoothstep(0.07, 0.0, dd)).mul(front).mul(smoothstep(2.2, 0.5, qr));
  });
  // 34 Fire: flames licking up from the horizon, as tall as the bass and the energy.
  on(34, () => {
    const n = mx_noise_float(vec3(azP.mul(5.0), el.mul(7.0).sub(T.mul(2.4)), T.mul(0.3)));
    const top = float(0.06).add(V.bands.y.mul(0.25)).add(U.energy.mul(0.15));
    const f = clamp(top.sub(el).div(top).add(n.mul(0.45)), 0.0, 1.0).mul(smoothstep(-0.08, 0.0, el));
    return mix(mix(vec3(0.9, 0.12, 0.02), vec3(1.0, 0.85, 0.35), f), paletteAt(f.add(U.hue)), 0.25).mul(pow(f, 2.0)).mul(1.5);
  });
  // 35 Caustics: light through water rippling across the sky, brightening with the pads.
  on(35, () => {
    const p = d.xz.div(d.y.add(1.2)).mul(6.0);
    const ii = p.toVar();
    const c = float(1.0).toVar();
    for (let n = 0; n < 4; n++) {
      const tt = T.mul(0.35).mul(1.0 - 3.5 / (n + 1));
      ii.assign(p.add(vec2(cos(tt.sub(ii.x)).add(sin(tt.add(ii.y))), sin(tt.sub(ii.y)).add(cos(tt.add(ii.x))))));
      c.addAssign(float(1.0).div(length(vec2(p.x.div(sin(ii.x.add(tt)).div(0.005)), p.y.div(cos(ii.y.add(tt)).div(0.005))))));
    }
    const cc = pow(abs(float(1.17).sub(pow(clamp(c.div(4.0), 0.0, 3.0), 1.4))), 8.0); // (c can reach infinity)
    return mix(vec3(0.1, 0.5, 0.7), paletteAt(cc.add(U.hue)), 0.5).mul(clamp(cc, 0.0, 2.0)).mul(V.pad.mul(0.8).add(0.3)).mul(smoothstep(-0.2, 0.3, el));
  });
  // 36 Rotozoomer: a plaid that spins and zooms in front of you, kicked round on the beat.
  on(36, () => {
    const an = T.mul(0.3).add(V.soft.z);
    const zm = float(1.6).add(sin(T.mul(0.4)).mul(0.8)).add(U.kick.mul(0.3));
    const p = vec2(q.x.mul(cos(an)).sub(q.y.mul(sin(an))), q.x.mul(sin(an)).add(q.y.mul(cos(an)))).mul(zm).mul(4.0);
    // Four cloths: plaid, chequers, dots and bricks.
    const k = V.demo.z, pat = sin(p.x).mul(sin(p.y)).add(sin(p.x.mul(0.5).add(p.y.mul(0.5))).mul(0.5)).toVar(), c = p.div(3.14159);
    If(k.greaterThan(0.5), () => {
      If(k.lessThan(1.5), () => { pat.assign(smoothstep(-0.12, 0.12, sin(p.x).mul(sin(p.y)))); })
        .ElseIf(k.lessThan(2.5), () => { pat.assign(smoothstep(0.42, 0.3, length(fract(c).sub(0.5)).sub(V.bands.y.mul(0.1))).mul(hash(floor(c).dot(vec2(1.0, 57.0)).add(500.0)).mul(0.6).add(0.4))); })
        .Else(() => { const row = floor(c.y.mul(1.6)), b = vec2(fract(c.x.mul(0.8).add(mod(row, 2.0).mul(0.5))), fract(c.y.mul(1.6))); pat.assign(step(0.06, b.x).mul(step(0.1, b.y)).mul(hash(floor(c.x.mul(0.8).add(mod(row, 2.0).mul(0.5))).add(row.mul(31.0)).add(900.0)).mul(0.8).add(0.2))); });
    });
    return paletteAt(pat.mul(0.3).add(U.hue)).mul(smoothstep(-0.1, 0.4, pat).mul(0.7).add(0.1)).mul(front).mul(smoothstep(2.4, 0.6, qr));
  });
  // 37 Light rain: columns of falling light, as bright as the melody is loud.
  on(37, () => {
    const cx = azP.div(3.14159).mul(80.0), ci = floor(cx);
    const sp = float(0.25).add(hash(ci).mul(0.5));
    const head = float(1.3).sub(fract(hash(ci.add(5.0)).mul(7.0).add(T.mul(sp).mul(0.5))).mul(2.6));
    const tail = el.sub(head);
    const trail = step(0.0, tail).mul(exp(tail.mul(-5.0))).mul(smoothstep(0.5, 0.25, abs(fract(cx).sub(0.5))));
    const glyph = step(0.35, hash(ci.add(floor(el.mul(40.0))).add(floor(T.mul(3.0)))));
    return mix(vec3(0.3, 1.0, 0.5), paletteAt(ci.mul(0.01).add(U.hue)), 0.5).mul(trail.mul(glyph.mul(0.6).add(0.4))).mul(V.bands.z.mul(1.2).add(0.2));
  });
  // 43 Atom: the atomic age's favourite picture. Three orbits round a nucleus that throbs with the
  // bass; the electrons speed up with the energy and flare on the hats.
  on(43, () => {
    const acc = vec3(0.0).toVar();
    const nucR = float(0.06).mul(float(1.0).add(V.bands.y.mul(0.8)).add(U.kick.mul(0.3)));
    for (let k = 0; k < 3; k++) {
      const ang = T.mul(0.05).add(k * 1.0472);
      const ca = cos(ang), sa = sin(ang);
      const p = vec2(q.x.mul(ca).add(q.y.mul(sa)), q.y.mul(ca).sub(q.x.mul(sa)));
      const e = length(p.div(vec2(0.55, 0.16)));
      const ring = smoothstep(0.07, 0.0, abs(e.sub(1.0)));
      const th = T.mul(float(1.4 + k * 0.35).mul(float(1.0).add(U.energy))).add(k * 2.0);
      const dd = length(p.sub(vec2(cos(th).mul(0.55), sin(th).mul(0.16))));
      const electron = smoothstep(0.028, 0.0, dd).mul(1.6).add(exp(dd.mul(-28.0)).mul(float(0.3).add(U.hat.mul(0.6))));
      acc.addAssign(paletteAt(float(k / 3).add(U.hue)).mul(ring.mul(0.45).add(electron)));
    }
    const nucleus = smoothstep(nucR, nucR.mul(0.5), qr).mul(1.5).add(exp(qr.mul(-9.0)).mul(0.35));
    return acc.add(paletteAt(U.hue.add(0.5)).mul(nucleus)).mul(front);
  });
  // 44 Oil wheel: the 60s liquid light show, coloured oils squeezed between glass on a projector,
  // all the way round you. The bass presses the glass; the blobs swim, merge and split.
  on(44, () => {
    const sw = T.mul(0.12);
    const p = d.mul(float(1.6).add(V.bands.y.mul(0.3)));
    const w1 = vec3(mx_noise_float(p.add(vec3(0.0, sw, 0.0))), mx_noise_float(p.add(vec3(5.2, 1.3, sw))), mx_noise_float(p.add(vec3(sw, 9.1, 2.7))));
    const n = mx_noise_float(p.add(w1.mul(float(1.2).add(V.bands.y.mul(0.9)))).add(vec3(0.0, 0.0, sw)));
    const cells = n.mul(2.4).add(U.hue);
    const f = fract(cells);
    const rim = smoothstep(0.0, 0.07, f).mul(smoothstep(1.0, 0.93, f));
    const lens = float(0.7).add(smoothstep(-0.3, 0.4, n).mul(0.3));
    return pow(paletteAt(floor(cells).mul(0.27).add(U.hue)), vec3(1.8)).mul(1.4).mul(rim).mul(lens).mul(float(0.65).add(V.pad.mul(0.5)).add(U.kick.mul(0.15)));
  });
  // 45 Fireworks: shells going up all round the sky and bursting: rings of stars, peonies with
  // trails, golden willows drooping. A few go up on their own; most are cued (V.shells, set by the
  // visualiser from the score ahead): each rocket leaves the horizon RISE seconds early and bursts
  // exactly on its hit (a section change, a drop, a big snare, a cheering crowd).
  on(45, () => {
    const acc = vec3(0.0).toVar();
    const ce = cos(el);
    // One shell's burst: tau seconds since it burst (bt = 0..1 through its life).
    const burstAt = (dA: any, sEl: any, tau: any, bt: any, seed: any, willow: any, ringK: any, col: any) => {
      const R = float(0.15).add(hash(seed.add(0.31)).mul(0.17)).mul(float(1.0).sub(exp(tau.mul(-3.5))));
      const droop = tau.mul(tau).mul(float(0.02).add(willow.mul(0.05)));
      const v = vec2(dA, el.sub(sEl).add(droop));
      const r = length(v), a = atan(v.y, v.x);
      const N = floor(hash(seed.add(0.7)).mul(14.0)).add(18.0);
      const dAng = abs(fract(a.div(6.28318).mul(N).add(0.5)).sub(0.5)).mul(6.28318).div(N).mul(r);
      const tail = R.mul(mix(mix(float(0.55), float(0.15), willow), float(0.9), ringK));
      const streak = smoothstep(tail, R, r).mul(step(r, R.add(0.004))).mul(smoothstep(0.005, 0.0, dAng));
      const hr = r.sub(R);
      const head = exp(hr.mul(hr).add(dAng.mul(dAng)).mul(-30000.0));
      const crackle = mix(float(1.0), step(0.45, hash(floor(T.mul(25.0)).add(seed.mul(3.0)).add(floor(a.mul(N).div(6.28318))))), smoothstep(0.55, 0.85, bt));
      const live = step(0.0, tau).mul(step(bt, 1.0));
      const fade = pow(float(1.0).sub(clamp(bt, 0.0, 1.0)), 1.6).mul(live);
      const flash = exp(tau.mul(-9.0)).mul(exp(r.mul(-7.0))).mul(0.7).mul(live);
      return col.mul(streak.mul(0.9).add(head.mul(1.8)).mul(crackle).mul(fade).add(flash));
    };
    const rocketAt = (dA: any, rEl: any, on: any) => {
      // The rocket: a hot spark with a short fading trail beneath it.
      const dy = rEl.sub(el);
      const spark = exp(length(vec2(dA, dy)).mul(-260.0)).mul(1.5);
      const trail = exp(abs(dA).mul(-900.0)).mul(smoothstep(0.09, 0.0, dy)).mul(step(0.0, dy)).mul(0.5);
      return vec3(1.0, 0.85, 0.6).mul(spark.add(trail)).mul(on);
    };
    // Ambient shells on their own clocks.
    for (let i = 0; i < 8; i++) {
      const P = 1.4 + ((i * 0.618) % 1) * 1.6;
      const ph = T.div(P).add((i * 0.377) % 1);
      const n = floor(ph), f = fract(ph);
      const sAz = hash(n.mul(13.1).add(i * 7.3)).mul(6.28318).sub(3.14159);
      const sEl = hash(n.mul(5.7).add(i * 3.1)).mul(0.35).add(0.22);
      const kind = hash(n.mul(2.9).add(i * 1.7));
      const willow = step(0.72, kind), ringK = step(kind, 0.3);
      const col = mix(paletteAt(hash(n.mul(9.3).add(i))), vec3(1.0, 0.75, 0.35), willow.mul(0.8));
      const dA = atan(sin(az.sub(sAz)), cos(az.sub(sAz))).mul(ce);
      const lt = clamp(f.div(0.2), 0.0, 1.0);
      const rEl = sEl.mul(float(1.0).sub(float(1.0).sub(lt).mul(float(1.0).sub(lt))));
      acc.addAssign(rocketAt(dA, rEl, step(f, 0.2)));
      acc.addAssign(burstAt(dA, sEl, max(f.sub(0.2), 0.0).mul(P).sub(step(f, 0.2).mul(9.0)), clamp(f.sub(0.2).div(0.8), 0.0, 1.0), n.add(i * 0.31), willow, ringK, col));
    }
    // Cued shells: (burst time, azimuth, elevation, seed).
    for (let i = 0; i < V.shells.length; i++) {
      const sh = V.shells[i];
      const tau = T.sub(sh.x);
      const seed = sh.w;
      const kind = hash(seed.mul(2.9));
      const willow = step(0.72, kind), ringK = step(kind, 0.3);
      const col = mix(paletteAt(hash(seed.mul(9.3))), vec3(1.0, 0.75, 0.35), willow.mul(0.8));
      const dA = atan(sin(az.sub(sh.y)), cos(az.sub(sh.y))).mul(ce);
      const u = clamp(tau.div(SHELL_RISE).add(1.0), 0.0, 1.0);
      const rEl = mix(float(-0.03), sh.z, float(1.0).sub(float(1.0).sub(u).mul(float(1.0).sub(u))));
      acc.addAssign(rocketAt(dA, rEl, step(tau, 0.0).mul(step(float(-SHELL_RISE), tau))));
      acc.addAssign(burstAt(dA, sh.z, tau, tau.div(2.6), seed, willow, ringK, col).mul(1.3));
    }
    return acc.mul(float(0.8).add(U.kick.mul(0.6))).mul(smoothstep(-0.05, 0.02, el));
  });
  // 46 LED wall: a festival screen round the horizon, a coarse grid of LEDs with a new pattern
  // every couple of seconds: chevrons racing, a VU wall, a sweep on the beat, a strobing checker.
  on(46, () => {
    const gx = az.div(6.28318).add(0.5).mul(200.0), gy = el.add(0.02).div(0.5).mul(16.0);
    const inWall = step(0.0, gy).mul(step(gy, 16.0));
    const cx = floor(gx), cy = floor(gy);
    const led = smoothstep(0.45, 0.25, length(fract(vec2(gx, gy)).sub(0.5)));
    const u = cx.div(200.0), v = cy.div(16.0);
    const prog = mod(floor(T.mul(0.5)), 4.0);
    const chev = step(0.5, fract(abs(fract(u.mul(16.0)).sub(0.5)).mul(2.0).add(v.mul(1.5)).sub(T.mul(2.0))));
    const k3 = mod(cx, 3.0);
    const lv = select(k3.lessThan(0.5), V.bands.x, select(k3.lessThan(1.5), V.bands.y, V.bands.z)).mul(float(0.6).add(hash(cx.add(floor(T.mul(8.0)))).mul(0.4)));
    const vu = step(v, lv.mul(1.3));
    const sweep = step(abs(v.sub(U.beatPhase)), 0.12).add(U.kick.mul(0.4));
    const chk = abs(step(0.5, fract(u.mul(20.0))).sub(step(0.5, fract(v.mul(3.0).add(floor(T.mul(2.0)).mul(0.5))))));
    const pat = select(prog.lessThan(0.5), chev, select(prog.lessThan(1.5), vu, select(prog.lessThan(2.5), sweep, chk)));
    const col = paletteAt(u.mul(3.0).add(v.mul(0.3)).add(U.hue));
    return col.mul(pat.mul(float(0.6).add(U.kick.mul(0.8))).add(0.05)).mul(led).mul(inWall).mul(1.3);
  });
  // 47 Twister: the Amiga classic, a square bar twisting like rubber in front of you. The bass
  // wrings it harder; each face takes its own colour, shaded by how square-on it turns.
  on(47, () => {
    const acc = vec3(0.0).toVar();
    // (Upright, lying down, or slowly turning end over end; or a pair.)
    const k = V.demo.w, th = select(k.lessThan(0.5), float(0.0), select(k.lessThan(1.5), float(1.5708), select(k.lessThan(2.5), T.mul(0.23), float(0.0))));
    const qx0 = q.x.mul(cos(th)).add(q.y.mul(sin(th))), y = q.y.mul(cos(th)).sub(q.x.mul(sin(th)));
    const qx = select(k.greaterThan(2.5), abs(qx0).sub(0.62), qx0);
    // The bass spins it faster (twPhase only ever moves forward); the twist along the bar changes
    // only slowly. (The bass used to change the twist itself, which slid the faces up and down the
    // bar and back again: under the tunnel look those faces became rings rocking in and out.)
    const a = V.twPhase.add(y.mul(float(2.0).add(sin(T.mul(0.13)).mul(0.6))));
    const x = qx.sub(sin(y.mul(2.0).add(T)).mul(0.22));
    const w = float(0.34).mul(float(1.0).add(U.kick.mul(0.15)));
    for (let k = 0; k < 4; k++) {
      const a1 = a.add(k * 1.5708);
      const x1 = sin(a1).mul(w), x2 = sin(a1.add(1.5708)).mul(w);
      const inside = step(x1, x).mul(step(x, x2));
      const shade = x2.sub(x1).div(w.mul(1.414));
      const tt = x.sub(x1).div(max(x2.sub(x1), 0.0001));
      acc.addAssign(paletteAt(float(k * 0.25).add(U.hue)).mul(k % 2 ? 0.55 : 1.0).mul(inside).mul(float(0.2).add(shade.mul(0.9))).mul(float(0.8).add(sin(tt.mul(3.14159)).mul(0.3))));
    }
    // Longer than the turn it wraps through, with long soft fades at both ends: where the ends meet
    // they overlap, faded, instead of butting together in a hard seam.
    return acc.mul(smoothstep(2.4, 0.9, abs(y))).mul(front).mul(1.2);
  });
  // 48 Kefrens bars: one shaded bar drawn on every line without clearing the screen, each line a
  // little further along a sine, so the bars stack into a snaking ribbon. The melody bends it.
  on(48, () => {
    const col = vec3(0.0).toVar();
    const found = float(0.0).toVar();
    // (Down the screen, across it, from both sides at once, or up.)
    const kk = V.demo.w, qk = select(kk.lessThan(0.5), q, select(kk.lessThan(1.5), vec2(q.y, q.x), select(kk.lessThan(2.5), vec2(abs(q.x).sub(0.45), q.y), vec2(q.x, q.y.negate())))).div(1.5).toVar();
    const top = float(0.55);
    const r0 = top.sub(qk.y);
    Loop(40, ({ i }) => {
      If(found.lessThan(0.5), () => {
        const rr = r0.sub(float(i).mul(0.02));
        If(rr.greaterThanEqual(0.0), () => {
          const X = sin(rr.mul(5.0).add(T.mul(1.7))).mul(0.42).add(sin(rr.mul(11.0).sub(T.mul(1.1))).mul(0.2));
          const dx = abs(qk.x.sub(X));
          If(dx.lessThan(0.05), () => {
            const g2 = float(1.0).sub(dx.div(0.05));
            col.assign(paletteAt(rr.mul(0.5).add(U.hue)).mul(float(0.25).add(pow(g2, 0.7).mul(1.1))).add(vec3(pow(g2, 8.0).mul(0.5))));
            found.assign(1.0);
          });
        });
      });
    });
    return col.mul(step(r0, 1.7)).mul(front);
  });
  // 49 Dot sphere: a globe of dots in 3D, spinning and melting into a torus and back; near dots
  // big and bright, far ones small and dim, all pumping on the kick.
  on(49, () => {
    const acc = vec3(0.0).toVar();
    const m = sin(T.mul(0.3)).mul(0.5).add(0.5);
    const ry = T.mul(0.7), rx = T.mul(0.4);
    const cy = cos(ry), sy = sin(ry), cx = cos(rx), sx = sin(rx);
    Loop(96, ({ i }) => {
      const fi = float(i);
      const t = fi.add(0.5).div(96.0);
      const ph = fi.mul(2.39996);
      const z = float(1.0).sub(t.mul(2.0));
      const rs = sqrt(max(float(1.0).sub(z.mul(z)), 0.0));
      const sph = vec3(cos(ph).mul(rs), z, sin(ph).mul(rs));
      const ta = floor(fi.div(8.0)).mul(0.5236), tb = mod(fi, 8.0).mul(0.7854);
      const rr = float(0.7).add(cos(tb).mul(0.3));
      const tor = vec3(cos(ta).mul(rr), sin(tb).mul(0.3), sin(ta).mul(rr));
      const p0 = mix(sph, tor, m);
      const p1 = vec3(p0.x.mul(cy).sub(p0.z.mul(sy)), p0.y, p0.x.mul(sy).add(p0.z.mul(cy)));
      const p = vec3(p1.x, p1.y.mul(cx).sub(p1.z.mul(sx)), p1.y.mul(sx).add(p1.z.mul(cx)));
      const persp = float(1.0).div(float(2.6).sub(p.z));
      const proj = p.xy.mul(persp).mul(3.5);
      const size = persp.mul(0.072).mul(float(1.0).add(U.kick.mul(0.5)));
      const dd = length(q.sub(proj));
      const dotv = smoothstep(size, size.mul(0.3), dd).mul(float(0.35).add(p.z.add(1.0).mul(0.35)));
      acc.assign(max(acc, paletteAt(p.y.mul(0.3).add(U.hue)).mul(dotv).mul(1.5)));
    });
    return acc.mul(front);
  });
  // 50 Unlimited bobs: a shaded ball tracing a figure whose trail never clears, the newest on
  // top, like the old trick of drawing into screens that are never wiped.
  on(50, () => {
    const col = vec3(0.0).toVar();
    const found = float(0.0).toVar();
    const fa = float(1.3);
    const L = normalize(vec3(-0.5, 0.5, 0.7));
    Loop(48, ({ i }) => {
      If(found.lessThan(0.5), () => {
        const tt = T.sub(float(i).mul(0.035));
        // Five figures: the wandering loop, a rose, a spring, a figure of eight, a spirograph.
        const k = V.demo.z, pos = vec2(sin(tt.mul(fa)).mul(0.8).add(sin(tt.mul(0.37)).mul(0.22)), sin(tt.mul(1.7).add(0.5)).mul(0.6)).toVar();
        If(k.greaterThan(0.5), () => {
          If(k.lessThan(1.5), () => { const r = cos(tt.mul(2.5)).mul(0.75); pos.assign(vec2(cos(tt), sin(tt)).mul(r)); })
            .ElseIf(k.lessThan(2.5), () => { pos.assign(vec2(sin(tt.mul(0.45)).mul(0.95).add(cos(tt.mul(5.0)).mul(0.14)), sin(tt.mul(5.0)).mul(0.42))); })
            .ElseIf(k.lessThan(3.5), () => { pos.assign(vec2(sin(tt.mul(1.4)).mul(1.0), sin(tt.mul(2.8)).mul(0.45))); })
            .Else(() => { pos.assign(vec2(cos(tt), sin(tt)).mul(0.45).add(vec2(cos(tt.mul(-3.6)), sin(tt.mul(-3.6))).mul(0.26))); });
        });
        const dv = q.sub(pos).div(0.09);
        const dist = length(dv);
        If(dist.lessThan(1.0), () => {
          const nz = sqrt(max(float(1.0).sub(dist.mul(dist)), 0.0));
          const lit = max(dot(vec3(dv.x, dv.y, nz), L), 0.0);
          col.assign(paletteAt(tt.mul(0.05).add(U.hue)).mul(float(0.2).add(lit.mul(0.9))).add(vec3(pow(lit, 24.0).mul(0.9))));
          found.assign(1.0);
        });
      });
    });
    return col.mul(front);
  });
  // 41 Glitterball: the light its mirrors throw round the room (the ball itself is a mesh). Worked backwards: for this
  // spot on the wall, which way would a mirror have to face to send each lamp here, and is there one that does?
  on(41, () => {
    // The room: a round hall with a floor and a ceiling, the ball hanging in the middle of it.
    const across = float(24.0).div(max(length(d.xz), 0.02)), up = select(d.y.lessThan(0.0), float(5.5), float(13.0)).div(max(abs(d.y), 1e-3));
    const far = min(across, up), P = d.mul(far), out41 = vec3(0.0).toVar(), to = P.sub(V.ball), away = length(to), w0 = to.div(away).toVar();
    GLITTER_LAMPS.forEach((l, i) => {
      const L = normalize(vec3(...l)), h = normalize(w0.add(L).add(1e-4)), t = mirrorTile(spinY(h, V.glitter.x.negate())), n = spinY(t.n, V.glitter.x);
      const r = n.mul(dot(n, L).mul(2.0)).sub(L), e = w0.sub(r), size = float(0.027);
      const spot = smoothstep(size, size.mul(0.45), length(e)).add(exp(dot(e, e).div(size.mul(size)).mul(-0.5)).mul(0.25));
      // (Not every mirror is clean enough to throw one, or the walls would be nothing but spots.)
      const lit = smoothstep(-0.02, 0.02, V.glitter.z.mul(i ? 0.34 : 0.75).sub(fract(t.id.mul(7.3))));
      out41.addAssign(mix(vec3(1.0), paletteAt(float(i * 0.27).add(U.hue)), i ? 0.8 : 0.25).mul(spot).mul(lit).mul(fract(t.id.mul(13.7)).mul(0.9).add(0.45)));
    });
    // Haze: faint shafts fanning out from the ball, turning with it.
    const bd = normalize(V.ball), side = normalize(cross(bd, vec3(0.0, 1.0, 0.0))), top = cross(side, bd), q2 = vec2(dot(d, side), dot(d, top)), an = atan(q2.y, q2.x), rr = length(q2);
    const ray = softSharp(vec2(an.div(6.28318).mul(3.0).add(V.glitter.x.mul(0.16)), 0.37)).r.mul(softSharp(vec2(an.div(6.28318).mul(5.0).sub(V.glitter.x.mul(0.11)), 0.71)).g);
    const shafts = smoothstep(0.22, 0.5, ray).mul(exp(rr.mul(-2.6))).mul(step(0.0, dot(d, bd))).mul(0.3);
    // A beam for the eyes (only with ?eyes; V.beam: how far round it has still to swing, how bright): it goes through your gaze on the snare.
    const beamFor = () => {
    const gq = vec2(dot(V.gaze, side), dot(V.gaze, top)), turn = an.sub(atan(gq.y, gq.x.add(1e-4))).sub(V.beam.x), off = atan(sin(turn), cos(turn));
    const beam = exp(off.mul(off).mul(rr.mul(rr)).mul(-900.0)).add(exp(off.mul(off).mul(-90.0)).mul(0.22)).mul(exp(rr.mul(-0.9))).mul(step(0.0, dot(d, bd))).mul(V.beam.y);
    return mix(vec3(1.0, 0.95, 0.85), paletteAt(U.hue.add(0.3)), 0.35).mul(beam).mul(0.8);
    };
    const wall = mix(paletteAt(U.hue.add(0.15)), vec3(1.0, 0.72, 0.42), smoothstep(1.2, 3.0, V.glitter.w).mul(0.8)).mul(exp(away.mul(-0.09)).mul(0.22).add(0.012));
    return out41.mul(float(1.5).add(V.glitter.y.mul(0.9))).mul(float(30.0).div(away.add(12.0))).add(wall.add(paletteAt(U.hue.add(0.3)).mul(shafts)).mul(V.glitter.w)).add(EYES ? beamFor() : vec3(0.0));
  });
  return out;
}

/** Where the glitterball's lamps are, seen from the ball. */
const GLITTER_LAMPS = [[0.55, 0.45, 0.7], [-0.85, 0.2, 0.45], [-0.2, 0.75, 0.6], [0.9, -0.15, -0.4]];
/** `v` turned about the upright by `a`, as an object's rotation.y does. */
const spinY = (v: any, a: any) => vec3(v.x.mul(cos(a)).add(v.z.mul(sin(a))), v.y, v.z.mul(cos(a)).sub(v.x.mul(sin(a))));
/** The little square mirror on the glitterball that `v` falls on: which way it faces (none are set quite true), where on it, and its number. */
const mirrorTile = (v0: any) => {
  const v = normalize(v0).toVar(), ROWS = 26.0;
  const la = asin(clamp(v.y, -1.0, 1.0)).div(3.14159).add(0.5).mul(ROWS), row = floor(min(la, ROWS - 0.01)).toVar(), lat = row.add(0.5).div(ROWS).sub(0.5).mul(3.14159);
  const cols = max(floor(cos(lat).mul(ROWS * 2.0)), 5.0).toVar(), lo = atan(v.z, v.x).div(6.28318).add(0.5).mul(cols), col = floor(min(lo, cols.sub(0.01))), lon = col.add(0.5).div(cols).sub(0.5).mul(6.28318);
  const id = hash(row.mul(131.0).add(col)).toVar(), j = vec3(id, fract(id.mul(57.31)), fract(id.mul(113.7))).sub(0.5).mul(0.055);
  return { n: normalize(vec3(cos(lat).mul(cos(lon)), sin(lat), cos(lat).mul(sin(lon))).add(j)).toVar(), at: vec2(fract(lo), fract(la)).sub(0.5), id };
};

/**
 * The glitterball: rows of small flat mirrors, each showing its own scrap of a dark room full of lamps, so that
 * as it turns they flash one after another. `spin` is how far it has turned: the spots on the walls (element 41)
 * come off these same mirrors.
 */
export function makeGlitterMaterial(opts: { tint?: any; flash?: any; spin?: any; lit?: any; wink?: any } = {}): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial();
  const tintU = opts.tint ?? vec3(0.35, 0.3, 0.5), flashU = opts.flash ?? float(0.0), spin = opts.spin ?? float(0.0), litU = opts.lit ?? float(1.0), winkU = opts.wink ?? float(0.0);
  m.colorNode = Fn(() => {
    const t = mirrorTile(positionGeometry), n = spinY(t.n, spin), v = normalize(positionWorld.sub(cameraPosition));
    const r = v.sub(n.mul(dot(v, n).mul(2.0))).toVar(), up = r.y.mul(0.5).add(0.5);
    // The room in the mirror: dark below, tinted above, with a crowd of small lamps in it.
    const room = vec3(tintU).mul(up.mul(up).mul(0.5).add(0.05)).add(vec3(0.25, 0.1, 0.35).mul(up).mul(0.12)).add(softSharp(r.xy.mul(0.4)).r.sub(0.45).max(0.0).mul(vec3(tintU)).mul(0.9)).toVar();
    const rc = r.mul(7.0), cell = floor(rc), k = hash(dot(cell, vec3(1.0, 57.0, 113.0))), dotLamp = smoothstep(0.42, 0.12, length(fract(rc).sub(0.5))).mul(step(0.8, k));
    room.addAssign(mix(vec3(1.0, 0.92, 0.8), vec3(tintU).mul(2.2), fract(k.mul(31.0))).mul(dotLamp).mul(1.7));
    GLITTER_LAMPS.forEach((l, i) => {
      const a = max(dot(r, normalize(vec3(...l))), 0.0);
      room.addAssign(mix(vec3(1.0, 0.97, 0.92), vec3(tintU).mul(2.5), i ? 0.35 : 0.0).mul(pow(a, 220.0).mul(float(7.0).add(flashU.mul(5.0))).add(pow(a, 24.0).mul(0.35))));
    });
    // The wink: the mirrors that face you, some more than others.
    if (EYES) room.addAssign(vec3(1.0, 0.96, 0.88).mul(pow(max(dot(n, v).negate(), 0.0), 9.0)).mul(step(0.45, fract(t.id.mul(37.9)))).mul(winkU).mul(3.0));
    // Each mirror is a little silvered cushion with a dark line round it; those at the edge face away and dim.
    const e = max(abs(t.at.x), abs(t.at.y)), glue = smoothstep(0.47, 0.42, e), rim = smoothstep(0.34, 0.42, e).mul(glue);
    return room.mul(litU).mul(fract(t.id.mul(91.7)).mul(0.35).add(0.75)).mul(glue.mul(0.94).add(0.06)).add(vec3(tintU).mul(rim).mul(0.12).mul(litU));
  })();
  return m;
}

export { min, pow, normalWorld };
