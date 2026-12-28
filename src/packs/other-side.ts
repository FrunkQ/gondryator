import type { Pack } from './types';

// The other window of the Star Guitar carriage. The main window stays faithful to the original
// video; this side is where the train goes somewhere it never could: lavender country under a
// Provençal sky, a pop-up book that folds flat and stands up again on the beat, then out between the
// planets (and on breaks and drops, the disco takes over: render/otherside.ts). Same score, same mapping, same beat-sync, just
// other worlds. It alternates world at every section of the track.
export const OTHER_SIDE: Pack = {
  id: 'other-side',
  name: 'The other window',
  credits: '',
  viewpoint: 'fixed-window',
  rig: { type: 'lateral-rail', speed: 24, eyeHeight: 2.7, maxYaw: 70, maxPitch: 28, fov: 52 },
  spawnMode: 'pass-by',
  layers: [
    { id: 'fence', depth: 4.6, depthJitter: 0.1, scale: 0.9, scaleByVel: 0.3,
      models: { provence: ['vine-stake'], cosmos: ['beacon', 'nav-light'], paper: ['pull-tab', 'pull-tab-blue'] }, float: { cosmos: { y: [-0.8, 2.2] } } },
    { id: 'trackside', depth: 7.2, scale: 0.95, scaleByVel: 0.15,
      models: { provence: ['poplar'], cosmos: ['asteroid'], paper: ['card-tree', 'card-fir', 'card-poplar'] }, float: { cosmos: { y: [-1.5, 2.5], scale: 0.5 } } },
    { id: 'near', depth: 19, depthJitter: 3, scale: 0.9, scaleByVel: 0.3,
      models: { provence: ['sunflowers', 'hay-bales', 'stone-hut'], cosmos: ['satellite', 'halo-gate', 'asteroid', 'cargo-pod'], paper: ['popup-house', 'popup-cottage', 'popup-barn'] },
      float: { cosmos: { y: [-5, 4], scale: 0.7 } }, rare: { chance: 0.05, models: { paper: ['paper-swan'] } },
      tints: { provence: ['#ffffff', '#fff1d6'], cosmos: ['#ffffff', '#ffe0f0', '#e0f0ff'] } },
    { id: 'mid', depth: 38, depthJitter: 3, scale: 1, scaleByVel: 0.25, lengthByDur: 0.85, stretch: ['lavender-row', 'freighter', 'concertina-hedge', 'concertina-wave'],
      models: { provence: ['lavender-row', 'lavender-row', 'farmhouse'], cosmos: ['space-station', 'freighter', 'star-dock'], paper: ['concertina-hedge', 'concertina-hedge', 'concertina-wave'] },
      float: { cosmos: { y: [-14, 10], scale: 0.62 } },
      tints: { provence: ['#ffffff', '#f4e8ff'], cosmos: ['#ffffff', '#ffe6c8'] } },
    { id: 'row', depth: 62, depthJitter: 2, scale: 1, scaleByVel: 0.1, pitchCenter: 64, heightPerSemitone: 0.09,
      models: { provence: ['cypress', 'poplar'], cosmos: ['crystal', 'light-spire'], paper: ['card-tower', 'card-tower-blue'] }, float: { cosmos: { y: [-6, 0], perSemitone: 0.9, scale: 0.75 } },
      tints: { provence: ['#ffffff'], cosmos: ['#ffffff', '#ffc8f0', '#c8ffe8', '#fff0b0'] } },
    { id: 'far', depth: 170, depthJitter: 30, scale: 1, scaleByVel: 0.3,
      models: { provence: ['chateau', 'church-tower', 'hill'], cosmos: ['gas-giant', 'ringed-planet', 'moon', 'comet'], paper: ['paper-range'] }, float: { cosmos: { y: [-50, 34], scale: 0.8 } },
      tints: { provence: ['#ffffff'], cosmos: ['#ffffff', '#c8d8ff', '#ffd0c0'] } },
  ],
  mapping: [
    { match: { stem: 'drums', kind: 'kick' }, layer: 'trackside', tier: 1 },
    { match: { stem: 'drums', kind: 'snare' }, layer: 'near', tier: 2 },
    { match: { stem: 'drums', kind: 'hat' }, layer: 'fence', tier: 3 },
    { match: { stem: 'bass', kind: 'note' }, layer: 'mid', tier: 2 },
    { match: { stem: 'other', kind: 'note', minDur: 1.2 }, layer: 'far', tier: 2 },
    { match: { stem: 'vocals', kind: 'note' }, layer: 'row', tier: 1 },
    { match: { stem: 'other', kind: 'note' }, layer: 'row', tier: 1 },
  ],
  ambient: [
    { depthMin: 20, depthMax: 140, density: { provence: 3, cosmos: 5, paper: 4 }, float: { cosmos: [-22, 14] },
      models: { provence: ['cypress', 'tree', 'bush'], cosmos: ['asteroid'], paper: ['card-bush', 'card-tree', 'card-fir', 'card-bush'] }, scale: [0.7, 1.6] },
  ],
  ridges: [
    { pitch: 'leadPitch', depth: 190, spacing: 9, minDur: 0.45, pitchCenter: 69, heightPerSemitone: 0.06, minScale: 0.35, maxScale: 2.2,
      models: { provence: ['ridge'], cosmos: ['light-ribbon'], paper: ['paper-swell'] }, tints: { provence: ['#fff0e0'], cosmos: ['#ffc8f0', '#c8ffe8'] } },
    { pitch: 'bassPitch', depth: 120, spacing: 8, minDur: 0.5, pitchCenter: 40, heightPerSemitone: 0.07, minScale: 0.3, maxScale: 2,
      models: { provence: ['lavender-ridge'], cosmos: ['light-ribbon'], paper: ['paper-swell'] } },
  ],
  idle: [],
  themes: [
    { name: 'provence', ground: { base: '#a8aa68', stripes: ['#a8aa68'] } },
    { name: 'paper', ground: { base: '#f4ead2', stripes: ['#f4ead2'] } },
    { name: 'cosmos', ground: { base: '#000000', stripes: ['#000000'] } },
  ],
  themeCycle: ['paper', 'cosmos', 'provence'],
  themeBySection: { intro: 'provence', outro: 'provence' },
  pageTurn: true,
  ownMoments: ['paper'],
  light: [],
  title: { template: 'station-board' },
  window: { width: 2.1, height: 1.1, bottom: -0.47, pillar: 0.26, distance: 1.0, frame: '#7d8483', wall: '#c4bdac' },
};
