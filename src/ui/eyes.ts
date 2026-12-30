// Where the eyes rest, apart from where the head points. On a screen the mouse pointer stands in for
// them (only when the page is opened with ?eyes); in the VR version a headset's eye tracker will feed the same `feed()`.
//
// Eyes at a train window never keep still: they follow a passing thing, flick back, and follow the
// next. Placed by the raw gaze, the scenery would chase every flick. So the ride gets the *settled*
// gaze: the middle of where the eyes have been over the last half second or so. A saw-tooth of following
// and flicking back has a steady middle, a quick glance elsewhere doesn't move it, and a real change
// of interest does, a moment later.

/** What a ride may know about the eyes: where they have settled (radians, like the head's yaw and
 * pitch), and how far to believe it (0: go by the head, 1: go by the eyes). */
export interface EyeRest { yaw: number; pitch: number; w: number }

const WINDOW = 0.6;   // seconds of gaze the middle is taken from
const EASE = 0.1;     // how gently the settled gaze moves to a new middle (seconds)
const STILL = 0.02;   // it stays put for less than this (radians, about a degree)
const HOLD = 0.4;     // a blink or a lost eye: keep the last spot this long...
const LET_GO = 0.8;   // ...then drift back to the head over this long
const RATE = 1 / 60;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const middle = (xs: number[]) => { const v = [...xs].sort((a, b) => a - b), m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };

export class SettledGaze implements EyeRest {
  yaw = 0;
  pitch = 0;
  w = 0;
  private seen: { t: number; yaw: number; pitch: number }[] = [];
  private t = 0;
  private lost = Infinity;
  private goalYaw = 0;
  private goalPitch = 0;

  /** One frame: where the eyes point now, or null while nobody can tell (a blink, no tracker). */
  feed(eye: { yaw: number; pitch: number } | null, dt: number) {
    this.t += dt;
    if (eye) {
      // (Coming back after a real absence starts afresh, rather than sliding over from the old spot.)
      if (this.w === 0 && this.lost > HOLD + LET_GO) { this.seen = []; this.yaw = this.goalYaw = eye.yaw; this.pitch = this.goalPitch = eye.pitch; }
      this.lost = 0;
      const last = this.seen[this.seen.length - 1];
      // Angles are kept near the settled one, so looking behind you doesn't jump by a full turn.
      if (!last || this.t - last.t >= RATE * 0.9) this.seen.push({ t: this.t, yaw: this.yaw + wrap(eye.yaw - this.yaw), pitch: eye.pitch });
      while (this.seen[0].t < this.t - WINDOW) this.seen.shift();
      const y = middle(this.seen.map(p => p.yaw)), p = middle(this.seen.map(q => q.pitch));
      if (Math.hypot(y - this.goalYaw, p - this.goalPitch) > STILL) { this.goalYaw = y; this.goalPitch = p; }
      this.w = Math.min(1, this.w + dt / LET_GO);
    } else {
      this.lost += dt;
      if (this.lost > HOLD) this.w = Math.max(0, this.w - dt / LET_GO);
    }
    const k = 1 - Math.exp(-dt / EASE);
    this.yaw += (this.goalYaw - this.yaw) * k;
    this.pitch += (this.goalPitch - this.pitch) * k;
    if (Math.abs(this.yaw) > Math.PI) {
      const turn = this.yaw > 0 ? -2 * Math.PI : 2 * Math.PI;
      this.yaw += turn; this.goalYaw += turn;
      for (const q of this.seen) q.yaw += turn;
    }
  }
}

/** The mouse pointer as an eye: the direction through the picture under it. */
export class PointerEye {
  on = false;
  private at: { x: number; y: number } | null = null;

  constructor(el: HTMLElement) {
    window.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect(), t = e.target as HTMLElement;
      // Over a button or a panel, the pointer is not looking out of the window.
      this.at = t.closest?.('.ui') || !r.width || !r.height ? null : { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: 1 - ((e.clientY - r.top) / r.height) * 2 };
    });
    document.documentElement.addEventListener('pointerleave', () => { this.at = null; });
  }

  /** Where it points, from the head's yaw and pitch and the picture's half-width and half-height (as tangents). */
  read(yaw: number, pitch: number, tanH: number, tanV: number): { yaw: number; pitch: number } | null {
    if (!this.on || !this.at) return null;
    const x = this.at.x * tanH, y0 = this.at.y * tanV, c = Math.cos(pitch), s = Math.sin(pitch);
    const y = y0 * c + s, ahead = c - y0 * s; // (the picture tipped up or down with the head)
    return { yaw: wrap(yaw + Math.atan2(x, ahead)), pitch: Math.atan2(y, Math.hypot(x, ahead)) };
  }
}
