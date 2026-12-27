// Where the floor drops out: the long passages in the middle of a song where the drums leave and come
// back. Read from the drum hits on the bar grid, measured against this song's own groove, so it works
// for quiet songs and loud ones, for parsed songs and MIDI files, and for scores cached long ago.
// (Section labels go by loudness as well, and miss a breakdown that stays loud.)

import type { Score } from './types';

export interface Break {
  /** On the bar line where the drums leave, and on the hit where they come back. */
  a: number; b: number;
  /** Seconds to a bar about here. */
  bar: number;
}

export function findBreaks(sc: Score): Break[] {
  const downs = sc.beats.filter(b => b.downbeat).map(b => b.t), end = sc.final ? sc.track.durationSec : sc.frontierSec;
  const n = downs.length - 1;
  if (n < 12) return [];
  // The weight of the drums in each bar (a kick or a snare counts by how hard it is hit).
  const w = new Float32Array(n);
  let k = 0;
  for (const e of sc.events) {
    if (e.kind !== 'kick' && e.kind !== 'snare') continue;
    while (k < n && e.t >= downs[k + 1] - 0.05) k++;
    if (k >= n) break;
    if (e.t >= downs[k] - 0.05) w[k] += 0.4 + 0.6 * e.vel;
  }
  const beaten = Array.from(w).filter(x => x > 0.8).sort((x, y) => x - y);
  if (beaten.length < 8) return [];
  const groove = beaten[beaten.length >> 1];
  // (Three bars taken together, too: a light pulse carrying on under a breakdown is not the groove.)
  const open = (i: number) => w[i] < 0.38 * groove || (w[i] < 0.75 * groove && i > 0 && i + 1 < n && w[i - 1] + w[i] + w[i + 1] < 1.35 * groove);
  const out: Break[] = [];
  let heard = 0;                                   // bars of groove so far: an intro is not a break
  for (let i = 0; i < n; i++) {
    if (!open(i)) { heard++; continue; }
    if (heard < 6 || downs[i] < 18) continue;
    // To the first bar from which the drums stay for four (a fill, or a false start, does not end it).
    let j = i + 1;
    while (j < n && [0, 1, 2, 3].some(k => j + k >= n || open(j + k))) j++;
    const secs = (downs[j] ?? end) - downs[i];
    if (j < n && j - i >= 3 && secs >= 5.5 && downs[j] < end) {
      // The return is a hit, not a bar line: the drop found on it, or the first kick of the bar.
      const near = (t: number) => Math.abs(t - downs[j]) < secs / (j - i) * 0.55;
      const drop = (sc.moments ?? []).find(m => (m.kind === 'drop' || m.kind === 'lift') && near(m.t));
      const kick = sc.events.find(e => e.kind === 'kick' && e.t > downs[j] - 0.06 && near(e.t));
      out.push({ a: downs[i], b: drop?.t ?? kick?.t ?? downs[j], bar: secs / (j - i) });
    }
    i = j - 1;
  }
  return out;
}
