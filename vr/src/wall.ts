// The song wall: covers hung in front of you. Look at one for a second and a circle closes in on it; when it has closed,
// the song starts. Look away and the circle opens again. Button A, or a slow blink where we are told of one, does it at once.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import * as THREE from 'three/webgpu';
import { readTags } from '../../src/audio/tags';
import { addsLight } from './room';
import { LEVELS, type Detail } from './detail';
import { Sign } from './sign';

const FAR = 3.2, W = 1.3, H = W / 3, ACROSS = 0.47, DOWN = 0.2;
/** Middle first, so a few songs sit together and more join round them without anything moving. */
const PLACES = [[0, 0], [-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1], [0, -1], [-1, -1], [1, -1]];
export const MOST = PLACES.length;
/** Seconds: to count as looking at a card, until the circle comes, until it has closed. */
const SETTLE = 0.1, LOOK = 1, HOLD = 2.2;
/** How far outside a card still counts (1: its own share of the wall; they meet halfway). */
const REACH = 1.6;

/** The detail slider: how far down, how far apart its steps are, and how long to look at one. */
const LOW = -0.5, STEP = 0.15, TAKE = 1.2;

type Dir = { yaw: number; pitch: number };
interface Card { file: string | undefined; title: string; yaw: number; pitch: number; at: THREE.Group; face: THREE.MeshBasicMaterial; ring: THREE.Mesh; near: number; spoilt: boolean }
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Wall {
  readonly group = new THREE.Group();
  private cards: Card[] = []; private head = new Sign(2.2); private told = '';
  private on = -1; private next = -1; private nextFor = 0; private stare = 0; private age = 0;
  private past: { t: number; on: number }[] = [];
  private taken: Card | null = null;
  /** Where we think you are looking: a small soft spot. */
  private spot = new THREE.Mesh(new THREE.CircleGeometry(0.018, 20), new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false }));
  private v = new THREE.Vector3();
  private slider = new THREE.Group(); private steps: THREE.Mesh[]; private label = new Sign(1.5); private on2 = -1; private stare2 = 0; private named = '';

  constructor(private detail: Detail) {
    // Five blocks, like a meter: lit up to where it is set. Look at one to set it there.
    this.steps = LEVELS.map((_, i) => {
      const h = 0.1 + i * 0.035, b = new THREE.Mesh(new THREE.PlaneGeometry(0.36, h).translate(0, h / 2, 0), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })), yaw = (i - (LEVELS.length - 1) / 2) * STEP;
      b.position.set(Math.sin(yaw) * Math.cos(LOW) * FAR, Math.sin(LOW) * FAR, -Math.cos(yaw) * Math.cos(LOW) * FAR); b.rotation.set(LOW, -yaw, 0, 'YXZ'); b.renderOrder = 2; b.frustumCulled = false; return b;
    });
    this.label.mesh.position.set(0, Math.sin(LOW - 0.2) * FAR, -Math.cos(LOW - 0.2) * FAR); this.label.mesh.rotation.x = LOW - 0.2; /* (well clear of the blocks: reading it must not set it) */ this.slider.add(...this.steps, this.label.mesh); this.group.add(this.slider);
    this.head.mesh.position.set(0, 1.05, -FAR); this.spot.renderOrder = 12; this.spot.frustumCulled = false; this.group.add(this.head.mesh, this.spot);
    // (A few still stars, so it is a place and not a black room.)
    const stars = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 8), addsLight(new THREE.MeshBasicMaterial({ color: 0xffffff })), 500), o = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 500; i++) {
      const y = 1 - (i + 0.5) / 500, a = i * 2.39996 + Math.sin(i * 91.7) * 0.6, r = Math.sqrt(1 - y * y), k = Math.abs(Math.sin(i * 12.9898) * 43758.5) % 1;
      o.position.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(380); o.lookAt(0, 0, 0); o.scale.setScalar(0.4 + 0.8 * k * k); o.updateMatrix(); stars.setMatrixAt(i, o.matrix); stars.setColorAt(i, c.setHSL(0.6, 0.4, 0.15 + 0.3 * k));
    }
    stars.frustumCulled = false; stars.renderOrder = -5; this.group.add(stars);
  }
  get room() { return MOST - this.cards.length; }
  get size() { return this.cards.length; }
  /** A song has been chosen and is being got ready. */
  get busy() { return !!this.taken; }
  /** What is being looked at, for the log. */
  get looking() { return this.cards[this.on]?.title ?? 'nothing'; }

  /** Hang a song (undefined: the made-up one). */
  async add(file: string | undefined) {
    if (!this.room || this.cards.some(c => c.file === file)) return;
    const [x, y] = PLACES[this.cards.length], yaw = x * ACROSS, pitch = -y * DOWN;
    const c = createCanvas(768, 256) as any, tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }), at = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(W, H), face); plate.renderOrder = 2; plate.frustumCulled = false;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 8, 72), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, depthTest: false, depthWrite: false }));
    ring.position.z = 0.02; ring.renderOrder = 4; ring.frustumCulled = false; ring.visible = false;
    at.add(plate, ring); at.rotation.set(pitch, -yaw, 0, 'YXZ');
    const card: Card = { file, title: file ? basename(file).replace(/\.\w+$/, '') : 'Demo song', yaw, pitch, at, face, ring, near: 0, spoilt: false };
    this.cards.push(card); this.place(card); this.group.add(at);
    let artist = file ? '' : 'The Gondryator', cover: any = null;
    if (file) try {
      const raw = await readFile(file), t = readTags(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, basename(file));
      card.title = t.title || card.title; artist = t.artist;
      if (t.art) cover = await loadImage(Buffer.from(await t.art.arrayBuffer())).catch(() => null);
    } catch { /* its name will do */ }
    this.paint(c, card.title, artist, cover); tex.needsUpdate = true;
  }

  private paint(c: any, title: string, artist: string, cover: any) {
    const g = c.getContext('2d'), hue = [...title].reduce((h, x) => (h * 31 + x.charCodeAt(0)) % 360, 7);
    g.clearRect(0, 0, 768, 256); g.fillStyle = 'rgba(20, 16, 40, 0.94)'; g.beginPath(); g.roundRect(4, 4, 760, 248, 36); g.fill();
    g.save(); g.beginPath(); g.roundRect(24, 24, 208, 208, 20); g.clip();
    if (cover) { const k = 208 / Math.min(cover.width, cover.height); g.drawImage(cover, 128 - cover.width * k / 2, 128 - cover.height * k / 2, cover.width * k, cover.height * k); }
    else { // (no cover: rings of its own colours)
      g.fillStyle = `hsl(${hue} 60% 22%)`; g.fillRect(24, 24, 208, 208);
      for (let i = 6; i > 0; i--) { g.fillStyle = `hsl(${(hue + i * 24) % 360} 80% ${i % 2 ? 58 : 34}%)`; g.beginPath(); g.arc(128, 128, i * 15, 0, 7); g.fill(); }
    }
    g.restore();
    g.textBaseline = 'middle'; g.fillStyle = '#fff4ff';
    const lines = (size: number) => { g.font = `700 ${size}px "Segoe UI"`; const out = ['']; for (const w of title.split(/\s+/)) { const t = (out[out.length - 1] + ' ' + w).trim(); if (out[out.length - 1] && g.measureText(t).width > 484) out.push(w); else out[out.length - 1] = t; } return out; };
    let size = 64, L = lines(size); while (size > 30 && (L.length > 2 || L.some(x => g.measureText(x).width > 484))) L = lines(size -= 4);
    L = L.slice(0, 2); const mid = artist ? 102 : 128; L.forEach((x, i) => g.fillText(x, 256, mid + (i - (L.length - 1) / 2) * size * 1.12, 490));
    g.font = '400 38px "Segoe UI"'; g.fillStyle = '#9fd8ff'; if (artist) g.fillText(artist, 256, 200, 490);
  }

  /** The slider, once a frame. Gives back whether it is what you are looking at. */
  private slide(dt: number, p: Dir | null, from: THREE.Vector3, press: boolean) {
    let at = -1;
    if (p && this.age > 1) this.steps.forEach((b, i) => { const { x, y, z } = this.v.copy(b.position).sub(from); if (Math.abs(wrap(p.yaw - Math.atan2(x, -z))) < STEP / 2 && Math.abs(p.pitch - 0.03 - Math.atan2(y, Math.hypot(x, z))) < 0.08) at = i; });
    if (at !== this.on2) { this.on2 = at; this.stare2 = 0; } else if (at >= 0) this.stare2 += dt;
    if (at >= 0 && (press || this.stare2 > TAKE)) this.detail.set(at);
    if (this.named !== this.detail.name) { this.named = this.detail.name; this.label.write(`Detail: ${this.named}`, 'look at a block to change it'); }
    this.label.fade(1);
    this.steps.forEach((b, i) => { const lit = i <= this.detail.level, k = (lit ? 0.75 : 0.16) + (i === at ? 0.25 * Math.min(1, this.stare2 / TAKE) : 0); (b.material as THREE.MeshBasicMaterial).color.setHSL(0.62 + i * 0.07, 0.85, k * 0.68); });
    return at >= 0;
  }

  private place(c: Card) {
    const d = FAR - 0.45 * c.near; // (the one you look at comes to meet you)
    c.at.position.set(Math.sin(c.yaw) * Math.cos(c.pitch) * d, Math.sin(c.pitch) * d, -Math.cos(c.yaw) * Math.cos(c.pitch) * d);
    c.face.color.setScalar(c.spoilt ? 0.15 : 0.5 + 0.5 * c.near);
  }
  /** Up again, to choose another. */
  again() { this.taken = null; this.on = this.next = -1; this.stare = this.stare2 = this.age = 0; this.on2 = -1; this.past = []; this.group.visible = true; }
  /** That one can't be played. */
  spoil() { if (this.taken) this.taken.spoilt = true; this.again(); }

  /**
   * Once a frame. `eye`: where the eyes point, or null; `head`: where the head does, for want of eyes. `from`: where
   * your head is now: you may have sat down or leant since the wall was hung. `blink`: when the
   * eyes shut, on the frame a slow blink ends. Gives back the song chosen, once.
   */
  update(dt: number, eye: Dir | null, eyes: boolean, head: Dir, from: THREE.Vector3, blink: number | null, press: boolean): { file: string | undefined; title: string } | null {
    const now = performance.now(); this.age += dt;
    const text = this.taken ? [this.taken.title, 'getting ready'] : [eyes ? 'Look at a song' : 'Turn to face a song', 'when the circle closes, it starts'];
    if (this.told !== text[0]) { this.told = text[0]; this.head.write(text[0], text[1]); }
    this.head.fade(1); this.slider.visible = !this.taken;
    this.spot.visible = false;
    if (this.taken) { for (const c of this.cards) { c.near += ((c === this.taken ? 1 : 0) - c.near) * (1 - Math.exp(-dt / 0.15)); this.place(c); if (c !== this.taken) c.face.color.multiplyScalar(0.3); } return null; }
    // What is being looked at (only once it has been for a moment: eyes fly over things on their way).
    const p = eye ?? (eyes ? null : head); const sliding = this.slide(dt, p, from, press); if (sliding) press = false; // (never a song as well)
    if (p) {
      let at = -1, best = press ? 9 : REACH;
      if (!sliding) this.cards.forEach((c, i) => {
        const { x, y, z } = this.v.copy(c.at.position).sub(from), yaw = Math.atan2(x, -z), pitch = Math.atan2(y, Math.hypot(x, z));
        const q = Math.max(Math.abs(wrap(p.yaw - yaw)) / (ACROSS / 2), Math.abs(p.pitch - pitch) / (DOWN / 2)) * (i === this.on ? 0.8 : 1);
        if (!c.spoilt && q < best) { best = q; at = i; }
      });
      if (press) { this.on = this.next = at; }
      this.spot.visible = true; this.spot.position.set(Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.yaw) * Math.cos(p.pitch)).multiplyScalar(2.5).add(from); this.spot.lookAt(from);
      if (at !== this.next) { this.next = at; this.nextFor = 0; } else this.nextFor += dt;
      if (this.next !== this.on && this.nextFor > SETTLE) { this.on = this.next; this.stare = 0; }
    }
    this.past.push({ t: now, on: this.on }); while (this.past[0].t < now - 4000) this.past.shift();
    // (Lids on their way down drag the gaze with them: the song is the one looked at just before.)
    let pick = -1;
    if (blink !== null) { const was = this.past.filter(x => x.t < blink - 80 && x.t > blink - 500), n = new Map<number, number>(); for (const x of was) n.set(x.on, (n.get(x.on) ?? 0) + 1); pick = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1; }
    if (press) pick = this.on;
    if (this.on >= 0 && this.age > 1) { if (p && this.next === this.on) this.stare += dt; if (this.stare > HOLD) pick = this.on; } else this.stare = 0; // (a blink or a flick away only makes it wait)
    this.cards.forEach((c, i) => {
      c.near += ((i === this.on ? 1 : 0) - c.near) * (1 - Math.exp(-dt / 0.12)); this.place(c);
      const k = i === this.on ? (this.stare - LOOK) / (HOLD - LOOK) : 0; c.ring.visible = k > 0;
      c.ring.scale.setScalar(0.78 - 0.7 * Math.min(1, k) ** 1.5); (c.ring.material as any).opacity = Math.min(1, k * 5);
    });
    const c = this.cards[pick]; if (!c) return null;
    c.ring.visible = false; this.taken = c; return { file: c.file, title: c.title };
  }
}
