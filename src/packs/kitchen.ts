import type { Pack } from './types';

// The Kitchen Kit: a breakfast table on which every hit puts down another drum, and they all stay, in a spiral
// out from the toaster. It all lives in render/table.ts; the models are in render/models-table.ts.
export const KITCHEN: Pack = {
  id: 'kitchen',
  name: 'The Kitchen Kit',
  credits: "Inspired by the idea at the heart of Michel Gondry's video for The White Stripes' The Hardest Button to Button (2003): another drum for every beat. The table, the drums and the toaster are our own.",
  inspiration: { title: 'The White Stripes - The Hardest Button to Button', url: 'https://imvdb.com/video/the-white-stripes/the-hardest-button-to-button' },
  viewpoint: 'wraparound',
  vehicle: 'void',
  rig: { type: 'static', speed: 0, eyeHeight: 0, maxYaw: 180, maxPitch: 80, startPitch: 0, fov: 60 },
  spawnMode: 'table',
  layers: [],
  mapping: [],
  ambient: [],
  themes: [{ name: 'void', ground: { base: '#000000', stripes: ['#000000'] } }],
  themeCycle: ['void'],
  light: [{ at: 0, sky: '#000000', horizon: '#000000', sun: '#ffffff', sunIntensity: 0, sunElevation: 10, fog: 0 }],
  title: { template: 'station-board' },
  fx: { cycle: ['clean'], warp: 0.12 },
  window: { width: 0, height: 0, bottom: 0, pillar: 0, distance: 1, frame: '#000000', wall: '#000000' },
};
