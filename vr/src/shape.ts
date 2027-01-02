// The shape of the show: the whole song read ahead, and turned into a story with a beginning, a build and an end.
//
// Without this the show picks whatever is fresh, all the time, at full strength: busy, and the same from start to finish.
// Here the song is cut into acts where it changes (its sections, drops, lifts and breaks), and each act is given:
//
//   a stage    what you stand on. `floor`: the disco floor for ever. `horizon`: open ground with something far away.
//              `circuit`: a glowing circuit board. `space`: no floor at all. `inside`: something all round you
//   a place    which one of those (places.ts)
//   a guest    one big idea (solos.ts) for a quarter of a minute, or nobody
//
// And for every moment there is a level, 0 (nearly nothing) to 1 (everything there is), which the rest of the show goes by.
// It starts low, climbs over the song, drops where the song breaks, winds up before a lift and lets go on it, and is only
// ever 1 in the finale.
//
// A part that comes back (the analyser says which parts sound alike) brings its place, its guest and its effects with it, a little
// changed and a step stronger, and a song keeps to a handful of each. Where the drums drop out there is only space and
// galaxies, with nothing in front, and the ground comes back on the hit that ends it. The finale is the floor with
// everything on it, then the kaleidoscope full of solid things, and on the last note it all bursts and an ending follows:
// the stars, and every other song a staged one (endings.ts). Two of those come in the middle of a song too, where it is quiet, and
// on the hit that ends the emptiest stretch a mushroom cloud may go up (blast.ts). What is how intense, and so belongs where, is in grades.ts.
//
// (Nothing here draws, or knows about three.js.)
import { findBreaks } from '../../src/score/breaks';
import { sampleEnvelope, sectionAt, type Score } from '../../src/score/types';
import { suits } from './grades';

export const STAGES = ['floor', 'horizon', 'circuit', 'sea', 'city', 'space', 'inside'] as const;
export type Stage = (typeof STAGES)[number];
/** What this needs to know about a place: how lively it is (0 to 1), and `only`: kept for the finale. `solid`: full of plain shapes. */
export interface Venue { name: string; stage: Stage; wild: number; only?: 'finale'; solid?: boolean; often?: number; /** The ground may be something other than tiles. */ floors?: boolean; backs?: readonly string[] }
type Role = 'opening' | 'groove' | 'lift' | 'break' | 'finale' | 'tail';
export interface Act { a: number; b: number; role: Role; /** How much goes on, before the winding up and letting go. */ base: number; place: number; back: string; guest: string | null; /** When the guest comes and goes. */ from: number; to: number; /** What the song calls this part: acts with the same theme look alike. */ theme: string; /** Its first time, its second... */ take: number; /** Nothing in front: only space, and galaxies. */ bare: boolean; /** One big scene that has it to itself (blast.ts, endings.ts). */ scene: string | null }
/** An effect that pays off: small versions of it return through the song, and the big one comes on a drop, or on the last note. */
export interface Family { name: string; /** How many small ones it would like first. */ seeds: number; at: 'drop' | 'last note' | 'either';
  /** It comes as well as the song's big one, and does not take the place over: what is there stays. */ subtle?: boolean;
  /** (Subtle ones:) how many big ones a song may have, how long each winds up (s), and the stages it belongs on. */ times?: number; winds?: number; stages?: readonly Stage[] }
/** One time it comes: small (`step` of `of`), or the big one. `hit` is the very moment; the big one's `from` is WINDS seconds before it, to wind up in. */
export interface Visit { name: string; step: number; of: number; hit: number; from: number; to: number; big: boolean }
export interface Now { act: Act; index: number; level: number; /** The lights, which go down after the last note. */ light: number }

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const BIG = ['the lantern', 'the jelly'], WINDS = 6, GUEST = 15, WIND = 8, LASTS = 12;
/** Who suits what. Earlier in the list is asked sooner: the big soft shapes, and things made of dots, before the rest. */
const GUESTS: Record<'quiet' | 'middling', string[]> = {
  quiet: ['the jelly', 'the clock', 'the lantern', 'flame', 'veils', 'the jar', 'the windows'],
  middling: ['the lantern', 'the clock', 'the jelly', 'flame', 'the hand', 'the ball', 'the puzzle'],
};

