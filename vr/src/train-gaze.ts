// Your head and eyes, as the train's scenery wants to know them (spawner.ts, GazeSource).
//
// Eyes at a train window chase a passing thing and flick back, over and over, so the notes go by where the eyes have
// *settled* (src/ui/eyes.ts finds the middle of all that). Two things are added for a real carriage: the frames between the
// windows hide whatever lands behind them, so eyes resting there count as resting on the nearest glass; and your head is
// never quite where the seat expects it, so the angle is worked out from where it really is.
import type { GazeSource } from '../../src/render/spawner';
import type { EyeRest } from '../../src/ui/eyes';
import type { Pack } from '../../src/packs/types';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Glass this close to a frame is no place for a note to land (metres). */
const MARGIN = 0.12;
/** The depth the seat's correction is exact for: the middle of what lands on the eyes (poles at 24 m, the tune's houses at 79). */
const TRUE_AT = 37;

/** The eyes moved to the nearest glass of the main window: `yaw` from a head at (x, z) in the carriage, in and out (radians). */
export function throughGlass(W: NonNullable<Pack['window']>, yaw: number, x: number, z: number): number {
  if (Math.abs(yaw) > 1.3) return yaw;
  const away = W.distance + z, pitch = W.width + W.pillar, at = x + away * Math.tan(yaw);
  const n = W.count ?? 7, odd = (n - 1) / 2, mid = (Math.max(0, Math.min(n - 1, Math.round(at / pitch + odd))) - odd) * pitch, half = W.width / 2 - MARGIN;
  return Math.atan2(Math.max(mid - half, Math.min(mid + half, at)) - x, away);
}

export class HeadGaze implements GazeSource {
  yaw = 0; pitch = 0; yawVel = 0;
  eye: EyeRest | null = null;
  private started = false;
  constructor(private window: NonNullable<Pack['window']>) {}

  /** One frame: the head's direction, where the eyes have settled, and where in the carriage the head is. */
  feed(yaw: number, pitch: number, eye: EyeRest | null, x: number, z: number, dt: number) {
    if (!this.started) { this.started = true; this.yaw = yaw; }
    const was = this.yaw, k = 1 - Math.exp(-dt / 0.08);
    this.yaw = wrap(this.yaw + wrap(yaw - this.yaw) * k); this.pitch += (pitch - this.pitch) * k;
    if (dt > 0) this.yawVel += (wrap(this.yaw - was) / dt - this.yawVel) * (1 - Math.exp(-dt * 4));
    if (!eye) { this.eye = null; return; }
    let y = throughGlass(this.window, eye.yaw, x, z);
    if (Math.abs(y) < 1.3) y = Math.atan2(x + (TRUE_AT + z) * Math.tan(y), TRUE_AT);
    this.eye = { yaw: y, pitch: eye.pitch, w: eye.w };
  }
  /** (As the website's: half of where the head is going.) */
  predictYaw(ahead: number) { return wrap(this.yaw + this.yawVel * Math.min(ahead, 0.6) * 0.5); }
}
