// Which ride: two plates over the song covers. Look at one for a second to choose it; it is remembered (ride.json).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { Sign } from './sign';

export const RIDES = [{ id: 'minterator', name: 'Minterator', line: 'light all round you' }, { id: 'train', name: 'The train', line: 'a window on the song' }] as const;
const FAR = 3.2, UP = 0.5, APART = 0.36, WIDE = 0.28, TALL = 0.085, TAKE = 1;

export class RidePick {
  readonly group = new THREE.Group();
  at = 0;
  private signs = RIDES.map(() => new Sign(1.15)); private on = -1; private stare = 0; private v = new THREE.Vector3(); private drawn = -1;
  constructor(private file: URL | null, private say: (x: string) => void) {
    try { if (file && existsSync(file)) this.at = Math.max(0, RIDES.findIndex(r => r.id === JSON.parse(readFileSync(file, 'utf8')).ride)); } catch { /* a spoilt file: the first */ }
    this.signs.forEach((s, i) => { const yaw = (i - (RIDES.length - 1) / 2) * APART * 1.6; s.mesh.position.set(Math.sin(yaw) * Math.cos(UP) * FAR, Math.sin(UP) * FAR, -Math.cos(yaw) * Math.cos(UP) * FAR); s.mesh.rotation.set(UP, -yaw, 0, 'YXZ'); this.group.add(s.mesh); });
  }
  get id() { return RIDES[this.at].id; }
  set(i: number) {
    i = ((i % RIDES.length) + RIDES.length) % RIDES.length; if (i === this.at) return;
    this.at = i; this.say(`Ride: ${RIDES[i].name}`);
    try { if (this.file) writeFileSync(this.file, JSON.stringify({ ride: this.id })); } catch { /* not worth stopping for */ }
  }
  /** Once a frame: where the eyes (or the head) point, from where the head is. Gives back whether that is at a plate. */
  update(dt: number, p: { yaw: number; pitch: number } | null, from: THREE.Vector3, press: boolean) {
    let at = -1;
    if (p) this.signs.forEach((s, i) => { const { x, y, z } = this.v.copy(s.mesh.position).sub(from); if (Math.abs(p.yaw - Math.atan2(x, -z)) < WIDE && Math.abs(p.pitch - Math.atan2(y, Math.hypot(x, z))) < TALL) at = i; });
    if (at !== this.on) { this.on = at; this.stare = 0; } else if (at >= 0) this.stare += dt;
    if (at >= 0 && (press || this.stare > TAKE)) this.set(at);
    if (this.drawn !== this.at) { this.drawn = this.at; this.signs.forEach((s, i) => s.write(RIDES[i].name, i === this.at ? 'this one' : RIDES[i].line)); }
    this.signs.forEach((s, i) => s.fade(i === this.at ? 1 : 0.35 + (i === at ? 0.4 * Math.min(1, this.stare / TAKE) : 0)));
    return at >= 0;
  }
}