export class Shape {
  acts: Act[] = [];
  /** The song's last real note, and when the finale starts. */
  bow = Infinity; finale = Infinity;
  lifts: { t: number; size: number }[] = [];
  /** Goes up by one with each song, and says whose turn it is. */
  private turn = Math.floor(Math.random() * 1000); private plays = 0;
  /** Hold this ending. */ end: string | null = null;
  /** The effects that pay off, for the songs to take in turn; and which one to hold. */
  families: readonly Family[] = [{ name: 'the blast', seeds: 0, at: 'drop' }]; pay: string | null = null;
  /** When this song's comes, small and big. */ visits: Visit[] = [];
  /** The one that is here now. (The big one goes before a small one.) */
  visit(s: number): Visit | null { let v: Visit | null = null; for (const x of this.visits) if (s >= x.from && s < x.to && (!v || x.big)) v = x; return v; }
  /** This song's family: two songs in three have one. */
  private get family() { const F = this.families.filter(f => !f.subtle); return this.pay ? F.find(f => f.name === this.pay) ?? null : F.length && this.plays % 3 !== 2 ? F[this.turn % F.length] : null; }
  /** Does this song save it for its last note? */
  private get last_() { const f = this.family; return !!f && (f.at === 'last note' || (f.at === 'either' && this.turn % 3 === 0)); }
  /** The staged scene that a quiet part of this song may have, and how the song ends. */
  get interlude() { const i = ['the llama', 'the set', 'the lamp', 'the cassette'][this.turn % 4]; return i === this.ending ? 'the lamp' : i; }
  get ending(): string { return this.end ?? (this.last_ ? this.family!.name : this.turn % 2 === 0 ? 'the stars' : ['the ball', 'the llama', 'the set', 'the film', 'the cassette'][(this.turn >> 1) % 5]); } // (the lamp ends a song only if asked: it has its place in the middle)
  get close() { const end = this.score.track.durationSec; return this.bow < Infinity ? Math.max(end, this.bow + LASTS) : end + 3.5; }
  /** Keep to one stage, or null for the song to choose. */
  hold: Stage | null = null;
  /** Is told the plan, once the whole song is known. */
  tell: ((plan: string) => void) | null = null;
  /** The places the last song had, which this one leaves alone if it can, and the ones it has. */
  private past = new Set<number>(); private mine = new Set<number>();
  private read_ = -1; private key = '';
  constructor(private score: Score, private venues: readonly Venue[], private seed = 1, /** The place for each ending. */ private after: Record<string, string> = {}) {}

  /** Forget the last song. */
  reset(seed: number) { this.acts = []; this.visits = []; this.key = ''; this.read_ = -1; this.seed = seed; this.turn++; this.plays++; this.past = this.mine; }

  /** Where the song is in all this. Plans it again when more of the song has been heard. */
  at(s: number): Now {
    const sc = this.score, heard = sc.final ? sc.track.durationSec : sc.frontierSec, key = `${sc.final}|${this.hold}|${sc.track.title}`;
    if (!this.acts.length || key !== this.key || (!sc.final && heard - this.read_ > 12)) { const held = key.split('|')[1] === this.key.split('|')[1]; this.key = key; this.read_ = heard; this.plan(heard, held ? s : -1); }
    let i = 0; while (i + 1 < this.acts.length && this.acts[i + 1].a <= s) i++;
    return { act: this.acts[i], index: i, level: this.level(s, this.acts[i]), light: s > this.bow ? clamp((this.close - s) / 1.5) : 1 };
  }

  private level(s: number, act: Act) {
    if (act.role === 'tail') return 0.08;
    const u = clamp((s - act.a) / Math.max(1, act.b - act.a));
    if (act.role === 'finale') return clamp(0.86 + 0.14 * clamp((s - this.finale) / Math.max(1, this.bow - this.finale)) * 1.3);
    // Each act has somewhere to go: it starts under its mark and ends over it.
    let k = act.base * (0.8 + 0.35 * u) * (act.bare && act.role !== 'break' ? 0.45 : 1);
    for (const l of this.lifts) {
      if (l.t > s + WIND) break;
      const d = s - l.t;
      if (d < 0) k += l.size * 0.4 * (1 + d / WIND) ** 2; else k += l.size * 0.45 * Math.exp(-d / 9);
    }
    k += 0.12 * clamp(sampleEnvelope(this.score.envelopes.rise, s) || 0);
    return clamp(k, 0.05, 0.92);
  }

