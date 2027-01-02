// The left eye of several stills on one sheet: node sheet.mjs out a b c (names in shots/, without .png)
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
const [out, ...names] = process.argv.slice(2), S = 640, W = Math.min(3, names.length), c = createCanvas(W * S, Math.ceil(names.length / W) * S), g = c.getContext('2d');
for (let i = 0; i < names.length; i++) { const m = await loadImage(`shots/${names[i]}.png`); g.drawImage(m, 0, 0, m.width / 2, m.height, (i % W) * S, Math.floor(i / W) * S, S, S); }
writeFileSync(`shots/${out}.png`, c.toBuffer('image/png'));
