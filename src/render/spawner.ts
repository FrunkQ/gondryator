// Mapping and spawning (spec sections 6 and 7): score events -> pack layers -> pooled objects,
// placed by the camera rig so each object crosses its slot in the frame exactly on its note.
// Top-tier objects are placed into where the viewer is (predicted to be) looking, and gently
// steered while in flight. The section-7 metric is measured here.

import { QUALITY, keep } from './quality';
import * as THREE from 'three/webgpu';
import type { Pack, PackLayer, MappingRule, RidgeLayer } from '../packs/types';
import { sampleEnvelope, type Envelope, type Score, type ScoreEvent } from '../score/types';
import type { CameraRig } from './rig';
import { shipyard } from './shipyard';
import { Pools, type PooledObject } from './pool';
import { getModel } from './models';
import { isWired } from './wires';
import type { EyeRest } from '../ui/eyes';
import type { Crossing, Hull, Lamp } from './crossing';
import type { House } from './house';
import { standing } from './harbour';
import { underHill } from './tunnel';
import { U } from './shaders';

/** The lamp on a model, for the water to mirror: where it is, and its light. */
const LAMP_OF: Record<string, [number, number, number, number, number]> = {
  'float-lantern': [0, 0.55, 2.6, 1.1, 0.3], 'sky-lantern': [0, 1, 3.6, 1.3, 0.35], 'channel-buoy': [0, 2.2, 1.6, 0.22, 0.12],
  'rowing-boat': [1.7, 1.75, 1.7, 0.85, 0.3], 'moored-yacht': [-0.3, 1.2, 1.9, 1, 0.38],
  'yacht': [0.2, 1.25, 1.7, 0.9, 0.35], 'trawler-blue': [2.2, 3.05, 1.9, 1, 0.38], 'trawler-red': [2.2, 3.05, 1.9, 1, 0.38], 'trawler-green': [2.2, 3.05, 1.9, 1, 0.38],
};

const WALL_LAMP: Record<string, [number, number, number]> = { 'tunnel-lamp': [2.5, 1.5, 0.68], 'tunnel-tube': [1.7, 2.2, 2.7], 'tunnel-signal': [1, 1, 1], 'tunnel-tag': [0.1, 0.16, 0.22] };
/** What the water mirrors of a thing afloat, as blocks: [middle, half its length, height, red, green, blue]. */
const BARGE = (r: number, g: number, b: number, load: number[]): number[][] => [[0, 11.8, 1.15, r, g, b], [1.4, 8, load[0], load[1], load[2], load[3]], [-9.2, 1.7, 3.1, 0.7, 0.66, 0.56]];
const SHIP = (r: number, g: number, b: number): number[][] => [[0, 6.8, 1.7, r, g, b], [1.9, 1.5, 3.8, 0.7, 0.66, 0.56]];
const HULL_OF: Record<string, number[][]> = {
  'barge': BARGE(0.02, 0.025, 0.03, [1.55, 0.1, 0.09, 0.05]), 'barge-blue': BARGE(0.015, 0.04, 0.09, [1.55, 0.5, 0.42, 0.26]),
  'barge-green': BARGE(0.02, 0.05, 0.03, [1.55, 0.04, 0.05, 0.06]), 'barge-boxes': BARGE(0.07, 0.02, 0.014, [2.5, 0.2, 0.11, 0.09]),
  'mooring-dolphin': [[0, 0.5, 3.3, 0.06, 0.045, 0.03]], 'channel-buoy': [[0, 0.55, 1.1, 0.5, 0.04, 0.02], [0, 0.25, 2.2, 0.5, 0.04, 0.02]],
  'workboat': [[0, 3.1, 0.9, 0.7, 0.66, 0.56], [0.9, 0.65, 1.9, 0.7, 0.66, 0.56]], 'swans': [[0, 0.6, 0.55, 0.85, 0.83, 0.75], [1.9, 0.55, 0.5, 0.85, 0.83, 0.75], [3.6, 0.4, 0.4, 0.85, 0.83, 0.75]],
  'trawler-blue': SHIP(0.014, 0.07, 0.13), 'trawler-red': SHIP(0.19, 0.024, 0.018), 'trawler-green': SHIP(0.027, 0.11, 0.06), 'yacht': [[0, 4.1, 1.1, 0.8, 0.76, 0.68], [0.9, 0.1, 11, 0.55, 0.55, 0.53]],
};

interface LayerState {
  layer: PackLayer;
  events: { e: ScoreEvent; tier: 1 | 2 | 3 }[];
  ptr: number;
  lead: number;
  /** Where (x) this layer's last full-size object landed, for `crowd`. */
  lastX?: number;
}

interface Live {
  obj: PooledObject;
  t: number;
  tier: 1 | 2 | 3;
  depth: number;
  despawnAt: number;
  layer: LayerState | null;
  baseX: number; // x at spawn (before steering)
  focusY: number;
  measured: boolean;
  /** Entry timing: how far the model's middle sits past its front edge (so the front enters on the beat). */
  xOff?: number;
  /** What it stands for, so that a page turn can give it another costume. */
  theme?: string; redress?: (theme: string) => PooledObject | null;
  /** Where on screen it lands on its sound (1 entry edge, 0 middle, -1 leaving edge), for the hit metric. */
  place?: number;
  /** It was placed for the eyes, at this angle: that is where the hit metric looks for it. */
  eyeYaw?: number;
}

export interface GazeSource {
  /** Smoothed yaw now, radians. */
  yaw: number;
  pitch: number;
  /** Smoothed yaw speed, radians per second. */
  yawVel: number;
  /** Predicted yaw `ahead` seconds from now. */
  predictYaw(ahead: number): number;
  /** Where the eyes have settled, when they are known apart from the head (ui/eyes.ts). */
  readonly eye?: EyeRest | null;
}

const tmpV = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpC = new THREE.Color();
const tmpQ = new THREE.Quaternion();

/** ?rare: every event a rare find, for looking at them. */
const ALL_RARE = new URLSearchParams(location.search).has('rare');