  private plan(end: number, s: number) {
    const sc = this.score, D = Math.max(end, sc.track.durationSec || 0), old = this.acts.slice();
    // How loud each second is.
    const loud: number[] = []; for (let t = 0; t < end; t++) { let m = 0; for (let j = 0; j < 8; j++) m += (sampleEnvelope(sc.envelopes.mix, t + j / 8) || 0) + 0.4 * (sampleEnvelope(sc.envelopes.drums, t + j / 8) || 0); loud.push(m / 8); }
    const mean = (a: number, b: number) => { let m = 0, n = 0; for (let t = Math.floor(a); t < b && t < loud.length; t++, n++) m += loud[t]; return n ? m / n : 0; };
    const sorted = loud.slice().sort((a, b) => a - b), q = (f: number) => sorted[Math.floor((sorted.length - 1) * f)] ?? 0, lo = q(0.06), hi = Math.max(lo + 0.05, q(0.94));
    const moments = (sc.moments ?? []).filter(m => m.t < end), snap = (t: number, xs: { t: number }[], within: number) => xs.reduce((b, x) => Math.abs(x.t - t) < Math.abs(b - t) && Math.abs(x.t - t) <= within ? x.t : b, Infinity);

    // ------------------------------------------------ the end, first
    this.bow = this.finale = Infinity;
    if (sc.final && end > 20) {
      let t = loud.length - 1; const mid = q(0.5); while (t > end * 0.6 && mean(t - 3, t + 1) < mid * 0.7) t--; // (the last of it that is as full as the song; a tail may ring on)
      let bow = Math.min(end - 0.5, t + 1); const m = snap(bow, moments.filter(x => x.kind === 'break' || x.kind === 'stop' || x.kind === 'drop'), 3), b = snap(bow, sc.beats, 1);
      bow = m < Infinity ? m : b < Infinity ? b : bow; this.bow = bow;
      const long = clamp(end * 0.1, 10, 34), near = moments.filter(x => (x.kind === 'drop' || x.kind === 'lift') && x.t > bow - long * 1.7 && x.t < bow - long * 0.45).sort((x, y) => y.size - Math.abs(bow - y.t - long) / 60 - x.size + Math.abs(bow - x.t - long) / 60)[0];
      const p = snap(bow - long, sc.phrases, 10); this.finale = near?.t ?? (p < Infinity ? p : bow - long);
    }

    // ------------------------------------------------ where it changes
    const cuts: { t: number; k: number; size: number; role: Role }[] = [{ t: 0, k: 9, size: 0, role: 'opening' }];
    for (const m of moments) if (m.size >= 0.35) { if (m.kind === 'drop' || m.kind === 'lift') cuts.push({ t: m.t, k: 2 + m.size, size: m.size, role: 'lift' }); else if (m.kind === 'break') cuts.push({ t: m.t, k: 1.5 + m.size, size: m.size, role: 'break' }); }
    // (Kicks are easily missed in some songs: it is only a break if the drums are quieter there too.)
    const drums = (a: number, b: number) => { let m = 0, n = 0; for (let t = a; t < b; t += 0.5, n++) m += sampleEnvelope(sc.envelopes.drums, t) || 0; return n ? m / n : 0; }, usual = drums(0, end);
    const breaks = findBreaks(sc).filter(b => b.a < this.finale - 5 && drums(b.a, b.b) < usual * 0.75), long = breaks.slice().sort((a, b) => b.b - b.a - a.b + a.a)[0];
    for (const b of breaks) cuts.push({ t: b.a, k: 4, size: 0.5, role: 'break' }, { t: b.b, k: 4, size: 0.7, role: 'lift' });
    for (let i = 1; i < sc.sections.length; i++) { const x = sc.sections[i], d = mean(x.t, x.t + 10) - mean(x.t - 10, x.t); cuts.push({ t: x.t, k: 1, size: Math.abs(d), role: d > (hi - lo) * 0.3 ? 'lift' : d < (lo - hi) * 0.3 ? 'break' : 'groove' }); }
    if (this.finale < Infinity) { cuts.push({ t: this.finale, k: 8, size: 0.8, role: 'finale' }, { t: this.bow, k: 9, size: 1, role: 'tail' }); }
    const kept: typeof cuts = [];
    for (const c of cuts.sort((a, b) => b.k - a.k)) if (c.t < Math.max(end, 1) && !(c.t > this.finale && c.k < 8) && !kept.some(x => Math.abs(x.t - c.t) < 7)) kept.push(c);
    kept.sort((a, b) => a.t - b.t);
    // Nothing stays longer than about half a minute: long stretches are cut at the start of a phrase. Half way through the finale there is one more turn.
    const all: typeof kept = [];
    kept.forEach((c, i) => {
      const b = kept[i + 1]?.t ?? (sc.final ? D : end), n = c.role === 'tail' ? 1 : c.role === 'finale' ? (b - c.t > 13 ? 2 : 1) : Math.max(1, Math.round((b - c.t) / 25)); all.push(c);
      for (let j = 1; j < n; j++) { const want = c.t + ((b - c.t) * j) / n, downs = sc.beats.filter(x => x.downbeat), p = snap(want, sc.phrases, 6), d = snap(want, downs, 2), t = p < Infinity ? p : d < Infinity ? d : want; if (t > all[all.length - 1].t + 5 && t < b - 5) all.push({ t, k: 0, size: 0, role: c.role === 'finale' || c.role === 'break' ? c.role : 'groove' }); }
    });

    this.lifts = all.filter(c => c.role === 'lift').map(c => ({ t: c.t, size: Math.max(0.35, c.size) }));
    for (const m of moments) if (m.kind === 'build' && m.dur && m.t + m.dur < this.finale && !this.lifts.some(l => Math.abs(l.t - m.t - m.dur!) < 4)) this.lifts.push({ t: m.t + m.dur, size: m.size * 0.5 });
    if (this.finale < Infinity) this.lifts.push({ t: this.finale, size: 0.8 });
    this.lifts.sort((a, b) => a.t - b.t);

    // ------------------------------------------------ and what goes where
    let h = this.seed >>> 0; const rand = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const V = this.venues, used = V.map(() => 0), stood = new Map<string, number>(), last: number[] = [], asked = new Map<string, number>(), named = (n: string) => V.findIndex(v => v.name === n), climax = this.finale < Infinity ? this.finale : D;
    const gone = long ?? (() => { const b = all.filter(c => c.role === 'break' && c.t > 12).sort((x, y) => y.size - x.size)[0], i = b ? all.indexOf(b) : -1; return b ? { a: b.t, b: all[i + 1]?.t ?? end } : all.length > 3 ? { a: all[all.length >> 1].t, b: all[(all.length >> 1) + 1].t } : null; })();
    const acts: Act[] = []; let quiet = 0, emptied = 0;
    // The drop its effect pays off on: a big one, late enough to have something to pay off, and best of all the one that ends the emptiest stretch.
    const family = this.hold ? null : this.family, worth = (c: (typeof all)[number], i: number) => c.size + (gone && Math.abs(c.t - gone.b) < 1.5 ? 0.6 : 0) + Math.min(0.3, c.t / climax) - (c.t < climax * 0.28 ? 1.2 : 0) - ((all[i + 1]?.t ?? end) - c.t < 11 ? 9 : 0);
    const drop = family && !this.last_ ? all.filter((c, i) => c.role === 'lift' && worth(c, i) > 0).sort((x, y) => worth(y, all.indexOf(y)) - worth(x, all.indexOf(x)))[0] ?? null : null;
    // And a subtle one, in every song, taking turns: it builds up through what is there, and pays off on other lifts. Those parts must be somewhere it can be (`held`).
    const soft = this.families.filter(f => f.subtle), turns = soft.map((_, i) => soft[(this.turn + i) % soft.length]).sort((a, b) => Number(b.name === this.pay) - Number(a.name === this.pay)), quiets = this.hold ? [] : turns.slice(0, D > 200 ? 2 : 1), until = (i: number) => all[i + 1]?.t ?? end, held = new Map<number, Family>(), hits: { c: (typeof all)[number]; w: number; q: Family }[] = [];
    // (A long song has two of them, one big moment each.)
    for (const quietly of quiets) for (const c of all.filter((c, i) => c.role === 'lift' && c !== drop && c.t > climax * 0.2 && until(i) <= climax + 0.1 && until(i) - c.t > 8).sort((x, y) => y.size - x.size)) {
      if (hits.filter(h => h.q === quietly).length >= (quiets.length > 1 ? 1 : quietly.times ?? 1) || hits.some(h => Math.abs(h.c.t - c.t) < 70)) continue;
      const W = quietly.winds ?? WINDS, over = (w: number) => all.map((_, i) => i).filter(i => all[i] !== c && all[i].t < c.t && until(i) > c.t - w), w = [W, Math.min(12, W)].find(w => c.t - w > 5 && over(w).every(i => all[i].role !== 'break' && all[i] !== drop && !breaks.some(b => b.a < until(i) - 1 && b.b > all[i].t + 1)));
      if (w) { hits.push({ c, w, q: quietly }); for (const i of [all.indexOf(c), ...over(w)]) if (!held.has(i)) held.set(i, quietly); }
    }
    // What the song comes back to. Parts that sound alike share a group (the analyser's), and a group keeps its place, its guest and
    // its effects: each time it returns they do, behind something else, a step stronger. (A part that goes on takes turns between two.)
    // The song has only so many places and guests to itself, so there is something left for the next one.
    const themes = new Map<string, { place: number; guest: string | null; takes: number }>(), few = clamp(Math.round(D / 55) + 1, 3, 6), company = clamp(Math.round(D / 90) + 1, 2, 5), own = new Set<number>(); let runOf = -1, run = 0;
    all.forEach((c, i) => {
      const a = c.t, b = all[i + 1]?.t ?? (sc.final ? D + 10 : 1e9), p = clamp(a / climax), e = clamp((mean(a, Math.min(b, end)) - lo) / (hi - lo));
      const inBreak = c.role === 'break' || breaks.some(x => a >= x.a - 1 && a < x.b - 1), before = old.find(x => Math.abs(x.a - a) < 0.5 && a <= s);
      const last_ = acts[i - 1], was = last_ && V[last_.place], group = sectionAt(sc, Math.min(a + 2, (a + b) / 2)).section?.group ?? 0; if (group === runOf) run++; else { runOf = group; run = 0; }
      const plain = !['finale', 'tail'].includes(c.role), key = !plain ? c.role : inBreak ? `break ${group}` : `${group}${run % 2 ? 'b' : ''}`, known = themes.get(key), take = (known?.takes ?? 0) + 1;
      // The ceiling climbs all through the song; within it, the louder the fuller. A break takes away more than half.
      const base = (c.role === 'opening' ? 0.1 + 0.1 * e : (0.22 + 0.5 * p ** 0.9) * (0.55 + 0.45 * e) * (inBreak ? 0.42 : 1)) + (plain && !inBreak ? Math.min(0.12, (take - 1) * 0.05) : 0);
      // Nothing but space and galaxies: where the drums are gone a while (the longest time of all, and one more), and once where a part comes round for the third time.
      const gap = !!gone && a >= gone.a - 1 && a < gone.b - 1, other = !gap && emptied < 2 && (breaks.some(x => x.b - x.a > 11 && Math.abs(x.a - a) < 1) || (c.role === 'break' && b - a > 15)) && !acts.some(x => x.bare && a - x.b < 40), third = plain && !inBreak && !held.has(i) && take >= 3 && c.role !== 'lift' && emptied < 2 && b - a > 12 && !acts.some(x => x.bare && a - x.b < 40);
      const space = gap || other || third;
      // The big one, on its drop. And once, where it is quiet but not empty, a sunset or a lamp.
      const scene = before ? before.scene : this.hold || !plain ? null : c === drop ? family!.name
        : !space && !held.has(i) && a > 20 && b - a > 14 && (c.role === 'break' || (c.role === 'groove' && p > 0.3 && base < 0.33)) && !acts.some(x => x.scene === this.interlude) ? this.interlude : null;
      const suited = (j: number) => !held.get(i)?.stages || held.get(i)!.stages!.includes(V[j].stage); let place: number;
      if (before) place = before.place;
      else if (c.role === 'finale' && !this.hold) place = last_?.role === 'finale' ? named('the kaleidoscope with the tumble in it') : named('the finale');
      else if (c.role === 'tail' && !this.hold) place = named(this.after[this.ending] ?? 'the deep');
      else if (scene) place = named('still water');
      else if (space && !this.hold) place = named(emptied % 2 ? 'the void' : 'the deep');
      else if (known && known.place !== last_?.place && V[known.place].stage !== 'space' && (!this.hold || V[known.place].stage === this.hold) && suited(known.place)) place = known.place;
      else {
        const want = clamp(base * 1.15 + (c.role === 'lift' ? 0.3 : 0)), stood_ = this.hold ? V.filter(v => v.stage === this.hold).length : 0, full = own.size >= few;
        const cost = V.map((v, j) => (v.only && !(this.hold && stood_ < 2) ? 50 : 0) + (this.hold ? (v.stage === this.hold ? 0 : 99) : v.stage === 'space' ? 2 : 0) + (j === last_?.place && !(stood_ === 1) ? 5 : 0) + (full && !own.has(j) ? 1.6 : 0) + (this.past.has(j) ? 0.3 : 0)
          + Math.abs(v.wild - want) * 1.1 + used[j] * 0.3 + (stood.get(v.stage) ?? -1) * 0.16 + (last.includes(j) ? 0.5 : 0) + (was && was.stage === v.stage && !this.hold ? 0.3 : 0) + (v.solid && want < 0.6 ? 0.5 : 0) + (c.role === 'opening' ? (v.stage === 'horizon' ? 0 : 0.6) : 0)
          + (suited(j) ? 0 : 9) - (v.often ?? 0) + rand() * 0.25
          // (The kaleidoscope is too good to spend in the first minute.)
          + (v.name.includes('kaleidoscope') ? (p < 0.25 ? 1 : 0) + (last.slice(0, 2).some(x => V[x].name.includes('kaleidoscope')) ? 1.5 : 0) : 0));
        place = cost.indexOf(Math.min(...cost)); if (plain) own.add(place);
      }
      const bare = before?.bare ?? (space && V[place].stage === 'space' && !this.hold); if (bare) emptied++;
      used[place]++; stood.set(V[place].stage, (stood.get(V[place].stage) ?? 0) + 1); last.unshift(place); last.length = Math.min(3, last.length);
      // Every other part or so has a guest, which comes back with it; never the loud ones, nor the very beginning. Before a lift, the dust that is on its way to it.
      let guest: string | null = null, from = a + 1, to = from + GUEST; const mirrors = V[place].name.includes('kaleidoscope'), room = b - a > 13 && plain && !bare && !scene && c.role !== 'opening' && (!V[place].solid || mirrors);
      if (before) ({ guest, from, to } = before);
      else if (room) {
        const again = known?.guest && last_?.guest !== known.guest && (!mirrors || BIG.includes(known.guest)) ? known.guest : null;
        if (again) guest = again;
        else if (mirrors || known || (++quiet % 3 !== 0 && base < 0.75)) {
          // (In the mirrors, always one of the big soft shapes.)
          const ask = mirrors ? BIG : base < 0.35 ? GUESTS.quiet : GUESTS.middling, waits = !mirrors && all[i + 1]?.role === 'lift' && !asked.has('the appointment');
          guest = waits ? 'the appointment' : ask.map((g, j) => ({ g, k: (asked.get(g) ?? 0) * 3 + (!asked.has(g) && asked.size >= company ? 12 : 0) + j + rand() * 2 + (1 - suits(g, base)) * 8 + (acts.slice(-2).some(x => x.guest === g) ? 15 : 0) })).sort((x, y) => x.k - y.k)[0].g;
        }
        if (guest === 'the appointment') { from = Math.max(a + 1, b - GUEST); to = b + 3; }
        if (guest) asked.set(guest, (asked.get(guest) ?? 0) + 1);
      }
      if (scene) {} else if (known) { known.takes++; known.guest ??= guest; } else if (plain) themes.set(key, { place, guest, takes: 1 });
      const backs = V[place].backs ?? [''], behind = backs[(used[place] - 1 + Math.floor(this.seed % 7)) % backs.length];
      // The dance floor has three grounds: a pool when it is calm, wet pavement in the middle, tiles when it is full. Coming back, it may have the next one up.
      const ground = !V[place].floors || !plain ? '' : ['pool', 'wet pavement', ''][Math.min(2, (base < 0.34 ? 0 : base < 0.52 ? 1 : 2) + (take > 1 && take % 2 === 0 ? 1 : 0))], back = before?.back ?? [behind, ground].filter(Boolean).join('+');
      acts.push({ a, b, role: c.role, base, place, back, guest, from, to, theme: scene ?? key, take, bare, scene });
    });
    // Its small versions, spread over what comes before: not where it is empty, nor in the mirrors, nor where something else has the scene. Each is that part's guest.
    const past = this.visits.filter(v => v.from <= s), big = acts.find(x => x.scene === family?.name && x.a > s - 60) ?? (family && this.last_ ? acts.find(x => x.role === 'tail') : undefined); this.visits = past.slice();
    // (The subtle one's big moments go in first, as chosen above, and everything small keeps out of their way.)
    const mine = (q: Family) => this.visits.filter(v => v.name === q.name), fits = (x: Act, q: Family) => !x.bare && !x.scene && (!q.stages || q.stages.includes(V[x.place].stage)), clear = (a: number, b: number, q: Family) => acts.every(x => x.b <= a || x.a >= b || fits(x, q)) && !this.visits.some(v => v.from < b && v.to > a);
    for (const { c, w, q } of hits) { const x = acts.find(x => x.a === c.t)!; if (c.t - w > s && clear(c.t - w, x.b, q) && !(big && big.a - WINDS < x.b && big.b > c.t - w) && mine(q).filter(v => v.big).length < (q.times ?? 1)) this.visits.push({ name: q.name, step: 0, of: 0, hit: x.a, from: x.a - w, to: x.b, big: true }); }
    if (family && big && !past.some(v => v.big && v.name === family.name)) {
      const could = acts.filter(x => x.b <= big.a && x.a > Math.max(s, 8) && x.b - x.a > 11 && !this.visits.some(v => v.from < x.a + 1 + GUEST && v.to > x.a) && !x.bare && !x.scene && ['opening', 'groove', 'lift'].includes(x.role) && !V[x.place].name.includes('kaleidoscope')), was_ = past.filter(v => v.name === family.name).length, n = Math.min(family.seeds - was_, could.length), of = was_ + Math.max(0, n);
      for (let j = 0; j < n; j++) { const x = could[Math.floor(((j + 0.5) * could.length) / n)], from = x.a + 1; x.guest = null; this.visits.push({ name: family.name, step: was_ + j + 1, of, hit: x.a, from, to: Math.min(x.b - 0.5, from + GUEST), big: false }); }
      const hit = big.role === 'tail' ? this.bow : big.a; this.visits.push({ name: family.name, step: of + 1, of, hit, from: hit - WINDS, to: big.role === 'tail' ? this.close : big.b, big: true });
    }
    // The subtle one's: the big ones as chosen above, and small ones where there is room before them.
    for (const quietly of quiets) {
      const first = Math.min(...mine(quietly).filter(v => v.big).map(v => v.from)), done = mine(quietly).filter(v => !v.big).length, n0 = quietly.seeds - done;
      const could = first < Infinity ? acts.filter(x => x.a > Math.max(s, 8) && x.a + 10 < Math.min(first - 3, x.b) && clear(x.a + 1, x.a + 10, quietly)) : [], n = Math.max(0, Math.min(n0, could.length));
      for (let j = 0; j < n; j++) { const x = could[Math.floor(((j + 0.5) * could.length) / n)]; this.visits.push({ name: quietly.name, step: 0, of: 0, hit: x.a, from: x.a + 1, to: x.a + 10, big: false }); }
      // (Counted again in the order they come.)
      const all_ = mine(quietly).sort((x, y) => x.hit - y.hit), of = all_.filter(v => !v.big).length; let k = 0; for (const v of all_) { v.of = of; v.step = v.big ? of + 1 : ++k; }
      this.visits.sort((x, y) => x.hit - y.hit);
    }
    this.mine = own;

    this.acts = acts; if (sc.final) this.tell?.(`The plan for ${sc.track.title}:\n${this.story}`);
  }

  /** The whole plan, a line to an act. */
  get story() { const t = (x: number) => x > 9e8 ? '...' : `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`; return this.acts.map(x => `  ${t(x.a)} ${x.role.padEnd(8)} ${'#'.repeat(Math.round(this.level(x.a + Math.min(6, (x.b - x.a) / 2), x) * 20)).padEnd(21)}${this.venues[x.place].stage.padEnd(8)} ${this.venues[x.place].name}${x.back ? `, ${x.back} behind` : ''}${x.guest ? `; ${x.guest} at ${t(x.from)}` : ''}${x.bare ? '; nothing in front' : ''}${x.scene ? `; ${x.scene.toUpperCase()}` : ''}   [${x.theme}${x.take > 1 ? `, time ${x.take}` : ''}]`).concat(this.visits.map(v => `  ${t(v.hit)} ${v.name}, ${v.big ? 'the big one' : `small, ${v.step} of ${v.of}`}`)).join('\n'); }
}
