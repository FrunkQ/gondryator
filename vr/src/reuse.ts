// One show, song after song. Building the show's shaders takes seconds, and none of it depends on the song, so it is done
// once, while you are still choosing. A song then moves in: the show's notes about the last one go back to how they were
// when it was new, and its score is filled with the new song's.
import type { Score } from '../../src/score/types';
import type { CalmShow } from './calm';
import type { Song } from './song';

type Kept = Map<string, unknown>;
const simple = (v: any) => v === null || ['number', 'string', 'boolean', 'undefined'].includes(typeof v);
/** What an object remembers in plain numbers, words and lists of them (not its shapes, materials and uniforms). */
function remember(o: any): Kept {
  const kept: Kept = new Map();
  for (const k of Object.keys(o)) { const v = o[k]; if (simple(v)) kept.set(k, v); else if (ArrayBuffer.isView(v) || (Array.isArray(v) && v.every(simple))) kept.set(k, (v as any).slice()); }
  return kept;
}
function restore(o: any, kept: Kept) {
  for (const [k, v] of kept) {
    const now = o[k];
    if (simple(v)) o[k] = v;
    else if (ArrayBuffer.isView(now) && (now as any).length === (v as any).length) (now as any).set(v); // (a texture may be reading from it)
    else o[k] = (v as any).slice();
  }
}

export class Reuse {
  private vis: Kept;
  constructor(private show: CalmShow, private score: Score) { this.vis = remember(show.vis); }

  /** The next song moves in. From here on the song fills the show's own score. */
  take(song: Song) {
    const { show, score } = this, { vis } = show;
    for (const k of Object.keys(score)) delete (score as any)[k];
    Object.assign(score, song.score); song.score = score;
    restore(vis, this.vis); vis.patterns.clear(); vis.weave = { ...vis.weave };
    // (Seeded by the song, so it always looks like itself.)
    let h = 2166136261; for (const c of String(score.track.hash || score.track.title)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    vis.seed = h >>> 0;
    vis.rand = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    (show as any).fx.setScore(score);
    show.again(h >>> 0); show.setMode(0, 0);
    vis.applyScene(vis.makeScene()); vis.reset(-0.1);
  }
}
