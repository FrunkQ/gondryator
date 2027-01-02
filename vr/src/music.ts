// The songs to choose from: a few on this PC, and a varied handful from a music library when its drive is there.
//
// music.json (yours, never in the repository) says which:
//   { "test": "C:\\...\\a song.mp3",                     what the checks play (--test, --shots, --bench)
//     "songs": ["C:\\...\\a song.mp3", ...],             always on the wall, in this order
//     "library": "M:\\Albums",                           a folder of artists, or of letters with artists in them
//     "artists": { "AC/DC": ["Thunderstruck"], ... } }   who to look for there, and which songs for choice
// After those, and without it: whatever is in your Music and Downloads folders, the newest first. Nothing is copied, changed or sent anywhere.
import { existsSync, readFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';

interface Choice { test?: string; songs?: string[]; library?: string; artists?: Record<string, string[]> }
const AUDIO = new Set(['.mp3', '.flac', '.m4a', '.ogg', '.opus']), SMALLEST = 1.5e6; // (smaller is a sound effect)
const plain = (x: string) => x.toLowerCase().normalize('NFD').replace(/^the\s+|,\s*the$/g, '').replace(/[^a-z0-9]/g, '');

export class Music {
  private c: Choice = {};
  constructor(file: URL, private say: (x: string) => void) {
    try { if (existsSync(file)) { this.c = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } } catch (e) { say(`music.json can't be read (${(e as Error).message}): looking in your Music and Downloads folders instead`); }
  }
  /** What the checks play, or undefined for the made-up song. */
  get test() { return this.c.test && existsSync(this.c.test) ? this.c.test : undefined; }

  /** Songs on this PC: yours first, then whatever is in your Music and Downloads folders, the newest first. */
  async near(most: number): Promise<string[]> {
    const mine = (this.c.songs ?? []).filter(f => existsSync(f)), same = new Set(mine.map(f => f.toLowerCase())), found: { f: string; t: number }[] = [];
    for (const d of ['Music', 'Downloads']) for (const f of await songsIn(join(homedir(), d), 3, 400)) if (!same.has(f.toLowerCase())) found.push({ f, t: (await stat(f)).birthtimeMs });
    return [...mine, ...found.sort((a, b) => b.t - a.t).map(x => x.f)].slice(0, most);
  }

  /** Songs from the library, one to an artist, handed over as they are found. A drive that is away is no trouble. */
  async far(most: number, found: (file: string) => void): Promise<void> {
    const { library, artists = {} } = this.c;
    if (!library || most < 1) return;
    let top: string[];
    try { top = await foldersIn(library); } catch { this.say(`${library} is not there just now: only the songs on this PC`); return; }
    let n = 0;
    for (const [artist, titles] of Object.entries(artists)) {
      if (n >= most) return;
      try {
        const want = plain(artist), heads = new Set([want[0], artist[0].toLowerCase(), ...(/^the /i.test(artist) ? ['t'] : [])]);
        const places = [library, ...top.filter(d => d.length < 4 && heads.has(d[0].toLowerCase())).map(d => join(library, d))];
        for (const place of places) {
          const dir = (place === library ? top : await foldersIn(place)).find(d => plain(d) === want);
          if (!dir) continue;
          const all = await songsIn(join(place, dir), 3, 400);
          const song = titles.map(t => all.find(f => plain(f.split(/[\\/]/).pop()!).includes(plain(t)))).find(Boolean) ?? all[0];
          if (song) { found(song); n++; break; }
        }
      } catch { /* one artist missing is no loss */ }
    }
  }
}

const foldersIn = async (d: string) => (await readdir(d, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name);
async function songsIn(dir: string, deep: number, most: number): Promise<string[]> {
  const out: string[] = [];
  let all; try { all = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of all) if (out.length < most && e.isFile() && AUDIO.has(extname(e.name).toLowerCase())) { const f = join(dir, e.name); try { if ((await stat(f)).size > SMALLEST) out.push(f); } catch { /* gone */ } }
  if (deep > 1) for (const e of all) if (out.length < most && e.isDirectory()) out.push(...await songsIn(join(dir, e.name), deep - 1, most - out.length));
  return out;
}
