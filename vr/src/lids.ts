// Are your eyes shut? OpenXR's gaze doesn't say: through Steam Link it goes on pointing somewhere while you blink. But
// SteamVR can tell other programs on this PC how closed your eyes are, as small messages (OSC) to a port on this PC:
// Steam Link settings, "Enable OSC". Where that is off, a headset that loses the gaze in a blink still shows one.
import { createSocket, type Socket } from 'node:dgram';

const PORTS = [9000, 9015]; // (the two that Steam Link offers)
const SHUT = 0.6, OPEN = 0.4, SLOW = 0.35, ASLEEP = 2.5;

export class Lids {
  /** How closed the eyes are, 0..1, and when that was last told. */
  private told = 0; private low = 1; private high = 0; private when = -1e9; private left = 0; private right = 0;
  private shut = false; private since = 0; private gazes = 0;
  private ports: Socket[] = [];
  constructor(private say: (x: string) => void) {
    for (const port of PORTS) {
      const s = createSocket('udp4');
      s.on('error', () => { say(`Port ${port} is taken by another program: blinks sent there won't be seen`); try { s.close(); } catch { /* never open */ } this.ports = this.ports.filter(x => x !== s); });
      s.on('message', m => { try { this.read(m, 0, m.length, 0); } catch { /* not for us */ } });
      s.bind(port, '127.0.0.1'); s.unref(); this.ports.push(s);
    }
  }
  close() { for (const s of this.ports) try { s.close(); } catch { /* closed */ } this.ports = []; }

  /** Are we being told about the lids themselves? */
  get known() { return performance.now() - this.when < 5000; }

  /** Are the lids down just now? (Early rather than late: they drag the gaze with them.) */
  get down() { return this.known && this.told > 0.25; }
  /** How open and how shut they have been since this was last asked, for the log. */
  get range() { const r = this.known ? `${this.low.toFixed(2)} to ${this.high.toFixed(2)}` : 'not told'; this.low = 1; this.high = 0; return r; }

  /** Once a frame. When the eyes open again after a slow blink: when they shut (performance.now). */
  update(seen: boolean): number | null {
    const now = performance.now();
    if (seen) this.gazes = now;
    const shut = this.known ? this.told > (this.shut ? OPEN : SHUT) : this.gazes > 0 && !seen && now - this.gazes < 5000;
    if (shut === this.shut) return null;
    this.shut = shut;
    if (shut) { this.since = now; return null; }
    const long = (now - this.since) / 1000;
    if (long < SLOW || long > ASLEEP) return null;
    this.say(`Slow blink, ${long.toFixed(2)} s (${this.known ? 'the lids' : 'the gaze came and went'})`);
    return this.since;
  }

  /** An OSC packet: a message, or a bundle of them. */
  private read(m: Buffer, from: number, to: number, deep: number) {
    const text = (o: number) => { const e = m.indexOf(0, o); return e < 0 || e >= to ? null : { s: m.toString('latin1', o, e), next: o + ((e - o + 4) & ~3) }; };
    const a = text(from); if (!a) return;
    if (a.s === '#bundle') { for (let o = from + 16; deep < 4 && o + 4 <= to;) { const n = m.readInt32BE(o); o += 4; if (n <= 0 || o + n > to) return; this.read(m, o, o + n, deep + 1); o += n; } return; }
    const both = a.s === '/tracking/eye/EyesClosedAmount', one = a.s.endsWith('/EyesClosedL') ? 'left' : a.s.endsWith('/EyesClosedR') ? 'right' : null;
    if (!both && !one) return;
    const t = text(a.next); if (!t || t.s[1] !== 'f' || t.next + 4 > to) return;
    const v = m.readFloatBE(t.next); if (!Number.isFinite(v)) return;
    if (!this.known) this.say('SteamVR is telling us when your eyes are shut');
    this.when = performance.now();
    if (one) { this[one] = v; this.told = Math.min(this.left, this.right); } else this.told = v; // (a wink is not a blink)
    this.low = Math.min(this.low, this.told); this.high = Math.max(this.high, this.told);
  }
}
