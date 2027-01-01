// The song wall: covers hung in front of you. Look at one, then shut your eyes slowly and open them, and it starts.
// Where the headset can't say when your eyes are shut, going on looking at it does the same. Button A always works.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import * as THREE from 'three/webgpu';
import { readTags } from '../../src/audio/tags';
import { addsLight } from './room';
import { Sign } from './sign';

const FAR = 3.2, W = 1.3, H = W / 3, ACROSS = 0.47, DOWN = 0.2;
/** Middle first, so a few songs sit together and more join round them without anything moving. */
const PLACES = [[0, 0], [-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1], [0, -1], [-1, -1], [1, -1]];
export const MOST = PLACES.length;
const SETTLE = 0.1, LOOK = 0.5, HOLD = 2.6;

type Dir = { yaw: number; pitch: number };
interface Card { file: string | undefined; title: string; yaw: number; pitch: number; at: THREE.Group; face: THREE.MeshBasicMaterial; bar: THREE.Mesh; near: number; spoilt: boolean }
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Wall {
  readonly group = new THREE.Group();
  private cards: Card[] = []; private head = new Sign(2.2); private told = '';
  private on = -1; private next = -1; private nextFor = 0; private stare = 0; private age = 0;
  private past: { t: number; on: number }[] = [];
  private taken: Card | null = null;

  constructor() {
    this.head.mesh.position.set(0, 1.05, -FAR); this.group.add(this.head.mesh);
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

  /** Hang a song (undefined: the made-up one). */
  async add(file: string | undefined) {
    if (!this.room || this.cards.some(c => c.file === file)) return;
    const [x, y] = PLACES[this.cards.length], yaw = x * ACROSS, pitch = -y * DOWN;
    const c = createCanvas(768, 256) as any, tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }), at = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(W, H), face); plate.renderOrder = 2; plate.frustumCulled = false;
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.9, 0.022).translate(W * 0.45, 0, 0), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, depthWrite: false }));
    bar.position.set(-W * 0.45, -H / 2 - 0.03, 0.01); bar.renderOrder = 3; bar.frustumCulled = false; bar.visible = false;
    at.add(plate, bar); at.rotation.set(pitch, -yaw, 0, 'YXZ');
    const card: Card = { file, title: file ? basename(file).replace(/\.\w+$/, '') : 'Demo song', yaw, pitch, at, face, bar, near: 0, spoilt: false };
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

  private place(c: Card) {
    const d = FAR - 0.45 * c.near; // (the one you look at comes to meet you)
    c.at.position.set(Math.sin(c.yaw) * Math.cos(c.pitch) * d, Math.sin(c.pitch) * d, -Math.cos(c.yaw) * Math.cos(c.pitch) * d);
    c.face.color.setScalar(c.spoilt ? 0.15 : 0.5 + 0.5 * c.near);
  }
  /** Up again, to choose another. */
  again() { this.taken = null; this.on = this.next = -1; this.stare = this.age = 0; this.past = []; this.group.visible = true; }
  /** That one can't be played. */
  spoil() { if (this.taken) this.taken.spoilt = true; this.again(); }

  /**
   * Once a frame. `eye`: where the eyes point, or null; `head`: where the head does, for want of eyes. `blink`: when the
   * eyes shut, on the frame a slow blink ends. `lids`: we are told of blinks. Gives back the song chosen, once.
   */
  update(dt: number, eye: Dir | null, eyes: boolean, head: Dir, blink: number | null, lids: boolean, press: boolean): { file: string | undefined; title: string } | null {
    const now = performance.now(); this.age += dt;
    const text = this.taken ? [this.taken.title, 'getting ready'] : lids ? ['Look at a song, then blink slowly', 'eyes shut for half a second, then open'] : eyes ? ['Look at a song and keep looking', 'or press A'] : ['Turn to a song and hold still', 'or press A'];
    if (this.told !== text[0]) { this.told = text[0]; this.head.write(text[0], text[1]); }
    this.head.fade(1);
    if (this.taken) { for (const c of this.cards) { c.near += ((c === this.taken ? 1 : 0) - c.near) * (1 - Math.exp(-dt / 0.15)); this.place(c); if (c !== this.taken) c.face.color.multiplyScalar(0.3); } return null; }
    // What is being looked at (only once it has been for a moment: eyes fly over things on their way).
    const p = eye ?? (eyes ? null : head);
    if (p) {
      let at = -1, best = 1;
      this.cards.forEach((c, i) => { const q = Math.max(Math.abs(wrap(p.yaw - c.yaw)) / (ACROSS / 2), Math.abs(p.pitch - c.pitch) / (DOWN / 2)) * (i === this.on ? 0.85 : 1); if (!c.spoilt && q < best) { best = q; at = i; } });
      if (at !== this.next) { this.next = at; this.nextFor = 0; } else this.nextFor += dt;
      if (this.next !== this.on && this.nextFor > SETTLE) { this.on = this.next; this.stare = 0; }
    }
    this.past.push({ t: now, on: this.on }); while (this.past[0].t < now - 4000) this.past.shift();
    // (Lids on their way down drag the gaze with them: the song is the one looked at just before.)
    let pick = -1;
    if (blink !== null) { const was = this.past.filter(x => x.t < blink - 80 && x.t > blink - 500), n = new Map<number, number>(); for (const x of was) n.set(x.on, (n.get(x.on) ?? 0) + 1); pick = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1; }
    if (press) pick = this.on;
    const hold = !lids && this.age > 2;
    if (hold && this.on >= 0) { if (p) this.stare += dt; if (this.stare > HOLD) pick = this.on; } else this.stare = 0;
    this.cards.forEach((c, i) => {
      c.near += ((i === this.on ? 1 : 0) - c.near) * (1 - Math.exp(-dt / 0.12)); this.place(c);
      const k = i === this.on ? (this.stare - LOOK) / (HOLD - LOOK) : 0; c.bar.visible = k > 0; c.bar.scale.x = Math.max(0.001, Math.min(1, k));
    });
    const c = this.cards[pick]; if (!c) return null;
    c.bar.visible = false; this.taken = c; return { file: c.file, title: c.title };
  }
}
