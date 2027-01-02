// Do the train's notes land where wandering, flicking eyes have settled? Needs no graphics card: only the scheduler runs.
//   node try-train.mjs --eyes [--only settled,raw] [song.mp3]
import './shims';
import * as THREE from 'three/webgpu';
import '../../src/render/models-paper';
import { TRAIN_VR } from './train-pack';
import { makeRig } from '../../src/render/rig';
import { Spawner } from '../../src/render/spawner';
import { ClampedGaze } from '../../src/render/otherside';
import { SettledGaze } from '../../src/ui/eyes';
import { ASIDE } from './train';
import { HeadGaze, throughGlass } from './train-gaze';
import { Steady } from './steady';
import { Song } from './song';

const file = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--only'), rad = THREE.MathUtils.degToRad, deg = THREE.MathUtils.radToDeg, dt = 1 / 90;
const song = await Song.open(file); await song.heard;
const score = song.score, D = Math.min(score.track.durationSec, 150), W = TRAIN_VR.window!;
console.log(`${score.track.title}: ${Math.round(D)} s, ${score.events.length} sounds`);

/** `how`: what the scenery is timed to. */
function ride(name: string, how: 'settled' | 'steadied' | 'raw' | 'head') {
  const rig = makeRig(TRAIN_VR.rig); rig.setAspect(16 / 9); rig.attachScore(score); rig.depart(-1000); rig.go(0, 8);
  const cam = new THREE.PerspectiveCamera(105, 1, 0.05, 4000), sp = new Spawner(TRAIN_VR, rig, score, cam), head = new HeadGaze(W), gaze = new ClampedGaze(head, rad(70));
  const settled = new SettledGaze(), steady = new Steady(), v = new THREE.Vector3();
  let k = 7, spot = 0, seen = 0, changed = -9, next = 0; const rnd = () => ((k = (k * 48271) % 2147483647) / 2147483647);
  const off: Record<string, number[]> = {}, ms: Record<string, number[]> = {}; let slid = 0, slides = 0;
  const was = new Map<any, number>();
  sp.aside = Number(process.env.ASIDE ?? ASIDE);
  sp.reset(0);
  for (let s = 0; s < D; s += dt) {
    if (s >= next) { spot = rad(-35 + 70 * rnd()); seen = throughGlass(W, spot, 0, 0); changed = s; next = s + 6 + 6 * rnd(); }
    // Chase what passes for a third of a second, flick back; a tremble; a blink every few seconds.
    const saw = (s % 0.33) / 0.33 - 0.5, blink = s % 3.7 < 0.15, a = spot - rad(14) * saw + rad(1.2) * (rnd() - 0.5);
    const plain = blink ? null : { yaw: a, pitch: 0 }, g = steady.feed(v.set(Math.sin(a), 0, -Math.cos(a)), blink, dt), eye = g && { yaw: Math.atan2(g.x, -g.z), pitch: 0 };
    settled.feed(how === 'steadied' ? eye : plain, dt);
    head.feed(0, 0, how === 'head' ? null : how === 'raw' ? { yaw: a, pitch: 0, w: 1 } : { yaw: settled.yaw, pitch: 0, w: settled.w }, 0, 0, dt);
    cam.position.set(rig.travel(s), 2.7, 0); cam.updateMatrixWorld(true);
    sp.update(s, dt, gaze, Infinity, true);
    for (const l of (sp as any).live) if (l.tier === 1 && l.layer) {
      // (Scenery is fixed to the land: how fast does any of it in sight slide, to follow your eyes?)
      const x = l.obj.x, b = was.get(l); was.set(l, x);
      if (b !== undefined && Math.abs(Math.atan2(x - rig.travel(s), l.depth)) < rad(50)) { slides = Math.max(slides, Math.abs(x - b) / dt / l.depth); slid += Math.abs(x - b) > 1e-6 ? 1 : 0; }
      if (!(l.t > s - dt && l.t <= s) || s - changed < 3) continue;
      const dx = x - rig.travel(l.t), id = l.layer.layer.id;
      (off[id] ??= []).push(Math.abs(deg(Math.atan2(dx, l.depth) - seen))); (ms[id] ??= []).push((1000 * Math.abs(dx - l.depth * Math.tan(seen))) / rig.speedAt(s));
    }
    if (was.size > 4000) was.clear();
  }
  const q = (a: number[], f: number) => a.slice().sort((x, y) => x - y)[Math.floor(a.length * f)].toFixed(1);
  console.log(`\n${name} (fastest slide of anything in sight: ${deg(slides).toFixed(1)} degrees a second)`);
  for (const id in off) console.log(`  ${id}: ${off[id].length} notes, ${q(off[id], 0.5)} degrees from where the eyes rest (nine in ten within ${q(off[id], 0.9)}), ${q(ms[id], 0.5)} ms from its sound there (nine in ten within ${q(ms[id], 0.9)})`);
}
const WAYS = { settled: 'Timed to where the eyes settle', steadied: 'The same, steadied first as for the Minterator', raw: 'Timed to the raw eyes', head: 'Timed to the head only' };
// (--only raw,head does those; each takes some seconds, so a check can run them side by side.)
const at = process.argv.indexOf('--only'), only = at < 0 ? Object.keys(WAYS) : process.argv[at + 1].split(',');
for (const w of only) ride(WAYS[w as keyof typeof WAYS], w as any);
process.exit(0);