export function hash32(...xs: number[]): number {
  let h = 2166136261;
  for (const x of xs) {
    h ^= Math.floor(x * 1000) | 0;
    h = Math.imul(h, 16777619);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

export class Spawner {
  readonly pools: Pools;
  get group() { return this.pools.group; }
  private layers = new Map<string, LayerState>();
  private live: Live[] = [];
  private consumed = 0; // score.events consumed into layers
  private sectionsDone = 0;
  private sectionPtr = 0;
  private themeCache: string[] = [];
  private ambientCells = new Map<string, Live[]>();
  private want = new Set<string>();
  private camera: THREE.PerspectiveCamera;
  metric = { hits: 0, total: 0, recent: [] as boolean[], byLayer: {} as Record<string, [number, number]> };
  steering = true;
  /** Extra slide for things in view but off to the side of where the eyes rest (radians a second, at most), where it hardly shows: 0 is the website's. */
  aside = 0;
  /** How much in-view top-tier objects may follow a head turn (0 = never, 1 = fully). */
  followGain = Number(new URLSearchParams(location.search).get("follow") ?? 0.9);
  gazeSpawning = true;
  private lastS = -Infinity;

  private probe: THREE.PerspectiveCamera;

  /** `pools`: reuse the instanced meshes of an earlier spawner, so their shaders are not built again. */
  constructor(private pack: Pack, private rig: CameraRig, private score: Score, camera: THREE.PerspectiveCamera, material?: THREE.Material, pools?: Pools) {
    this.camera = camera;
    this.probe = camera.clone();
    this.pools = pools ?? new Pools(200, material ?? (pack.vehicle === 'ship' ? shipyard() : undefined));
    for (const l of pack.layers) this.layers.set(l.id, { layer: l, events: [], ptr: 0, lead: this.leadOf(l) });
    const models = new Set<string>();
    for (const l of pack.layers) for (const ms of [...Object.values(l.models), ...Object.values(l.rare?.models ?? {}), ...Object.values(l.crowd?.models ?? {})]) ms!.forEach(m => models.add(m));
    for (const a of pack.ambient) for (const ms of Object.values(a.models)) ms.forEach(m => models.add(m));
    if (pack.sectionEvents?.onNewSection) models.add(pack.sectionEvents.onNewSection);
    if (pack.sectionEvents?.onBreakdown) models.add(pack.sectionEvents.onBreakdown);
    for (const il of pack.idle ?? []) models.add(il.model);
    if (pack.contour) for (const ms of Object.values(pack.contour.models)) ms.forEach(m => models.add(m));
    for (const R of pack.ridges ?? []) for (const ms of Object.values(R.models)) ms.forEach(m => models.add(m));
    for (const c of [...Object.values(pack.crossing?.layers ?? {}), ...Object.values(pack.river ?? {}), ...Object.values(pack.tunnel ?? {})]) c.models.forEach(m => models.add(m));
    for (const c of Object.values(pack.house ?? {})) c.models.forEach(m => models.add(m));
    this.pools.warm([...models]);
  }

  private leadOf(l: Pack['layers'][number]) {
    const w = this.pack.crossing?.layers[l.id];
    return this.rig.leadTime(Math.max(l.depth + (l.depthJitter ?? 0), w ? w.depth + (w.jitter ?? 0) : 0));
  }

  get activeCount() { return this.live.length; }

  /** Recompute lead times after a resize (field of view changes how early things appear). */
  refreshLeads() {
    this.probe.fov = this.camera.fov; this.probe.aspect = this.camera.aspect; this.probe.updateProjectionMatrix();
    for (const ls of this.layers.values()) ls.lead = this.leadOf(ls.layer);
  }

  horizon() { let h = 0; for (const ls of this.layers.values()) h = Math.max(h, ls.lead); return h + 0.5; }

  /**
   * Events from `from` on were replaced in the score (auto-tune, deep listen): forget what was
   * queued from there and queue the new ones. Only safe beyond the horizon, where nothing has
   * been placed yet.
   */
  resync(from: number) {
    for (const ls of this.layers.values()) {
      let k = ls.events.length;
      while (k > ls.ptr && ls.events[k - 1].e.t >= from) k--;
      ls.events.length = k;
    }
    const ev = this.score.events;
    let i = 0;
    while (i < ev.length && ev[i].t < from) i++;
    this.consumed = i;
    this.ingest();
  }

  /** The water the line crosses in the song's breaks (render/crossing.ts), if this ride has any. */
  private crossing: Crossing | null = null;
  setCrossing(c: Crossing | null) {
    this.crossing = c;
    if (!c) return;
    // Scenery laid before the break was found makes way for the water.
    c.onChange = () => {
      for (const items of this.ambientCells.values()) for (let i = items.length - 1; i >= 0; i--) {
        const o = items[i].obj;
        if (c.wet(o.x, -o.z, 5)) { this.pools.release(o); items.splice(i, 1); }
      }
      this.themeCache.length = 0;
      // So do the notes already standing where a river has turned up: they are placed again as what they are beside it.
      const from = c.rivers.find(r => r.a > this.lastS + 4)?.a;
      if (from === undefined || !this.pack.river) return;
      for (let i = this.live.length - 1; i >= 0; i--) {
        const l = this.live[i];
        if (l.layer ? l.t < from - 0.03 : l.obj.model !== this.pack.sectionEvents?.onNewSection || l.t < from - 3) continue;
        this.pools.release(l.obj); this.live[i] = this.live[this.live.length - 1]; this.live.pop();
      }
      for (const ls of this.layers.values()) while (ls.ptr > 0 && ls.events[ls.ptr - 1].e.t >= from - 0.03) ls.ptr--;
    };
  }
  /** The haunted house the line runs through in the song's breaks (render/house.ts). */
  private house: House | null = null;
  setHouse(h: House | null) {
    this.house = h;
    h?.onChange.push(() => {
      if (this.house !== h) return;
      for (const items of this.ambientCells.values()) for (let i = items.length - 1; i >= 0; i--) {
        const o = items[i].obj;
        if (h.holds(o.x, -o.z, 3)) { this.pools.release(o); items.splice(i, 1); }
      }
    });
  }
  /** Lamps on the water, nearest first: it mirrors them. */
  lamps(camX: number): Lamp[] {
    const out: (Lamp & { d: number })[] = [];
    for (const l of this.live) {
      const o = l.obj, m = LAMP_OF[o.model];
      if (!m) continue;
      const night = U.night.value * o.grow;
      out.push({ x: o.x + m[0] * o.sx, y: o.y + m[1] * o.sy, z: o.z, r: m[2] * o.color.r * night, g: m[3] * o.color.g * night, b: m[4] * o.color.b * night, d: Math.abs(o.x - camX) - o.z });
    }
    return out.sort((a, b) => a.d - b.d);
  }

  /** The lamps on a tunnel's wall, for it to be lit by: each flares as it sounds, and burns on. */
  wallLamps(s: number): Lamp[] {
    const out: Lamp[] = [];
    for (const { obj: o, t } of this.live) {
      const c = WALL_LAMP[o.model];
      if (!c || s < t - 0.03) continue;
      const k = (0.65 + 1.6 * Math.exp(-(s - t) / 0.12)) * o.grow;
      out.push({ x: o.x, y: o.y, z: o.z + 0.25, r: c[0] * o.color.r * k, g: c[1] * o.color.g * k, b: c[2] * o.color.b * k });
    }
    return out.sort((a, b) => b.x - a.x);
  }

  /** What is floating near the line, for the water to mirror, nearest first. */
  afloat(camX: number): Hull[] {
    const out: Hull[] = [];
    for (const { obj: o } of this.live) for (const h of HULL_OF[o.model] ?? []) {
      if (o.x < camX - 30 || o.x > camX + 110) continue;
      out.push({ x: o.x + h[0] * o.sx, z: o.z, half: h[1] * o.sx, top: h[2] * o.sy * o.grow, r: h[3], g: h[4], b: h[5] });
    }
    return out.sort((a, b) => Math.abs(a.x - camX - 15) - a.z - Math.abs(b.x - camX - 15) + b.z);
  }

  /** The poles that carry wires, as they stand now (render/wires.ts). */
  poles() {
    this.wired.length = 0;
    for (const l of this.live) if (isWired(l.obj.model) && l.obj.vx === 0) this.wired.push(l.obj);
    for (const items of this.ambientCells.values()) for (const l of items) if (isWired(l.obj.model)) this.wired.push(l.obj);
    return this.wired;
  }
  private wired: PooledObject[] = [];

  /** Pull newly committed score events into layer queues. */
  private ingest() {
    const ev = this.score.events;
    for (; this.consumed < ev.length; this.consumed++) {
      const e = ev[this.consumed];
      const rule = this.ruleFor(e);
      if (!rule) continue;
      if (rule.every && rule.every > 1 && hash32(e.t) % rule.every !== 0) continue;
      const ls = this.layers.get(rule.layer);
      if (ls) ls.events.push({ e, tier: rule.tier });
    }
  }

  private ruleFor(e: ScoreEvent): MappingRule | null {
    for (const r of this.pack.mapping) {
      const m = r.match;
      if (m.stem && m.stem !== e.stem) continue;
      if (m.kind && m.kind !== e.kind) continue;
      if (m.minDur !== undefined && e.dur < m.minDur) continue;
      if (m.maxDur !== undefined && e.dur > m.maxDur) continue;
      if (m.minVel !== undefined && e.vel < m.minVel) continue;
      return r;
    }
    return null;
  }

  themeAt(t: number): string {
    if (this.pack.crossing && this.crossing?.at(t)) return this.pack.crossing.theme;
    if (this.pack.river && this.crossing?.riverAt(t)) return 'town';
    const secs = this.score.sections;
    const cycle = this.pack.themeCycle;
    if (secs.length === 0 || t < secs[0].t) return cycle[0];
    let i = 0;
    while (i + 1 < secs.length && secs[i + 1].t <= t) i++;
    while (this.themeCache.length <= i) {
      const k = this.themeCache.length;
      const forced = this.pack.themeBySection?.[secs[k].label];
      if (forced) { this.themeCache.push(forced); continue; }
      // A part of the song coming back (same group) goes back to the same place.
      const g = secs[k].group;
      const back = g === undefined ? -1 : secs.findIndex((x, j) => j < k && x.group === g && !this.pack.themeBySection?.[x.label]);
      if (back >= 0) { this.themeCache.push(this.themeCache[back]); continue; }
      // Next theme in the cycle after the last unforced one.
      let prev = -1;
      for (let j = k - 1; j >= 0; j--) {
        if (!this.pack.themeBySection?.[secs[j].label]) { prev = cycle.indexOf(this.themeCache[j]); break; }
      }
      this.themeCache.push(cycle[(prev + 1) % cycle.length]);
    }
    return this.themeCache[i];
  }

  /** Clear everything (seek). */
  reset(s: number) {
    for (const l of this.live) this.pools.release(l.obj);
    this.live.length = 0;
    for (const cell of this.ambientCells.values()) for (const l of cell) this.pools.release(l.obj);
    this.ambientCells.clear();
    for (const ls of this.layers.values()) {
      // First event that is still (or will be) in view.
      let lo = 0, hi = ls.events.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (ls.events[m].e.t + ls.lead < s) lo = m + 1; else hi = m; }
      ls.ptr = lo;
    }
    this.turn.at = -1e9;
    this.sectionPtr = 0;
    while (this.sectionPtr < this.score.sections.length && this.score.sections[this.sectionPtr].t + 12 < s) this.sectionPtr++;
    this.lastS = s;
  }

  update(s: number, dt: number, gaze: GazeSource, frontier: number, running: boolean) {
    this.ingest();
    if (this.pack.pageTurn) this.findTurn(s, frontier);
    const yawMax = THREE.MathUtils.degToRad(this.rig.spec.maxYaw);

    if (running) {
      // Spawn.
      for (const ls of this.layers.values()) {
        while (ls.ptr < ls.events.length) {
          const { e, tier } = ls.events[ls.ptr];
          if (e.t >= frontier) break;
          if (e.t - ls.lead > s) break;
          ls.ptr++;
          if (e.t + ls.lead < s) continue; // already gone by
          this.spawnEvent(ls, e, tier, s, gaze, yawMax);
        }
      }
      this.sectionEvents(s, frontier);
    }

    // Update live objects: steering, grow animation, movers, despawn, metric.
    const crossedFrom = this.lastS;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i];
      const o = l.obj;
      if (s > l.despawnAt || s < l.t - 30) {
        this.pools.release(o);
        this.live[i] = this.live[this.live.length - 1];
        this.live.pop();
        continue;
      }
      if (o.vx !== 0) o.x = l.baseX + o.vx * (s - o.t0);
      // (A late arrival grows in, finishing by its beat where there is time.)
      if (o.grow < 1) o.grow = Math.min(1, o.grow + dt / THREE.MathUtils.clamp(l.t - s, 0.15, 0.6));
      if (l.tier === 1 && this.steering && s < l.t) {
        const target = this.rig.travel(l.t) + l.depth * Math.tan(this.hitYaw(clampAbs(gaze.yaw, yawMax), gaze.eye)) + (l.xOff ?? 0);
        if (gaze.eye && gaze.eye.w > 0.5) l.eyeYaw = clampAbs(gaze.eye.yaw, yawMax);
        const onScreen = this.ndcX(o.x, l.focusY, o.z);
        const v = this.rig.speedAt(s);
        // Off screen the object can slide quickly (nobody sees it); in view, only subtly.
        // While the viewer turns their head everything is moving on screen anyway, so in-view
        // objects may follow the turn.
        const inView = Math.abs(onScreen) < 1.15;
        const side = this.aside && gaze.eye ? this.aside * THREE.MathUtils.smoothstep(Math.abs(Math.atan2(o.x - this.rig.travel(s), l.depth) - gaze.eye.yaw), 0.14, 0.5) : 0;
        const rate = (inView ? (0.05 + side) * l.depth + 0.08 * v + (this.followGain * Math.abs(gaze.yawVel) * l.depth) / Math.cos(gaze.yaw) ** 2 : 0.9 * l.depth + 0.5 * v) * dt;
        const dx = THREE.MathUtils.clamp(target - o.x, -rate, rate);
        o.x += dx;
      }
      // Section-7 metric: was the object in the central third at its event time?
      if (l.tier === 1 && !l.measured && crossedFrom < l.t && s >= l.t && running) {
        l.measured = true;
        if (s - l.t < 0.25) {
          // Project with the camera as it was exactly at the event time (frames are discrete).
          this.probe.quaternion.copy(this.camera.getWorldQuaternion(tmpQ));
          this.probe.position.set(this.rig.travel(l.t), this.rig.spec.eyeHeight, 0);
          this.probe.updateMatrixWorld(true);
          tmpV.set(o.x, l.focusY, o.z).project(this.probe);
          // At its sound: where the note aligner wanted it (just entering the view, in the middle,
          // or just leaving), give or take a third of the half-screen.
          const ax = Math.abs(tmpV.x), want = Math.abs(l.place ?? 1) * 0.9;
          // (Placed for the eyes: within a sixth of the picture of where they had settled.)
          const near = l.eyeYaw === undefined ? ax >= want - 0.33 && ax <= want + 0.25
            : Math.abs(tmpV.x - this.ndcOf(this.rig.travel(l.t) + l.depth * Math.tan(l.eyeYaw), l.focusY, o.z)) < 0.33;
          const hit = near && Math.abs(tmpV.y) <= 1 && tmpV.z < 1;
          this.metric.total++;
          if (hit) this.metric.hits++;
          const bl = (this.metric.byLayer[l.layer?.layer.id ?? '?'] ??= [0, 0]);
          bl[1]++; if (hit) bl[0]++;
          this.metric.recent.push(hit);
          if (this.metric.recent.length > 64) this.metric.recent.shift();
        }
      }
      if (this.pack.pageTurn) this.turnPage(l, s);
      this.pools.write(l.obj);
    }
    this.updateAmbient(s);
    if (this.pack.pageTurn && running) this.turnAmbient(s);
    this.pools.flush();
    this.lastS = s;
  }

  /** The page turn in hand (pack `pageTurn`): its beat, the length of one beat, and the world it brings. */
  private turn = { T: -1e9, beat: 0.5, theme: '', at: -1e9 };
  private findTurn(s: number, frontier: number) {
    const u = this.turn;
    if (Math.abs(s - u.at) < 0.05) return;
    u.at = s; u.T = -1e9;
    const secs = this.score.sections;
    for (let i = 1; i < secs.length; i++) {
      const t = secs[i].t;
      if (t - 1.4 > s || t > frontier) break;
      // (A drop is a turn too, even where the world stays: everything goes flat, then stands up on it.)
      if (this.themeAt(t) !== this.themeAt(secs[i - 1].t) || (secs[i].label === 'drop' && this.pack.ownMoments?.includes(this.themeAt(t)))) u.T = t;
    }
    u.theme = this.themeAt(Math.max(s, u.T));
    let bpm = 120;
    for (const q of this.score.tempo) if (q.t <= Math.max(s, u.T)) bpm = q.bpm;
    u.beat = THREE.MathUtils.clamp(60 / bpm, 0.35, 0.7);
  }
  /** The page turn under way at s, if there is one: the world it brings, and how far across it is (0..1). */
  pageAt(s: number, frontier: number) {
    if (!this.pack.pageTurn) return null;
    this.findTurn(s, frontier);
    const u = this.turn, left = (u.T - s) / u.beat;
    if (left <= 0 || left > 1.3 || u.theme === this.themeAt(s)) return null;
    return { theme: u.theme, k: 1 - left / 1.3 };
  }
  /** How far an object at x, `depth` out, is standing: down and up again in the beat before the turn, those ahead first. */
  private foldAt(x: number, depth: number, s: number) {
    const u = this.turn, left = (u.T - s) / u.beat;
    if (left > 1.6 || left < -0.6) return 1;
    const rank = THREE.MathUtils.clamp((x - this.rig.travel(s)) / (depth * 1.3 + 4), -1, 1);
    const k = 1.55 - left - (1 - rank) * 0.3; // 0 starts to fall, 0.4 flat, 0.55 begins to rise, 0.95 up
    if (k < 0) return 1;
    if (k < 0.4) return 1 - (k / 0.4) ** 2;
    if (k < 0.55) return 0;
    const r = (k - 0.55) / 0.4;
    return r < 1 ? r * r * (3 - 2 * r) : 1 + 0.09 * Math.sin((r - 1) * 5) * Math.exp(-(r - 1) * 2.5);
  }
  private turnPage(l: Live, s: number) {
    const u = this.turn;
    if (l.t < u.T) {
      const f = this.foldAt(l.obj.x, l.depth, s), flat = f < 0.02 || s >= u.T;
      if (flat && l.redress && l.theme !== u.theme) { l.obj = l.redress(u.theme) ?? l.obj; l.theme = u.theme; }
      l.obj.fold = f;
    } else {
      l.obj.fold = 1;
      // A pop-up stands up as it comes into view, and is full height on its note.
      if (this.pack.ownMoments?.includes(l.theme ?? '')) {
        const r = (s - l.t) / 0.16 + 1;
        l.obj.fold = r < 0 ? 0 : r < 1 ? r * r * (3 - 2 * r) : 1 + 0.12 * Math.sin((r - 1) * 2.6) * Math.exp(-(r - 1) * 0.9);
      }
    }
    // Trackside things bob on the later kicks.
    if (l.tier === 1 && l.layer?.layer.id === 'trackside' && s > l.t + 0.3 && this.pack.ownMoments?.includes(l.theme ?? '')) l.obj.fold *= 1 - 0.1 * U.kick.value;
  }
  private turnAmbient(s: number) {
    const left = (this.turn.T - s) / this.turn.beat;
    if (left > 1.6 || left < -3) return;
    for (const items of this.ambientCells.values()) for (const l of items) {
      if (l.t >= this.turn.T) continue;
      this.turnPage(l, s);
      this.pools.write(l.obj);
    }
  }

  /** Per ridge layer: which envelope samples belong to a held line long enough to show. */
  private ridgeMask: { mask: Uint8Array; done: number; runStart: number; last: number; gap: number; lo: number; hi: number }[] = [];

  private heldMask(R: RidgeLayer, ri: number, env: Envelope) {
    const st = (this.ridgeMask[ri] ??= { mask: new Uint8Array(0), done: 0, runStart: -1, last: 0, gap: 0, lo: 0, hi: 0 });
    const v = env.values, n = v.length;
    if (st.mask.length < n) { const m = new Uint8Array(Math.max(n, st.mask.length * 2)); m.set(st.mask); st.mask = m; }
    const minLen = Math.round(R.minDur * env.rate);
    for (let i = st.done; i < n; i++) {
      // A line continues while the pitch is there and moves smoothly (a slide, not a leap);
      // dropouts of up to 80 ms don't break it.
      if (v[i] <= 0) {
        if (st.runStart >= 0 && ++st.gap > 4) st.runStart = -1;
        if (st.runStart < 0) continue;
      } else {
        const smooth = st.runStart >= 0 && Math.abs(v[i] - st.last) < 1.2;
        if (!smooth) { st.runStart = i; st.lo = st.hi = v[i]; }
        st.lo = Math.min(st.lo, v[i]); st.hi = Math.max(st.hi, v[i]);
        st.last = v[i]; st.gap = 0;
      }
      // Only lines that actually glide: a steady note is a single object, not a ridge.
      if (st.runStart >= 0 && i - st.runStart + 1 >= minLen && st.hi - st.lo >= 0.8) {
        // A gliding line: mark the whole run so far.
        for (let k = i; k >= st.runStart && !st.mask[k]; k--) st.mask[k] = 1;
      }
    }
    st.done = n;
    return st.mask;
  }

  private updateRidge(R: RidgeLayer, ri: number, camX: number, want: Set<string>) {
    const env = this.score.envelopes[R.pitch];
    if (!env || !env.values.length) return;
    const mask = this.heldMask(R, ri, env);
    const known = env.values.length / env.rate;
    const rest = THREE.MathUtils.degToRad(this.rig.spec.startYaw ?? 0);
    const ahead = R.depth * Math.tan(this.hitYaw(rest));
    const reach = Math.min(1400, R.depth * 1.6 + 100);
    const c0 = Math.floor((camX - reach) / R.spacing), c1 = Math.floor((camX + reach) / R.spacing);
    for (let c = c0; c <= c1; c++) {
      const key = 'ridge' + ri + ':' + c;
      if (this.ambientCells.has(key)) { want.add(key); continue; }
      const x = c * R.spacing;
      // The pitch at the moment this stretch comes into view.
      const t = this.rig.timeAtTravel(x - ahead);
      if (t < 0.5 || t >= known) continue;
      const i = Math.min(env.values.length - 1, Math.round(t * env.rate));
      if (!mask[i] || this.crossing?.wet(x, R.depth, 6)) continue;
      want.add(key);
      let r = hash32(c, ri, 777);
      const rnd = () => ((r = Math.imul(r ^ (r >>> 15), 2246822507) >>> 0), (r & 0xffff) / 0x10000);
      const theme = this.themeAt(t);
      const models = R.models[theme] ?? Object.values(R.models)[0];
      const o = this.pools.acquire(models[Math.floor(rnd() * models.length)]);
      const items: Live[] = [];
      if (o) {
        const semis = env.values[i] - R.pitchCenter;
        o.x = x; o.z = -(R.depth + (rnd() - 0.5) * 3);
        o.sx = o.sz = 0.92 + rnd() * 0.16;
        if (R.float) { o.y = Math.max(0.5, R.float.y + semis * R.float.perSemitone); o.sy = 1; }
        else { o.y = 0; o.sy = THREE.MathUtils.clamp(1 + semis * (R.heightPerSemitone ?? 0.05), R.minScale ?? 0.3, R.maxScale ?? 2.5); }
        o.rotY = 0; o.grow = 1;
        const tints = R.tints?.[theme];
        if (tints) o.color.set(tints[Math.floor(rnd() * tints.length)]); else o.color.setRGB(1, 1, 1);
        this.pools.write(o);
        const l: Live = { obj: o, t, tier: 3, depth: R.depth, despawnAt: Infinity, layer: null, baseX: x, focusY: 0, measured: true, theme };
        l.redress = th => this.pools.swap(l.obj, (R.models[th] ?? models)[0]);
        items.push(l);
      }
      this.ambientCells.set(key, items);
    }
  }

  /**
   * The angle an object must be at when its sound plays, for a gaze at `yaw`: by default the
   * leading edge of the view, so it comes into sight on the beat and everything behind it is
   * history; with the rig's `hitCurve`, wherever the note aligner puts it for that gaze.
   * When the eyes are known apart from the head (`eye`), it is where they have settled; `share` is
   * how much of the way there a thing goes (all the way for the notes you are watching).
   */
  private hitYaw(yaw: number, eye?: EyeRest | null, share = 1) {
    let hit = yaw + (this.rig.hitAngle?.(yaw) ?? 0);
    if (eye) hit += (clampAbs(eye.yaw, THREE.MathUtils.degToRad(this.rig.spec.maxYaw)) - hit) * eye.w * share;
    return THREE.MathUtils.clamp(hit, -1.35, 1.35);
  }

  /** Across the picture (-1..1) as the probe camera sees it: the view exactly at a note. */
  private ndcOf(x: number, y: number, z: number) { return tmpN.set(x, y, z).project(this.probe).x; }

  private ndcX(x: number, y: number, z: number) {
    tmpV.set(x, y, z).project(this.camera);
    return tmpV.z > 1 ? 99 : tmpV.x;
  }

  private spawnEvent(ls: LayerState, e: ScoreEvent, tier: 1 | 2 | 3, s: number, gaze: GazeSource, yawMax: number) {
    // The detail governor (render/quality.ts) thins the background tiers on a struggling machine;
    // the notes you are watching (tier 1) always come.
    if (tier === 3 && !keep(hash32(Math.round(e.t * 1000), 17))) return;
    if (tier === 2 && QUALITY.density < 0.6 && !keep(hash32(Math.round(e.t * 1000), 29) + 500)) return;
    const L = ls.layer;
    const bore = this.pack.tunnel ? this.crossing?.bore : null, within = !!bore && e.t > bore.a - 0.05 && e.t < bore.b - 0.05;
    if (within && !this.pack.tunnel![L.id]) return;
    const over = within ? this.pack.tunnel![L.id] : this.pack.crossing && this.crossing?.at(e.t) ? this.pack.crossing.layers[L.id] : this.pack.river && this.crossing?.riverAt(e.t) ? this.pack.river[L.id] : this.house?.layerFor(L.id, e.t);
    const theme = this.themeAt(e.t);
    let models = L.models[theme] ?? Object.values(L.models)[0];
    // Same musical content -> same object: hash pitch, kind and position in the bar.
    let h = hash32(e.kind.length, e.pitch ?? 0, e.step ?? 0, Math.round(e.vel * 4));
    if (L.vary && e.bar !== undefined) {
      // A new deal every few bars, now and then from another theme's kit (pack layer `vary`).
      const stretch = Math.floor(e.bar / L.vary.bars), d = hash32(stretch, 53);
      h = hash32(h, stretch);
      if ((d % 1000) / 1000 < (L.vary.borrow ?? 0)) {
        const others = Object.entries(L.models).filter(([k, v]) => k !== theme && v?.length).map(([, v]) => v!);
        if (others.length) models = others[(d >>> 10) % others.length];
      }
    }
    let model = models[h % models.length];
    const rare = L.rare?.models[theme];
    if (rare?.length) {
      // A rare find: keyed by when the note falls, so the same song turns up the same surprises.
      const r = hash32(Math.round(e.t * 8), h, 31);
      if ((r % 10000) / 10000 < (ALL_RARE ? 1 : L.rare!.chance)) model = rare[(r >>> 14) % rare.length];
    }
    if (over) model = over.models[h % over.models.length];
    // Decluttering: in a busy passage, a note landing close behind the layer's last big object
    // gets a small one, so every beat still shows but the window isn't a wall of buildings.
    let crowdScale = 1;
    const at = this.rig.travel(e.t), crowd = L.crowd?.models[theme];
    if (!over && crowd?.length && ls.lastX !== undefined && Math.abs(at - ls.lastX) < L.crowd!.gap) {
      model = crowd[h % crowd.length];
      crowdScale = L.crowd!.scale ?? 1;
    } else ls.lastX = at;
    const o = this.pools.acquire(model);
    if (!o) return;
    const jitter = L.depthJitter ? ((hash32(h, 7) % 1000) / 1000 - 0.5) * 2 * L.depthJitter : 0;
    const semis = e.pitch !== null ? THREE.MathUtils.clamp(e.pitch - (L.pitchCenter ?? 60), -14, 18) : 0;
    const depth = over && over.depth < 8 ? over.depth : over ? Math.max(over.from ?? 13.5, over.depth + (hash32(Math.round(e.t * 1000), 7) % 1000 / 500 - 1) * (over.jitter ?? 0) + semis * (over.pitchDepth ?? 0)) : L.depth + jitter;
    // Tier 1 follows the viewer's gaze, tier 2 half way, tier 3 the resting view.
    let yaw = THREE.MathUtils.degToRad(this.rig.spec.startYaw ?? 0);
    const eye = this.gazeSpawning && tier !== 3 ? gaze.eye : null, share = tier === 1 ? 1 : 0.5;
    if (this.gazeSpawning) {
      const lead = Math.max(0, e.t - s);
      if (tier === 1) yaw = clampAbs(gaze.predictYaw(Math.min(lead, 1.5)), yawMax);
      else if (tier === 2) yaw = 0.5 * (yaw + clampAbs(gaze.predictYaw(Math.min(lead, 1.5)), yawMax));
    }
    this.rig.placeFor(e.t, depth, this.hitYaw(yaw, eye, share), tmpV);
    // (Nothing else stands in the hill a tunnel goes through.)
    if (bore && (within ? tmpV.x > bore.xb - 0.8 || tmpV.x < bore.xa + 0.8 : underHill(bore, tmpV.x, -tmpV.z, 2))) { this.pools.release(o); return; }
    o.x = tmpV.x; o.y = over ? Math.max(0, (over.y ?? 0) + semis * (over.pitchY ?? 0)) : (L.y ?? 0) + (this.crossing ? standing(this.crossing.list, this.crossing.slope, o.x, -tmpV.z) : 0); o.z = tmpV.z;
    const vel = Math.round(e.vel * 10) / 10;
    const sc = (over ? over.scale ?? 1 : L.scale ?? 1) * (1 + (L.scaleByVel ?? 0) * (vel - 0.5)) * crowdScale;
    o.sx = sc; o.sy = sc; o.sz = sc;
    if (!over && L.pitchCenter !== undefined && e.pitch !== null) o.sy *= THREE.MathUtils.clamp(1 + (e.pitch - L.pitchCenter) * (L.heightPerSemitone ?? 0.05), 0.35, 2.6);
    if (over?.length) o.sx = THREE.MathUtils.clamp((e.dur * this.rig.speedAt(e.t) * 0.85) / over.length, 0.5, 1.5) * sc;
    if (!over && L.lengthByDur && (!L.stretch || L.stretch.includes(model))) {
      // Duration -> length: a note lasting d seconds is about as long as the stretch of line
      // the train covers in d seconds, so consecutive notes make a continuous row.
      const bbw = getModel(model).boundingBox!;
      const width = bbw.max.x - bbw.min.x;
      const len = THREE.MathUtils.clamp(e.dur * this.rig.speedAt(e.t) * L.lengthByDur, 3, 40);
      o.sx = THREE.MathUtils.clamp(len / width, 0.75 * sc, 1.5 * sc);
    }
    o.rotY = L.depth > 100 ? ((h % 100) / 100 - 0.5) * 0.6 : 0;
    const tints = over ? over.tints : L.tints?.[theme];
    if (tints) o.color.set(tints[(h >>> 8) % tints.length]); else o.color.setRGB(1, 1, 1);
    const late = s > e.t - ls.lead + 0.2;
    o.grow = late ? 0 : 1;
    const bb = getModel(model).boundingBox!;
    const top = bb.max.y * o.sy;
    const focusY = THREE.MathUtils.clamp(this.rig.spec.eyeHeight, 0.3, Math.max(0.3, top * 0.9));
    // Entry timing: the front of the model (its -x end, the first to come into view) is what
    // arrives on the beat, so a long note streams in for as long as it lasts. When the hit is the
    // leaving edge, it is the tail (the +x end, the last to go) that leaves on the beat; in the
    // middle, the model's middle.
    const place = (this.rig.hitPlaceAt?.(yaw) ?? 1) * (1 - (eye ? eye.w * share : 0)); // (at the eyes, the middle of it lands)
    const xOff = place > 0 ? Math.max(0, -bb.min.x) * o.sx * place : place < 0 ? -Math.max(0, bb.max.x) * o.sx * -place : 0;
    o.x += xOff;
    const float = L.float?.[theme], bob = (hash32(Math.round(e.t * 1000), 41) % 1000) / 1000;
    if (float && !over) o.y = float.y[0] + bob * (float.y[1] - float.y[0]) + semis * (float.perSemitone ?? 0);
    if (float?.scale && !over) { o.sx *= float.scale; o.sy *= float.scale; o.sz *= float.scale; }
    const small = crowdScale !== 1 || (!!crowd?.length && ls.lastX !== at);
    const live: Live = { obj: o, t: e.t, tier, depth, theme, despawnAt: e.t + (place !== 0 || eye ? 2 * ls.lead + (2 * Math.abs(xOff)) / Math.max(1, this.rig.speedAt(e.t)) : ls.lead) + 0.5, layer: ls, baseX: o.x, focusY: focusY + Math.max(0, o.y), measured: false, xOff, place, eyeYaw: eye && eye.w > 0.5 ? clampAbs(eye.yaw, yawMax) : undefined };
    if (this.pack.pageTurn) live.redress = th => {
      const ms = (small ? L.crowd?.models[th] : undefined) ?? L.models[th];
      const m = ms?.[h % ms.length], n = m && this.pools.swap(live.obj, m), fl = L.float?.[th], tt = L.tints?.[th];
      if (!n) return null;
      const k = (fl?.scale ?? 1) / (L.float?.[live.theme ?? '']?.scale ?? 1);
      n.sy *= k; n.sx = n.sz *= k; // (a stretched row goes back to its own length, then takes the note's)
      if (L.lengthByDur && (!L.stretch || L.stretch.includes(m))) {
        const b = getModel(m).boundingBox!;
        n.sx = THREE.MathUtils.clamp(THREE.MathUtils.clamp(e.dur * this.rig.speedAt(e.t) * L.lengthByDur, 3, 40) / (b.max.x - b.min.x), 0.75 * sc, 1.5 * sc);
      }
      n.y = fl ? fl.y[0] + bob * (fl.y[1] - fl.y[0]) + semis * (fl.perSemitone ?? 0) : 0;
      if (tt) n.color.set(tt[(h >>> 8) % tt.length]); else n.color.setRGB(1, 1, 1);
      return n;
    };
    this.live.push(live);
    if (this.pack.pageTurn) this.turnPage(live, s);
    this.pools.write(live.obj);
  }

  private sectionEvents(s: number, frontier: number) {
    const secs = this.score.sections;
    const se = this.pack.sectionEvents;
    if (!se) return;
    while (this.sectionPtr < secs.length) {
      const sec = secs[this.sectionPtr];
      if (sec.t >= frontier || sec.t - 9 > s) break;
      this.sectionPtr++;
      if (sec.t + 9 < s) continue;
      // (A crossing is event enough: no train or bridge gets between you and the water.)
      if (this.crossing?.list.some(c => sec.t > c.a - 3 && sec.t < c.b + 3) || this.crossing?.rivers.some(c => sec.t > c.a - 3 && sec.t < c.b + 1)) continue;
      if (this.crossing?.bore && sec.t > this.crossing.bore.a - 5 && sec.t < this.crossing.bore.b + 5) continue;
      if (sec.label === 'breakdown' && se.onBreakdown) {
        // A train passes on the next track, its middle crossing the window a beat after the section starts.
        const tm = sec.t + 1.5;
        const xm = this.rig.travel(tm);
        const n = 7, carLen = 24.6, vx = -30, depth = se.breakdownDepth ?? 4.3;
        for (let i = 0; i < n; i++) {
          const o = this.pools.acquire(se.onBreakdown);
          if (!o) break;
          const base = xm + (i - (n - 1) / 2) * carLen;
          o.x = base; o.z = -depth; o.y = 0; o.sx = o.sy = o.sz = 1; o.vx = vx; o.t0 = tm; o.grow = 1;
          o.color.setRGB(1, 1, 1);
          this.live.push({ obj: o, t: tm, tier: 3, depth, despawnAt: tm + 8, layer: null, baseX: base, focusY: 2, measured: true });
        }
      } else if (this.sectionPtr > 1 && se.onNewSection) {
        const o = this.pools.acquire(se.onNewSection);
        if (!o) continue;
        o.x = this.rig.travel(sec.t); o.z = 0; o.y = 0; o.sx = o.sy = o.sz = 1; o.grow = 1;
        o.color.setRGB(1, 1, 1);
        this.live.push({ obj: o, t: sec.t, tier: 3, depth: 0, despawnAt: sec.t + 9, layer: null, baseX: o.x, focusY: 8, measured: true });
      }
    }
  }

  /** Somewhere no background scenery may stand, if there is such a place (a track bed). */
  keepOff: ((x: number, depth: number) => boolean) | null = null;
  // Ambient scenery: deterministic per 100 m cell of travel, themed by when the train passes.
  private updateAmbient(s: number) {
    const camX = this.rig.travel(s);
    const want = this.want;
    want.clear();
    this.pack.ambient.forEach((a, ai) => {
      const cell = 100;
      const reach = Math.min(1400, a.depthMax * 1.6 + 100);
      const c0 = Math.floor((camX - reach) / cell), c1 = Math.floor((camX + reach) / cell);
      for (let c = c0; c <= c1; c++) {
        const key = ai + ':' + c;
        want.add(key);
        if (this.ambientCells.has(key)) continue;
        const t = this.rig.timeAtTravel(c * cell + cell / 2);
        const theme = t < 0 ? this.pack.themeCycle[0] : this.themeAt(t);
        const dens = a.density[theme] ?? 1;
        const items: Live[] = [];
        let r = hash32(c, ai, 99);
        const rnd = () => ((r = Math.imul(r ^ (r >>> 15), 2246822507) >>> 0), (r & 0xffff) / 0x10000);
        const R = a.run, count = R ? Math.round(cell / R.step) : Math.floor(dens * QUALITY.density + rnd()); // (the detail governor thins it)
        const models = a.models[theme] ?? Object.values(a.models)[0];
        for (let k = 0; k < count; k++) {
          if (R && (hash32(Math.floor((c * count + k) / R.block), 77) & 0xffff) / 0x10000 >= dens * (0.4 + 0.6 * Math.min(1, QUALITY.density))) continue;
          const o = this.pools.acquire(models[Math.floor(rnd() * models.length)]);
          if (!o) break;
          o.x = c * cell + (R ? (k + 0.5) * R.step : rnd() * cell);
          o.z = -(a.depthMin + rnd() * (a.depthMax - a.depthMin));
          const [s0, s1] = a.scale ?? [1, 1];
          const sc = s0 + rnd() * (s1 - s0);
          if (this.crossing?.wet(o.x, -o.z, R ? R.step / 2 + 2 : 5) || this.house?.holds(o.x, -o.z, 3) || this.keepOff?.(o.x, -o.z)) { this.pools.release(o); continue; }
          if (this.crossing) o.y = standing(this.crossing.list, this.crossing.slope, o.x, -o.z);
          o.sx = o.sz = sc; o.sy = sc * (0.85 + rnd() * 0.3); o.rotY = R ? 0 : rnd() * 6.28; o.grow = 1;
          if (R) o.sy = 1;
          tmpC.setHSL(0.18 + rnd() * 0.08, 0.15, 0.85 + rnd() * 0.15);
          o.color.copy(tmpC);
          this.pools.write(o);
          const l: Live = { obj: o, t, tier: 3, depth: -o.z, despawnAt: Infinity, layer: null, baseX: o.x, focusY: 0, measured: true, theme };
          const pick = rnd();
          if (a.float?.[theme]) { o.y = a.float[theme]![0] + pick * (a.float[theme]![1] - a.float[theme]![0]); this.pools.write(o); }
          l.redress = th => {
            const ms = a.models[th], n = ms && this.pools.swap(l.obj, ms[Math.floor(pick * ms.length)]), fl = a.float?.[th];
            if (n) n.y = fl ? fl[0] + pick * (fl[1] - fl[0]) : 0;
            return n || null;
          };
          items.push(l);
        }
        this.ambientCells.set(key, items);
      }
    });
    // The contour skyline: one model every few metres, as tall as the melody is high when you pass it.
    const C = this.pack.contour, contour = this.score.envelopes.contour;
    if (C && contour && contour.values.length) {
      const known = contour.values.length / contour.rate;
      const reach = Math.min(1400, C.depth * 1.6 + 100);
      const c0 = Math.floor((camX - reach) / C.spacing), c1 = Math.floor((camX + reach) / C.spacing);
      for (let c = c0; c <= c1; c++) {
        const key = 'contour:' + c;
        if (this.ambientCells.has(key)) { want.add(key); continue; }
        let r = hash32(c, 4321);
        const rnd = () => ((r = Math.imul(r ^ (r >>> 15), 2246822507) >>> 0), (r & 0xffff) / 0x10000);
        const x = c * C.spacing + (rnd() - 0.5) * C.spacing * 0.3;
        // Its height is the melody at the moment it comes into view (resting gaze).
        const rest = THREE.MathUtils.degToRad(this.rig.spec.startYaw ?? 0);
        const t = this.rig.timeAtTravel(x - C.depth * Math.tan(this.hitYaw(rest)));
        if (t < 0.5 || t >= known) continue; // only where the music is known
        want.add(key);
        const theme = this.themeAt(t);
        const models = C.models[theme] ?? Object.values(C.models)[0];
        const o = this.pools.acquire(models[Math.floor(rnd() * models.length)]);
        const items: Live[] = [];
        if (o) {
          const k = sampleEnvelope(contour, t), rise = sampleEnvelope(this.score.envelopes.rise, t);
          o.x = x; o.y = C.y ?? 0; o.z = -(C.depth + (rnd() - 0.5) * 4);
          o.sx = o.sz = 0.9 + rnd() * 0.2;
          o.sy = (C.minScale + (C.maxScale - C.minScale) * k) * (1 + (C.riseBoost ?? 0) * rise);
          o.rotY = 0; o.grow = 1;
          const tints = C.tints?.[theme];
          if (tints) o.color.set(tints[Math.floor(rnd() * tints.length)]); else o.color.setRGB(1, 1, 1);
          this.pools.write(o);
          items.push({ obj: o, t, tier: 3, depth: C.depth, despawnAt: Infinity, layer: null, baseX: x, focusY: 0, measured: true });
        }
        this.ambientCells.set(key, items);
      }
    }
    (this.pack.ridges ?? []).forEach((R, ri) => this.updateRidge(R, ri, camX, want));
    // Idle scenery before the music: evenly spaced, unsynced, never past where the music starts.
    const idleLimit = this.rig.travel(-0.5);
    const synced = this.rig.travel(0) > this.rig.travel(-1); // going
    (this.pack.idle ?? []).forEach((il, ii) => {
      const reach = Math.min(1200, il.depth * 5.7 + 30);
      const c0 = Math.floor((camX - reach) / il.spacing), c1 = Math.floor((camX + reach) / il.spacing);
      for (let c = c0; c <= c1; c++) {
        const key = 'idle' + ii + ':' + c;
        let r = hash32(c, ii, 1234);
        const rnd = () => ((r = Math.imul(r ^ (r >>> 15), 2246822507) >>> 0), (r & 0xffff) / 0x10000);
        const x = c * il.spacing + (il.jitter ? (rnd() - 0.5) * il.jitter : 0);
        if (synced && x > idleLimit) continue;
        if (x < 20 && !this.rig.departed) continue; // keep the first station clear
        want.add(key);
        if (this.ambientCells.has(key)) continue;
        const items: Live[] = [];
        if (rnd() < (il.chance ?? 1)) {
          const o = this.pools.acquire(il.model);
          if (o) {
            o.x = x; o.z = -il.depth; o.sx = o.sy = o.sz = 1; o.grow = 1;
            o.color.setRGB(1, 1, 1);
            this.pools.write(o);
            items.push({ obj: o, t: 0, tier: 3, depth: il.depth, despawnAt: Infinity, layer: null, baseX: x, focusY: 0, measured: true });
          }
        }
        this.ambientCells.set(key, items);
      }
    });
    for (const [key, items] of this.ambientCells) {
      if (want.has(key)) continue;
      for (const l of items) this.pools.release(l.obj);
      this.ambientCells.delete(key);
    }
  }
}

function clampAbs(v: number, m: number) { return v > m ? m : v < -m ? -m : v; }
