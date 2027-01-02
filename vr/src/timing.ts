// How long each thing in the show takes to draw, by itself, so that we know what to trim: every place, every painted
// element, every form for the sky, every solo and every wash. (node dist/app.mjs --bench --each --size 2300 [--kinds sky,solo])
//
// Everything but the places is timed over an empty floor and given as what it adds to that.
import { ELEMENTS } from '../../src/render/visualiser';
import { FORMS } from '../../src/render/solid-forms';
import { PLACES } from './places';
import { SOLOS } from './solos';
import { WASHES } from './wash';

interface Bench {
  show: any; say: (line: string) => void;
  /** Play this stretch of the song, calling `each` for every frame. */ run: (from: number, to: number, each?: () => Promise<void>) => Promise<void>;
  /** Draw both eyes, and wait for the card to finish. */ draw: () => Promise<void>;
  /** Where in the song (s): somewhere busy. */ at: number;
  /** Only these (place, painted, sky, solo, wash), to do it in shorter runs. */ kinds?: string[];
}

export async function timeEach({ show, say, run, draw, at, kinds }: Bench) {
  const empty = PLACES.findIndex(p => p.name === 'the empty floor'), rows: { kind: string; name: string; ms: number; slow: number }[] = [];
  const time = async (set: { place?: number; elements?: number[]; back?: string; solo?: string | null; wash?: string }) => {
    show.fill.only = set.place ?? empty; show.pin = set.elements ?? []; show.fill.onlyBack = set.back ?? ''; show.pinSolo = set.solo ?? null; show.wash.want = set.wash ?? 'none';
    show.vis.applyScene(show.vis.makeScene()); await run(at - 1.5, at);
    const t: number[] = []; let n = 0; await run(at, at + 0.5, async () => { const t0 = performance.now(); await draw(); if (n++ >= 12) t.push(performance.now() - t0); });
    t.sort((a, b) => a - b); return { ms: t[t.length >> 1], slow: t[Math.floor(t.length * 0.9)] };
  };
  const bare = async () => (await time({})).ms, before = await bare();
  const add = async (kind: string, name: string, set: Parameters<typeof time>[0]) => { if (!kinds || kinds.includes(kind)) rows.push({ kind, name, ...(await time(set)) }); };
  for (let i = 0; i < PLACES.length; i++) await add('place', PLACES[i].name, { place: i });
  for (let i = 0; i < ELEMENTS.length; i++) await add('painted', ELEMENTS[i].name, { elements: [i] });
  for (const f of FORMS) if (f.where === 'sky') await add('sky', f.name, { back: f.name });
  for (const s of SOLOS) await add('solo', s, { solo: s });
  for (const w of WASHES) if (w !== 'none') await add('wash', w, { wash: w });
  // (Measured again at the end: if this has moved, something else was using the card.)
  const after = await bare(), base = (before + after) / 2;
  say(`Empty floor: ${before.toFixed(2)} ms at the start, ${after.toFixed(2)} at the end`);
  for (const kind of ['place', 'painted', 'sky', 'solo', 'wash'].filter(k => !kinds || kinds.includes(k))) {
    say(kind === 'place' ? 'Places, whole frame:' : `${kind}, added to the empty floor:`);
    for (const r of rows.filter(r => r.kind === kind).sort((a, b) => b.ms - a.ms)) { const less = kind === 'place' ? 0 : base; say(`  ${(r.ms - less).toFixed(2)} ms, slowest tenth ${(r.slow - less).toFixed(2)}  ${r.name}`); }
  }
}
