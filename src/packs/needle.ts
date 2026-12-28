import type { Pack } from './types';

// The Needle: riding the stylus of a record player, down in the groove, and the groove is the song.
// "Now" is where the diamond touches the vinyl, so you see everything coming: every kick is a ridge
// across the line, the tune is engraved on the left wall, and the drop is a valley at the end of the
// canyon. All of it lives in render/groove.ts, and the rooms it plays in, a new one for each part of the
// song, in render/rooms.ts; this pack only sets the view and the credits.
export const NEEDLE: Pack = {
  id: 'needle',
  name: 'The Needle',
  credits: 'A ride down the groove of a record, on the stylus. The groove is your song.',
  viewpoint: 'wraparound',
  vehicle: 'void',
  rig: { type: 'static', speed: 0, eyeHeight: 0, maxYaw: 180, maxPitch: 80, startPitch: -7, fov: 66 },
  spawnMode: 'groove',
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
