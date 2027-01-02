// How intense each thing is, so that it comes when the song is: flowers and fireflies when it is quiet, lasers and
// fireworks when it is not. One list for all of it: the show's elements (ELEMENTS in src/render/visualiser.ts, by name,
// flat or solid), and the guests (solos.ts). (Places, far backdrops and colour washes carry one number of the same kind, `wild`.)
//
// Each has the lowest and the highest level it suits, on shape.ts's scale: 0 nearly nothing, 0.3 a verse, 0.6 the busy
// middle of a song, 0.85 and over the finale. Anything new should come with its two numbers. Without them it suits all.
export const GRADES: Record<string, readonly [number, number]> = {
  // Quiet: slow, soft, a few things at a time.
  flowers: [0, 0.5], fireflies: [0, 0.4], aurora: [0, 0.45], nebula: [0, 0.5], galaxy: [0, 0.6], caustics: [0, 0.4], snowflakes: [0, 0.4], 'petal rain': [0, 0.45],
  'melody wave': [0, 0.6], 'stars and frost': [0.05, 0.55], 'dot sphere': [0.05, 0.7], 'note circle': [0.1, 0.6], bubbles: [0.05, 0.6],
  // The middle: it has a beat, and keeps to it.
  ribbons: [0.2, 0.8], lissajous: [0.15, 0.7], 'unlimited bobs': [0.2, 0.75], atom: [0.25, 0.85], metaballs: [0.2, 0.7], 'oil wheel': [0.15, 0.65], plasma: [0.25, 0.8], 'synthwave sun': [0.25, 0.85],
  'bass mountains': [0, 1], comets: [0.25, 0.85], camels: [0.3, 0.8], 'sine scroller': [0.3, 0.8], twister: [0.35, 0.9], 'stained glass': [0.2, 0.75], shapes: [0.45, 1],
  // Full: hard edges, flashes, numbers.
  spectrum: [0.35, 1], sparks: [0.35, 1], confetti: [0.45, 1], 'confetti rings': [0.45, 1], starbursts: [0.45, 1], lightning: [0.45, 1], truchet: [0.4, 0.9], 'fractal kaleidoscope': [0.4, 1], 'kefrens bars': [0.45, 0.95],
  'hex pulse': [0.5, 1], 'LED wall': [0.5, 1], fire: [0.55, 1], lasers: [0.6, 1], fireworks: [0.7, 1],
  // The guests.
  'the jelly': [0, 0.5], 'the clock': [0, 0.65], veils: [0, 0.4], 'the jar': [0.1, 0.5], 'the windows': [0.05, 0.5], 'the lantern': [0.05, 0.65], flame: [0.15, 0.7], 'the hand': [0.3, 0.8], 'the ball': [0.35, 0.9], 'the puzzle': [0.35, 0.8], 'the appointment': [0.1, 0.9],
};

/** How well something suits this level: 1 inside its two numbers, and down to nothing a third of the way past them. */
export const suits = (name: string, level: number) => { const g = GRADES[name]; if (!g) return 1; const off = Math.max(0, g[0] - level, level - g[1]); return Math.max(0, 1 - off * 3.2); };
