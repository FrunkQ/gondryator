// The Star Guitar train, laid out for a headset. On a flat screen the poles can whip by five metres off; with two eyes in the
// carriage that is only a blur. So the music has moved out to the middle distance, where an eye can take hold of a thing and
// follow it, and what is close is quiet: tracks that come and go, low bushes, the verge. The carriage is for one, so that
// both windows are at your elbows.
import { STAR_GUITAR } from '../../src/packs/star-guitar';
import { OTHER_SIDE } from '../../src/packs/other-side';
import type { Pack, PackLayer } from '../../src/packs/types';

/** How much further off everything stands, this side and the other (m). One figure for all of it, so nothing that stood clear now collides. */
const OUT = 17, OUT_OTHER = 12;
/** Metres a second: a little under the website's 24. */
const SPEED = 20;
/** Where the kicks stand, and the hats just beyond them. */
const KICK = 7.2 + OUT, HAT = KICK + 3.6;

const CABIN: Pack['window'] = { ...STAR_GUITAR.window, width: 2.7, height: 1.02, bottom: -0.34, pillar: 0.26, distance: 0.62, back: 0.62, count: 1, roof: 0.92 };

/** Further off, and as much bigger as keeps it easy to see (not so much that it looks no further away). */
const layers = (L: PackLayer[], out: number, grow: Record<string, number>): PackLayer[] => L.map(l => ({ ...l, depth: l.id === 'fence' ? 7.2 + out + 3.6 : l.depth + (l.id === 'far' ? 0 : out), scale: (l.scale ?? 1) * (grow[l.id] ?? 1) }));

const S = STAR_GUITAR, every = ['industrial', 'town', 'country'];
export const TRAIN_VR: Pack = {
  ...S,
  rig: { ...S.rig, speed: SPEED },
  layers: layers(S.layers, OUT, { fence: 1.7, trackside: 1.15, near: 1.25, mid: 1.15, row: 1.12 }),
  ambient: [
    // The verge: knee-high bushes, thick on the ground, and nothing that asks to be looked at.
    { depthMin: 6.6, depthMax: 18.2, density: { industrial: 40, town: 44, country: 56 }, models: { industrial: ['bush'], town: ['bush'], country: ['bush'] }, scale: [0.2, 0.42] },
    ...S.ambient.map(a => ({ ...a, depthMin: a.depthMin + OUT, depthMax: a.depthMax + (a.depthMax > 150 ? 8 : OUT) })),
  ],
  ridges: S.ridges!.map(r => ({ ...r, depth: r.depth + (r.depth < 150 ? OUT : 8) })),
  idle: S.idle!.map(i => ({ ...i, depth: i.model === 'fence-post' ? HAT : i.depth + (i.depth > 100 ? 0 : OUT) })),
  // One line beside ours and one out under the poles' wire, always there; between them, one that leaves ours and comes back,
  // then one that leaves the far line and comes back, turn about.
  lines: [
    { z: -4.3, from: -4.3, themes: [], main: true },
    { z: -10.4, from: -4.3, themes: every, spell: 210, turn: 0 },
    { z: -KICK + 2.9, from: -KICK + 2.9, themes: [], main: true },
    { z: -13.6, from: -KICK + 2.9, themes: every, spell: 210, turn: 1, sway: 0.5 },
    { z: 4.6, from: 0, themes: ['town', 'industrial'] },
  ],
  sectionEvents: { ...S.sectionEvents, breakdownDepth: KICK - 2.9 },
  crossing: { ...S.crossing!, layers: { ...S.crossing!.layers,
    fence: { models: ['float-lantern'], depth: 19, jitter: 1.5, scale: 0.5, tints: ['#bfe0ff'] },
    trackside: { models: ['channel-buoy'], depth: 27, jitter: 1.5, scale: 1.25 },
    near: { models: ['mooring-dolphin'], depth: 35, jitter: 2, scale: 1.2 },
    mid: { ...S.crossing!.layers.mid, depth: 62 },
    row: { ...S.crossing!.layers.row, depth: 42, from: 24, scale: 1.3 },
  } },
  river: {
    fence: { models: ['float-lantern'], depth: 18, jitter: 1.5, scale: 0.5, tints: ['#bfe0ff'] },
    trackside: { models: ['channel-buoy'], depth: 24, jitter: 1, scale: 1.2 },
    near: { models: ['swans', 'mooring-dolphin', 'workboat'], depth: 31, jitter: 2, scale: 0.9 },
    mid: { ...S.river!.mid, depth: 43, jitter: 4 },
  },
  window: CABIN,
};

export const OTHER_VR: Pack = {
  ...OTHER_SIDE,
  rig: { ...OTHER_SIDE.rig, speed: SPEED },
  layers: layers(OTHER_SIDE.layers, OUT_OTHER, { fence: 1.5, trackside: 1.15, near: 1.15, mid: 1.1, row: 1.08 }),
  ambient: OTHER_SIDE.ambient.map(a => ({ ...a, depthMin: a.depthMin + OUT_OTHER, depthMax: a.depthMax + OUT_OTHER })),
  ridges: OTHER_SIDE.ridges!.map(r => ({ ...r, depth: r.depth + OUT_OTHER })),
  window: CABIN,
};
