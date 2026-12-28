// Everything that is lettered in the hand-made worlds of the other window (render/craft.ts), drawn once on one
// sheet: the firms whose boxes the cardboard town is made of, the noises a comic makes, and parcel stamps.
// Red is ink, green is the second colour. All of these firms are invented, and none of them is hiring.

import * as THREE from 'three/webgpu';

export const COLS = 4, ROWS = 8;
/** Where each kind starts on the sheet, and how many there are. */
export const PRINT = { firm: [0, 18], word: [18, 10], stamp: [28, 4] } as const;

const FIRMS: [string, string, string][] = [
  ['ACME', 'ROCKET BOOTS', 'one pair · light blue touch paper'],
  ['BODGER & SONS', 'Elastic Bands', 'est. 1887 · returns always welcome'],
  ['GRIMBLETHWAITE', 'SELF-RAISING HATS', 'do not wear in the rain'],
  ['Plinth Bros.', 'TROMBONE OIL', 'slide into something smoother'],
  ['THRUPP & THRUPP', 'Left-handed Teapots', 'by appointment · Tuesdays only'],
  ['NORTH SEA FOG CO.', 'TINNED FOG', 'finest thick cut · open outdoors'],
  ['Wobblestone', 'JELLY MOULDS', 'this side up, eventually'],
  ['GASKETT & DAUGHTERS', 'GIANT MAGNETS', 'keep away from this box'],
  ['Snodgrass', 'SNOOZE ALARMS', 'later · later · later'],
  ['PEABODY', 'POCKET PUDDLES', 'just add water'],
  ['QUIBBLE & INKPEN', 'Invisible Ink', 'if box looks empty it is full'],
  ['THE DROP COMPANY', 'BASS, 1 CWT', 'let go on the beat'],
  ['Mudge & Partner', 'SECOND-HAND ECHOES', 'echoes · echoes · echoes'],
  ['CLATTERBUCK', 'SPARE CYMBALS', 'NOT fragile. listen:'],
  ['Hobday Aeronautical', 'PAPER AEROPLANES', 'some folding required'],
  ['UNDERHILL', 'Portable Tunnels', 'mind your head'],
  ['OTTOLINE FROST', 'LEFTOVER SNOWMEN', 'hats and carrots only'],
  ['FIGGIS & CROW', 'STICKS (ASSORTED)', 'dogs: please queue'],
];
const WORDS = ['BOOM!', 'KRAK!', 'WHUMP!', 'ZING!', 'THWOK!', 'BADOOM!', 'SKRONK!', 'FZZAP!', 'KLANG!', 'WOMP!'];
const STAMPS = ['FRAGILE', 'THIS WAY UP', 'KEEP DRY', 'HANDLE WITH GLEE'];

let sheet: THREE.CanvasTexture | null = null;
export function printSheet(): THREE.CanvasTexture {
  if (sheet) return sheet;
  const W = 512, H = 256, c = document.createElement('canvas');
  c.width = W * COLS; c.height = H * ROWS;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.globalCompositeOperation = 'lighter';
  const RED = '#f00', GREEN = '#0f0', FACES = ['"Arial Black", Impact, sans-serif', 'Georgia, "Times New Roman", serif', 'Rockwell, "Courier New", serif', 'Impact, "Arial Narrow", sans-serif'];
  const fit = (text: string, face: string, size: number, wide: number, style = 'bold') => {
    g.font = `${style} ${size}px ${face}`;
    const w = g.measureText(text).width;
    if (w > wide) g.font = `${style} ${Math.floor(size * wide / w)}px ${face}`;
  };
  const cell = (i: number, draw: () => void) => {
    g.save(); g.translate((i % COLS) * W + W / 2, Math.floor(i / COLS) * H + H / 2);
    g.beginPath(); g.rect(-W / 2, -H / 2, W, H); g.clip(); draw(); g.restore();
  };
  FIRMS.forEach(([who, what, small], i) => cell(PRINT.firm[0] + i, () => {
    const face = FACES[i % 4], band = i % 3 === 0;
    // An old carton: a ruled frame or an oval, the firm over the goods, and a line of small print.
    g.strokeStyle = g.fillStyle = RED;
    g.lineWidth = 7;
    if (i % 3 === 1) { g.beginPath(); g.ellipse(0, 0, 242, 116, 0, 0, 7); g.stroke(); g.lineWidth = 2; g.beginPath(); g.ellipse(0, 0, 230, 105, 0, 0, 7); g.stroke(); }
    else { g.strokeRect(-240, -112, 480, 224); if (i % 3 === 2) { g.lineWidth = 2; g.strokeRect(-229, -101, 458, 202); } }
    fit(who, face, 62, i % 3 === 1 ? 350 : 430); g.fillText(who, 0, -50);
    fit(what, FACES[(i + 1) % 4], 58, i % 3 === 1 ? 400 : 420);
    if (band) { g.fillStyle = GREEN; g.fillRect(-226, -16, 452, 70); g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillText(what, 0, 20); g.globalCompositeOperation = 'lighter'; }
    else { g.fillStyle = GREEN; g.fillText(what, 0, 20); }
    g.fillStyle = RED;
    fit(small, FACES[1], 26, i % 3 === 1 ? 290 : 410, 'italic'); g.fillText(small, 0, 82);
  }));
  WORDS.forEach((w, i) => cell(PRINT.word[0] + i, () => {
    g.rotate(-0.09);
    fit(w, 'Impact, "Arial Black", sans-serif', 190, 400);
    const size = parseFloat(g.font.split(' ')[1]), n = w.length, wide = g.measureText(w).width;
    // Letter by letter, each a little out of line, bigger towards the end.
    let x = -wide / 2;
    [...w].forEach((ch, k) => {
      const cw = g.measureText(ch).width, y = (k % 2 ? 1 : -1) * size * 0.05, a = (k % 2 ? 1 : -1) * 0.07, s = 0.92 + 0.16 * k / n;
      g.save(); g.translate(x + cw / 2, y); g.rotate(a); g.scale(s, s);
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = RED; g.lineWidth = 30; g.strokeText(ch, 5, 6); g.strokeText(ch, 0, 0);
      g.fillStyle = GREEN; g.fillText(ch, 0, 0);
      g.restore(); x += cw;
    });
  }));
  STAMPS.forEach((w, i) => cell(PRINT.stamp[0] + i, () => {
    g.strokeStyle = g.fillStyle = GREEN; g.lineWidth = 9;
    g.strokeRect(-236, -70, 472, 140);
    const up = i === 1;
    fit(w, FACES[3], 110, up ? 330 : 430); g.fillText(w, 0, 6);
    if (up) for (const x of [-203, 203]) { g.beginPath(); g.moveTo(x, -48); g.lineTo(x + 24, -14); g.lineTo(x + 9, -14); g.lineTo(x + 9, 48); g.lineTo(x - 9, 48); g.lineTo(x - 9, -14); g.lineTo(x - 24, -14); g.fill(); }
  }));
  sheet = new THREE.CanvasTexture(c);
  sheet.colorSpace = THREE.NoColorSpace;
  sheet.generateMipmaps = true; sheet.minFilter = THREE.LinearMipmapLinearFilter; sheet.anisotropy = 8;
  return sheet;
}
