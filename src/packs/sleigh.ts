import type { Pack } from './types';

// The Sleigh: Christmas Eve, at the reins, down a snowy valley at dusk. The village is dark ahead and lit behind:
// every note of the tune puts the lights on in a cottage. Over the clouds in the breakdown, where the tune draws
// a constellation, and down again to the great tree on the drop. It all lives in render/sleigh.ts.
export const SLEIGH: Pack = {
  id: 'sleigh',
  name: 'The Sleigh (Christmas)',
  credits: 'A ride over a snowy village on Christmas Eve. Your song puts the lights on.',
  viewpoint: 'wraparound',
  vehicle: 'void',
  rig: { type: 'static', speed: 0, eyeHeight: 0, maxYaw: 180, maxPitch: 80, startPitch: -4, fov: 62 },
  spawnMode: 'sleigh',
  layers: [],
  mapping: [],
  ambient: [],
  themes: [{ name: 'void', ground: { base: '#000000', stripes: ['#000000'] } }],
  themeCycle: ['void'],
  light: [{ at: 0, sky: '#000000', horizon: '#000000', sun: '#ffffff', sunIntensity: 0, sunElevation: 10, fog: 0 }],
  title: { template: 'station-board' },
  fx: { cycle: ['clean'] },
  window: { width: 0, height: 0, bottom: 0, pillar: 0, distance: 1, frame: '#000000', wall: '#000000' },
};
