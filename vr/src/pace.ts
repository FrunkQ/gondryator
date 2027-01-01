// How fast the show follows your eyes, found by asking you.
//
// Too slow and it feels asleep; too fast and it chases every flick. Nobody can say beforehand which is right, so now and
// then this tries a slightly different speed for a while and then asks, in the headset, whether that was better. You
// answer by looking at the answer (or with the A and B buttons). It remembers, and once a step either way has been turned
// down it leaves you alone for much longer.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { Sign } from './sign';

/** Speeds to try: 1 settles in about a third of a second. */
const STEPS = [0.6, 0.8, 1, 1.35, 1.8, 2.4, 3.2];
const FIRST = 40, TRY = 35, REST = 75, CONTENT = 600, PATIENCE = 14, STARE = 1.6;

interface Kept { step: number; way: number; no: number[]; answers: { from: number; to: number; better: boolean; on: string }[] }
type Dir = { yaw: number; pitch: number };

export class Pace {
  readonly group = new THREE.Group();
  /** A few words to put up, once. */
  news = '';
  private kept: Kept = { step: 2, way: 1, no: [], answers: [] };
  private phase: 'rest' | 'try' | 'ask' = 'rest';
  private left: number; private trying = 2; private asked = 0; private stare = [0, 0];
  private question = new Sign(2.4); private yes = new Sign(1.5); private no = new Sign(1.5); private bars: THREE.Mesh[];

  /** `hurry` divides every wait (for trying it out). */
  constructor(private file: URL | null, private say: (x: string) => void, private hurry = 1) {
    try { if (file && existsSync(file)) { const k = JSON.parse(readFileSync(file, 'utf8')); if (STEPS[k.step] && Array.isArray(k.no) && Array.isArray(k.answers)) this.kept = { ...k, way: k.way < 0 ? -1 : 1 }; } } catch { /* a spoilt file: start again */ }
    this.trying = this.kept.step; this.left = this.rest(FIRST);
    this.question.mesh.position.set(0, -0.28, -3.2); this.yes.mesh.position.set(-0.95, -0.85, -3.2); this.no.mesh.position.set(0.95, -0.85, -3.2);
    this.bars = [this.yes, this.no].map(x => { const b = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.03).translate(0.5, 0, 0), new THREE.MeshBasicMaterial({ color: 0xffe08a, depthTest: false, depthWrite: false, transparent: true })); b.position.set(x.mesh.position.x - 0.5, -1.08, -3.2); b.renderOrder = 11; b.frustumCulled = false; return b; });
    this.group.add(this.question.mesh, this.yes.mesh, this.no.mesh, ...this.bars); this.group.visible = false;
  }
  get speed() { return STEPS[this.phase === 'rest' ? this.kept.step : this.trying]; }
  get asking() { return this.phase === 'ask'; }
  private rest(usual: number) { return (this.next() === null ? CONTENT : usual) / this.hurry; }
  /** The step to try next: on the way that last went well, else the other, else none. */
  private next(): number | null {
    for (const w of [this.kept.way, -this.kept.way]) { const s = this.kept.step + w; if (STEPS[s] && !this.kept.no.includes(s)) return s; }
    return null;
  }
  private save() { try { if (this.file) writeFileSync(this.file, JSON.stringify(this.kept, null, 1)); } catch { /* not worth stopping the show for */ } }

  /** By hand: a step faster or slower, and that is that. */
  nudge(by: number) {
    this.kept.step = Math.max(0, Math.min(STEPS.length - 1, this.kept.step + by)); this.kept.no = []; this.save(); this.stop(REST);
    this.news = `Eyes at ${STEPS[this.kept.step]} times the usual speed`; this.say(this.news);
  }
  /** The music has stopped: nothing to ask about for now. */
  calmDown() { if (this.phase !== 'rest') this.stop(REST); this.news = ''; }
  private stop(rest: number) { this.phase = 'rest'; this.left = this.rest(rest); this.group.visible = false; }

  answer(better: boolean) {
    if (!this.asking) return;
    const { kept } = this, from = kept.step, to = this.trying;
    kept.answers.push({ from: STEPS[from], to: STEPS[to], better, on: new Date().toISOString().slice(0, 16) }); kept.answers = kept.answers.slice(-60);
    if (better) { kept.way = Math.sign(to - from); kept.step = to; kept.no = [from]; } else { kept.no.push(to); kept.way = -Math.sign(to - from); }
    this.save(); this.stop(REST);
    this.news = better ? 'Keeping it' : 'Back as it was';
    this.say(`Eye speed ${STEPS[to]} against ${STEPS[from]}: ${better ? 'better, keeping it' : 'not better, back as it was'}`);
  }

  /** Once a frame while the show plays. `eye`: where the eyes point right now. `quiet`: a fair moment to ask. */
  update(dt: number, eye: Dir | null, seen: boolean, head: Dir, quiet: boolean, from: THREE.Vector3) {
    if (!seen) { if (this.phase !== 'rest') this.stop(REST); return; } // (no eyes to follow: nothing to ask about)
    this.left -= dt;
    quiet ||= this.left < -20 / this.hurry; // (some songs are never quiet)
    if (this.phase === 'rest' && this.left < 0) {
      let to = this.next();
      if (to === null) { this.kept.no = []; to = this.next()!; } // (a long while since: tastes change)
      this.trying = to; this.phase = 'try'; this.left = TRY / this.hurry;
      this.news = `Trying your eyes a bit ${to > this.kept.step ? 'faster' : 'slower'}`; this.say(`Eye speed: trying ${STEPS[to]} instead of ${STEPS[this.kept.step]}`);
    } else if (this.phase === 'try' && this.left < 0 && quiet) {
      this.phase = 'ask'; this.asked = 0; this.stare = [0, 0];
      this.question.write(`Your eyes, a bit ${this.trying > this.kept.step ? 'faster' : 'slower'}: better?`, 'look at your answer');
      this.yes.write('Yes, keep it', 'or press A'); this.no.write('No, go back', 'or press B');
      this.group.rotation.set(0, -head.yaw, 0); this.group.visible = true;
    } else if (this.phase === 'ask') {
      this.asked += dt;
      const o = Math.min(1, this.asked / 0.4, (PATIENCE - this.asked) / 0.4);
      for (const s of [this.question, this.yes, this.no]) s.fade(o);
      [this.yes, this.no].forEach((s, i) => {
        const p = s.mesh.position.clone().applyEuler(this.group.rotation).sub(from), yaw = Math.atan2(p.x, -p.z), pitch = Math.atan2(p.y, Math.hypot(p.x, p.z)); // (from where your head is now)
        const on = !!eye && this.asked > 1.2 && Math.abs(Math.atan2(Math.sin(eye.yaw - yaw), Math.cos(eye.yaw - yaw))) < 0.2 && Math.abs(eye.pitch - pitch) < 0.12;
        // (A blink on the way costs nothing.)
        if (eye) this.stare[i] = on ? this.stare[i] + dt : Math.max(0, this.stare[i] - dt * 2);
        this.bars[i].scale.x = Math.max(0.001, Math.min(1, this.stare[i] / STARE)); this.bars[i].visible = this.stare[i] > 0.05;
      });
      if (this.stare[0] > STARE) this.answer(true); else if (this.stare[1] > STARE) this.answer(false);
      else if (this.asked > PATIENCE) { this.say('Eye speed: no answer, so back as it was'); this.stop(REST * 2); }
    }
  }
}
