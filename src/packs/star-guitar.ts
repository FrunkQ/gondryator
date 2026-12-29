import type { Pack } from './types';
import { VIEW } from './views';

// Pack 1: a homage to Michel Gondry's video for The Chemical Brothers' "Star Guitar" (2002).
// All models are original and procedural. Kick -> catenary poles, snare -> sheds and walls,
// hats -> fence posts, bass -> warehouses and farmhouses, lead -> a row of buildings whose
// heights follow the melody, pads -> silos, cooling towers and church towers on the horizon.
export const STAR_GUITAR: Pack = {
  id: 'star-guitar',
  name: 'Star Guitar (train window)',
  credits: "In homage to Michel Gondry's Star Guitar for The Chemical Brothers (2002). All scenery is original.",
  inspiration: { title: 'The Chemical Brothers - Star Guitar (Official Music Video)', url: 'https://www.youtube.com/watch?v=0S43IwBF0uM' },
  vehicle: 'train',
  otherSide: 'other-side',
  viewpoint: 'fixed-window',
  rig: { ...VIEW.window, type: 'lateral-rail', speed: 24, speedByEnergy: 0.25, eyeHeight: 2.7, maxYaw: 70, lookYaw: 180, maxPitch: 28, fov: 52 },
  spawnMode: 'pass-by',
  layers: [
    { id: 'fence', depth: 4.6, depthJitter: 0.1, scale: 0.9, scaleByVel: 0.3, vary: { bars: 1, borrow: 0.25 },
      models: { industrial: ['fence-post'], town: ['marker-post', 'fence-post'], country: ['vine-stake', 'fence-post'] } },
    { id: 'trackside', depth: 7.2, scale: 0.92, scaleByVel: 0.12, vary: { bars: 1, borrow: 0.3 },
      // The pole on every kick, but each stretch of line its own kit: wires and colour lights in the
      // yards, lamps and wires through town, telegraph poles and semaphores out in the country
      // (with the odd wire pole still holding the overhead line up).
      models: {
        industrial: ['catenary-pole', 'colour-signal', 'catenary-pole', 'catenary-pole', 'relay-cabinet', 'catenary-pole', 'colour-signal'],
        town: ['lamp-post', 'catenary-pole', 'lamp-post', 'colour-signal', 'catenary-pole', 'lamp-post'],
        country: ['telegraph-pole', 'catenary-pole', 'semaphore', 'telegraph-pole', 'telegraph-pole', 'catenary-pole', 'semaphore'],
      } },
    // Busy passages: a note close behind the last big object gets a small one (`crowd`), so every
    // beat still shows without a wall of buildings.
    { id: 'near', depth: 19, depthJitter: 3, scale: 0.62, scaleByVel: 0.3, vary: { bars: 1, borrow: 0.2 },
      crowd: { gap: 14, scale: 0.8, models: { industrial: ['bush', 'hedge'], town: ['bush', 'hedge'], country: ['bush', 'hay-bales'] } },
      models: {
        // Mostly green, with a building now and then (repeats weight the pick: same sound, same object).
        industrial: ['tree-clump', 'shed', 'hedge', 'birch-clump', 'container', 'allotment', 'tree-clump', 'hedge', 'garages', 'birch-clump', 'signal-box', 'hedge'],
        town: ['tree-clump', 'garden', 'hedge', 'cottage', 'birch-clump', 'allotment', 'tree-clump', 'garden', 'wall-house', 'hedge', 'birch-clump', 'hoarding'],
        // The countryside is fields, hedges and copses; the odd hut.
        country: ['field', 'tree-clump', 'hedge', 'hay-bales', 'field', 'birch-clump', 'hedge', 'tree-clump', 'field', 'stone-hut'],
      },
      rare: { chance: 0.03, models: { industrial: ['greenhouse'], town: ['greenhouse', 'dovecote'], country: ['dovecote', 'greenhouse'] } },
      tints: { industrial: ['#ffffff', '#d8e0e6', '#e8ddd0'], town: ['#ffffff', '#ffe9d6', '#f0f4ff'], country: ['#ffffff', '#f6ead2'] } },
    { id: 'mid', depth: 38, depthJitter: 3, scale: 0.7, scaleByVel: 0.25, lengthByDur: 0.85, stretch: ['warehouse', 'terrace', 'hedge', 'farmhouse', 'viaduct'],
      crowd: { gap: 22, scale: 0.9, models: { industrial: ['tree', 'bush'], town: ['plane-tree', 'bush'], country: ['tree', 'bush', 'cypress'] } },
      models: { industrial: ['warehouse', 'tree-clump', 'tank', 'birch-clump', 'gravel-works', 'hedge', 'gasholder', 'tree-clump', 'terrace'], town: ['apartment', 'tree-clump', 'terrace', 'garden', 'warehouse', 'birch-clump'], country: ['tree-clump', 'field', 'hedge', 'farmhouse', 'tree-clump', 'field', 'birch-clump', 'barn', 'hedge', 'viaduct'] },
      rare: { chance: 0.03, models: { industrial: ['big-wheel'], town: ['big-wheel', 'folly'], country: ['windmill', 'folly'] } },
      tints: { industrial: ['#ffffff', '#dfe3e0', '#f2e6dc'], town: ['#ffffff', '#ffe4c8', '#ffd9cc', '#f7f0d8'], country: ['#ffffff', '#ffeccc'] } },
    { id: 'row', depth: 62, depthJitter: 2, scale: 0.8, scaleByVel: 0.1, pitchCenter: 64, heightPerSemitone: 0.06,
      crowd: { gap: 7, scale: 0.8, models: { industrial: ['tree'], town: ['plane-tree'], country: ['cypress', 'tree'] } },
      models: { industrial: ['factory-block', 'town-block', 'factory-block-low', 'town-block-gable'], town: ['town-block', 'town-block-gable', 'town-block-mansard'], country: ['tree-line', 'cypress-row', 'tree-line'] },
      tints: { industrial: ['#ffffff', '#e6e2da'], town: ['#ffffff', '#ffe0c0', '#ffd0c0', '#fff2c8', '#e8f0ff'], country: ['#ffffff', '#fff0d0'] } },
    { id: 'far', depth: 170, depthJitter: 30, scale: 0.85, scaleByVel: 0.3,
      models: { industrial: ['cooling-tower', 'silo', 'chimney', 'pylon', 'water-tower'], town: ['church-tower', 'water-tower', 'silo', 'pylon'], country: ['hill', 'church-tower', 'water-tower'] },
      rare: { chance: 0.08, models: { industrial: ['radio-mast', 'observatory'], town: ['observatory', 'folly'], country: ['windmill', 'observatory'] } } },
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
    { depthMin: 12, depthMax: 120, density: { industrial: 1.3, town: 1.7, country: 3 },
      models: { industrial: ['tree', 'bush', 'birch-clump', 'bush'], town: ['plane-tree', 'tree', 'bush', 'birch-clump'], country: ['tree', 'cypress', 'bush', 'plane-tree', 'tree-clump'] }, scale: [0.8, 1.3] },
    // Hedgerow trees and copses across the middle distance, so the fields run back in belts.
    { depthMin: 95, depthMax: 165, density: { industrial: 1.6, town: 1.4, country: 2.4 },
      models: { industrial: ['tree-line', 'tree-clump'], town: ['tree-line', 'plane-tree'], country: ['tree-line', 'tree-line', 'tree-clump'] }, scale: [0.8, 1.5] },
    // The town between its tall houses: a street before them, low terraces behind, and more roofs in the haze.
    { depthMin: 56, depthMax: 56, density: { industrial: 0.5, town: 0.85, country: 0 }, run: { step: 12.5, block: 3 },
      models: { industrial: ['street-walls', 'street-few', 'street-walls', 'street-van'], town: ['street-few', 'street-walls', 'street-cars', 'street-few', 'street-walls', 'street-van'], country: ['street-walls'] } },
    { depthMin: 71, depthMax: 71, density: { industrial: 0.6, town: 0.85, country: 0 }, run: { step: 12.5, block: 3 },
      models: { industrial: ['row-works', 'row-yard', 'row-homes', 'row-works'], town: ['row-homes', 'row-gable', 'row-homes', 'row-yard'], country: ['row-homes'] } },
    { depthMin: 93, depthMax: 93, density: { industrial: 0.4, town: 0.7, country: 0 }, run: { step: 12.5, block: 4 },
      models: { industrial: ['row-works', 'row-homes'], town: ['row-gable', 'row-homes'], country: ['row-homes'] } },
  ],
  // Held and sliding notes: the melody as a mountain ridge on the horizon, the bass as low hills.
  ridges: [
    { pitch: 'leadPitch', depth: 190, spacing: 9, minDur: 0.45, pitchCenter: 69, heightPerSemitone: 0.06, minScale: 0.35, maxScale: 2.2,
      models: { industrial: ['ridge'], town: ['ridge'], country: ['ridge'] }, tints: { industrial: ['#d8d2c4'], town: ['#ffffff'], country: ['#f0f4e8'] } },
    { pitch: 'bassPitch', depth: 135, spacing: 8, minDur: 0.5, pitchCenter: 40, heightPerSemitone: 0.07, minScale: 0.3, maxScale: 2,
      models: { industrial: ['ridge-low'], town: ['ridge-low'], country: ['ridge-low'] }, tints: { industrial: ['#c8c4a8'], town: ['#ffffff'], country: ['#ffffff'] } },
  ],
  idle: [
    { model: 'catenary-pole', depth: 7.2, spacing: 48 },
    { model: 'fence-post', depth: 4.6, spacing: 6 },
    { model: 'shed', depth: 19, spacing: 70, jitter: 30, chance: 0.5 },
    { model: 'warehouse', depth: 40, spacing: 90, jitter: 40, chance: 0.6 },
    { model: 'silo', depth: 170, spacing: 260, jitter: 80, chance: 0.7 },
  ],
  themes: [
    { name: 'industrial', ground: { base: '#a39d88', stripes: ['#9c9783', '#aea791', '#a0a07c', '#b4ab90', '#93997a'] } },
    { name: 'town', ground: { base: '#a4a678', stripes: ['#98a46c', '#b6ae82', '#c0b48e', '#9cab74'] } },
    { name: 'country', ground: { base: '#a8aa68', stripes: ['#c4b670', '#98a85c', '#d2bd7e', '#8aa058', '#a597ba'], rows: true } },
  ],
  themeCycle: ['industrial', 'town', 'country'],
  themeBySection: { breakdown: 'country', intro: 'industrial' },
  clouds: 0.5,
  weather: true,
  // Low sun behind the train at both ends of the song: long shadows, light through the leaves, haze
  // that glows. Round to our side of the line in the middle, so the houses stand in full sun.
  light: [
    { at: 0.0, sky: '#4f7fb8', horizon: '#dcbfa2', sun: '#ffcf9a', sunIntensity: 3.6, sunElevation: 13, sunAzimuth: -70, fog: 0.0019 },
    { at: 0.3, sky: '#3f78bd', horizon: '#bccbd6', sun: '#fff0da', sunIntensity: 4.3, sunElevation: 32, sunAzimuth: -112, fog: 0.0011 },
    { at: 0.6, sky: '#3b74bb', horizon: '#b9cad8', sun: '#fff2e0', sunIntensity: 4.4, sunElevation: 42, sunAzimuth: -124, fog: 0.001 },
    { at: 0.85, sky: '#4a71a8', horizon: '#dfb98f', sun: '#ffc07a', sunIntensity: 3.7, sunElevation: 15, sunAzimuth: -78, fog: 0.0017 },
    { at: 1.0, sky: '#46598c', horizon: '#e39a6a', sun: '#ff9450', sunIntensity: 3.0, sunElevation: 5, sunAzimuth: -64, fog: 0.0022 },
  ],
  title: { template: 'station-board' },
  // The main window stays photographic, like the original; the looks bloom as you turn round to the
  // other window, and only show out of it (see FxDirector.split).
  fx: { cycle: ['clean', 'prism', 'hyper', 'trip', 'fold', 'tunnel', 'kaleido', 'thermal', 'echo', 'liquid'], bySection: { breakdown: 'liquid', intro: 'clean' } },
  sectionEvents: { onNewSection: 'overpass', onBreakdown: 'train-car' },
  // When the drums drop out: over the water, through the night, to sunrise on the drop.
  crossing: { theme: 'country', layers: {
    fence: { models: ['wall-lamp'], depth: 7.6 },
    trackside: { models: ['channel-buoy'], depth: 15.5, jitter: 1.5 },
    near: { models: ['mooring-dolphin'], depth: 20, jitter: 2 },
    mid: { models: ['trawler-blue', 'yacht', 'trawler-red', 'trawler-green'], depth: 52, jitter: 5 },
    row: { models: ['float-lantern'], depth: 24, jitter: 3, pitchDepth: 1.1, tints: ['#ffffff', '#ffe2c4', '#ffd0b0', '#fff0c8'] },
    far: { models: ['sky-lantern'], depth: 82, jitter: 18, scale: 1.5, y: 24, pitchY: 1.1 },
  } },
  // And through one part with the drums in, a river runs beside the line under a bridge every two bars.
  river: {
    trackside: { models: ['river-lamp'], depth: 7.6 },
    near: { models: ['channel-buoy', 'swans', 'mooring-dolphin', 'workboat'], depth: 19, jitter: 2, scale: 0.8 },
    mid: { models: ['barge', 'barge-blue', 'barge-boxes', 'barge-green'], depth: 38, jitter: 6, length: 32 },
  },
  // Two bars before a big moment the line goes into a hill, and out into the light on it.
  tunnel: {
    trackside: { models: ['tunnel-lamp'], depth: 5.95, y: 3.1 },
    near: { models: ['tunnel-tube'], depth: 6.05, y: 2.75 },
    fence: { models: ['tunnel-tag'], depth: 6.1, y: 1.2 },
    row: { models: ['tunnel-signal'], depth: 6.05, y: 2.3, pitchY: 0.09, tints: ['#ffb040', '#3a9cff', '#ff4a30', '#48e078'] },
  },
  window: { width: 2.1, height: 1.1, bottom: -0.47, pillar: 0.26, distance: 1.0, frame: '#7d8483', wall: '#c4bdac' },
};
