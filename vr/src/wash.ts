// Colour over the whole picture: washes and filters, in the spirit of the website's inks (src/render/inks.ts), as the last
// thing before the headset (glass.ts does the drawing). Where one has a pattern, it goes by real direction, so it stays still
// in the world when you turn your head and is the same for both eyes. None of them flashes or moves the picture.
//
//   two tone     dark parts one colour, bright parts another
//   oil          a 1960s liquid light show: coloured oils between you and everything, and a little of their glow in the dark
//   thin film    petrol rainbows, by how bright each thing is
//   heat         what a heat camera would see
//   one colour   everything grey but what is near one colour
//   solarise     the brightest things turn over, like a print with the darkroom door opened
//   dawn         one colour along the horizon, another overhead, as if the air were lit
import { sectionAt, type Score } from '../../src/score/types';

export const WASHES = ['none', 'two tone', 'oil', 'thin film', 'heat', 'one colour', 'solarise', 'dawn'] as const;
export type WashName = typeof WASHES[number];
/** How much of each, at most (the strong ones are never all there is), and how wild it is. */
const LOOK: Record<WashName, { most: number; wild: number }> = { none: { most: 0, wild: 0.5 }, 'two tone': { most: 0.8, wild: 0.35 }, oil: { most: 0.9, wild: 0.4 }, 'thin film': { most: 0.7, wild: 0.8 }, heat: { most: 0.75, wild: 0.9 }, 'one colour': { most: 0.9, wild: 0.15 }, solarise: { most: 0.65, wild: 0.85 }, dawn: { most: 0.9, wild: 0.2 } };

const colour = (h: number, v = 1) => [0, 0.33, 0.67].map(o => v * (0.06 + 0.94 * Math.pow(0.5 + 0.5 * Math.cos((h + o) * Math.PI * 2), 1.3)));

export class Wash {
  /** For glass.ts: which one, how much of it, a clock; and its two colours. */
  kind = 0; amount = 0; t = 0; a = [1, 1, 1]; b = [1, 1, 1];
  /** Ask for one by name ('none' for none); null lets the song choose. */
  want: WashName | null = (process.env.WASH as WashName) ?? null;
  private next: WashName = 'none'; private part = -1; private from = 0; private washed = -9; private used = new Map<WashName, number>();

  update(s: number, dt: number, score: Score, hue: number) {
    this.t += dt;
    // Used sparingly: never in the first quarter of a song, only as a new part begins and only if its mood is another one, and
    // never for two parts running. The calm ones go with calm parts, the wild ones with wild.
    const all = score.sections, n = sectionAt(score, s).index;
    if (n !== this.part) {
      if (n < this.part) { this.used.clear(); this.washed = -9; }
      const now = all[n]?.energy ?? 0.5, before = all[n - 1]?.energy ?? now, plain = n - this.washed > 1; this.part = n; this.from = s; this.next = 'none';
      if (plain && s > score.track.durationSec * 0.25 && Math.abs(now - before) > 0.08) {
        this.next = WASHES.slice(1).map(w => ({ w, k: Math.abs(LOOK[w].wild - now) + Math.random() * 0.25 + (this.used.get(w) ?? 0) * 0.5 })).sort((x, y) => x.k - y.k)[0].w; this.washed = n; this.used.set(this.next, (this.used.get(this.next) ?? 0) + 1);
      }
    }
    if (s - this.from > 24) this.next = 'none'; // (and it has gone again before you are used to it)
    const to = WASHES.indexOf(this.want ?? this.next);
    // (One goes before the next comes: about a second each way.)
    if (to !== this.kind) { this.amount = Math.max(0, this.amount - dt / 0.9); if (!this.amount) this.kind = to; } else this.amount = Math.min(LOOK[WASHES[to]].most, this.amount + dt / 1.2);
    const k = 1 - Math.exp(-dt / 0.8), A = colour(hue), B = colour(hue + 0.42); for (let i = 0; i < 3; i++) { this.a[i] += (A[i] - this.a[i]) * k; this.b[i] += (B[i] - this.b[i]) * k; }
  }
  get name() { return this.amount > 0.05 ? WASHES[this.kind] : ''; }
}
