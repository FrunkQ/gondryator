// A steady gaze out of a jumpy one. A headset's eye tracker trembles by a degree or two even when you look at one spot,
// and while your lids are down it points anywhere. So: the average of the last fifth of a second (18 frames at 90 Hz),
// nothing taken while your eyes are shut, and a lone wild reading ignored. When your eyes really go somewhere else, several
// readings running agree on it, and the average starts afresh from there, so it follows at once and doesn't drag.
import * as THREE from 'three/webgpu';

const WINDOW = 0.2, FAR = Math.cos((5 * Math.PI) / 180), SURE = 4, GLIDE = 0.04;

export class Steady {
  private seen: { t: number; v: THREE.Vector3 }[] = []; private away: { t: number; v: THREE.Vector3 }[] = [];
  private t = 0; private lost = 0; private mid = new THREE.Vector3(); private out = new THREE.Vector3(); private going = false;

  /** One frame: where the tracker points (a unit vector) or null, and whether the lids are down. Gives back the steady one. */
  feed(v: THREE.Vector3 | null, shut: boolean, dt: number): THREE.Vector3 | null {
    this.t += dt;
    if (!v || shut) { // (a blink: stay where you were. Longer, and nobody knows.)
      this.lost += dt; this.away = [];
      return v && this.going && this.lost < 2 ? this.out : null;
    }
    if (this.lost > 1) { this.seen = []; this.going = false; }
    this.lost = 0;
    const now = { t: this.t, v: v.clone() };
    if (this.going && v.dot(this.mid) < FAR) { this.away.push(now); if (this.away.length >= SURE) { this.seen = this.away; this.away = []; } }
    else { this.away = []; this.seen.push(now); }
    while (this.seen.length > 1 && this.seen[0].t < this.t - WINDOW) this.seen.shift();
    this.mid.set(0, 0, 0); for (const s of this.seen) this.mid.add(s.v); this.mid.normalize();
    if (!this.going) { this.going = true; this.out.copy(this.mid); } else this.out.lerp(this.mid, 1 - Math.exp(-dt / GLIDE)).normalize();
    return this.out;
  }
}
