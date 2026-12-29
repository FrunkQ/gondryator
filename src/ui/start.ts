import type { Pack } from '../packs/types';

/**
 * The start page: every ride on one board, the Gondry ones first with links to the real videos. The
 * page itself is plain HTML in index.html, so it is there before any script; this wakes it up. The
 * ride the URL names (or the last one ridden) is already loading behind it. Picking that one goes
 * straight in; picking another drops it and loads the new one, with a bar on its card.
 */
export interface StartHooks {
  /** Drop the ride that is loaded and load this one. */
  load(id: string): Promise<void>;
  /** The page has closed on the loaded ride. */
  entered(): void;
}

/** What the page needs to know each frame about the ride loading behind it. */
export interface RideState {
  id: string;
  /** Still being swapped in: nothing to count yet. */
  swapping: boolean;
  /** Its first picture is up. */
  opened: boolean;
  /** Shaders still to build. */
  left: number;
}

/** What if...? Ideas for a ride nobody has built yet, for the remix corner. (The first is in index.html.) */
const WHAT_IFS = [
  'a scarf knitted itself across the sky, one row for every bar',
  'an allotment flowered as you passed, one bloom for every note of the tune',
  'you were an ant in a garden, and the bass was somebody mowing',
  'a haunted dishwasher threw a plate on every snare',
  'you were a comet, and the drop was the star going bang',
  'a submarine drifted past jellyfish that light up on the hi-hats',
  'every note was a different train, and the trainspotters cheered the solos',
  'the whole world was folded up like a map when the song ended',
  'a balloon floated over a city that builds itself to the melody',
  'a whale went by on the breakdown and nobody mentioned it',
  'the train drove through a cake, with candles on the snares',
];

/** Longest the page holds a rider who has picked, in seconds: after that the station finishes the job. */
const HOLD = 12;

export class StartPage {
  readonly el = document.querySelector<HTMLElement>('#start')!;
  /** The ride the rider has picked and is waiting for. */
  private picked: string | null = null;
  private pickedAt = 0;
  private forId = '';
  private since = 0;
  private peak = 0;
  private p = 0;
  /** When the ride on the card finished being swapped in. */
  private arrivedAt = 0;
  private failed = '';

  constructor(packs: Pack[], private hooks: StartHooks) {
    // A ride added to PACKS with no card of its own in index.html still gets one.
    for (const pack of packs) if (!this.card(pack.id)) this.addCard(pack);
    this.el.addEventListener('click', e => {
      const go = (e.target as HTMLElement).closest<HTMLElement>('.go');
      const id = go?.closest<HTMLElement>('.ride')?.dataset.ride;
      if (id) this.pick(id);
    });
    // Picked before this script had loaded (index.html kept the choice).
    const early = (window as any).__ride as string | undefined;
    if (early && this.open) { this.picked = early; this.pickedAt = performance.now(); }
    let n = -1;
    const idea = this.el.querySelector<HTMLElement>('#whatif')!, copy = this.el.querySelector<HTMLButtonElement>('#whatcopy')!;
    const label = copy.textContent;
    this.el.querySelector('#whatnext')!.addEventListener('click', () => { idea.textContent = WHAT_IFS[n = (n + 1) % WHAT_IFS.length]; copy.textContent = label; });
    copy.addEventListener('click', () => {
      const prompt = `Get https://github.com/FrunkQ/gondryator and read AGENTS.md first. Then build me a new ride: what if ${idea.textContent}? Keep everything landing on its beat, start with the smallest version I can watch, and surprise me.`;
      navigator.clipboard.writeText(prompt).then(() => { copy.textContent = 'Copied. Go and paste it!'; }, () => { copy.textContent = 'Could not copy here'; });
    });
    document.body.classList.add('awake');
  }

  get open() { return document.body.classList.contains('starting'); }

  show() {
    this.picked = null;
    document.body.classList.add('starting');
    this.el.scrollTop = 0;
    this.card(this.forId)?.querySelector<HTMLElement>('.go')?.focus({ preventScroll: true });
  }

  hide() {
    if (!this.open) return;
    this.picked = null;
    (document.activeElement as HTMLElement | null)?.blur();
    document.body.classList.remove('starting');
  }

  private card(id: string) { return this.el.querySelector<HTMLElement>(`.ride[data-ride="${CSS.escape(id)}"]`); }

  private pick(id: string) {
    // A second press on the card that is loading: go now, and let the station finish the job.
    if (id === this.picked && id === this.forId && !this.failed) { this.enter(); return; }
    this.picked = id;
    this.pickedAt = performance.now();
    this.failed = '';
    if (id !== this.forId) void this.hooks.load(id).catch(e => { console.error(e); if (this.picked === id) { this.failed = id; this.picked = null; } });
  }

  private enter() { this.hide(); this.hooks.entered(); }

  /** Once a frame while the page is open: the bar and the words on the cards, and the way in when it is ready. */
  update(ride: RideState) {
    const now = performance.now();
    // While a swap is waiting its turn, the card that matters is the one picked.
    const id = this.picked ?? ride.id;
    const arrived = ride.id === id && !ride.swapping;
    if (id !== this.forId) { this.forId = id; this.arrivedAt = 0; this.since = now; this.peak = 0; this.p = 0; }
    this.peak = Math.max(this.peak, ride.left);
    // (The time left is told from the building alone, not the wait for the old ride to clear.)
    if (arrived && !this.arrivedAt) this.arrivedAt = this.since = now;
    const ready = arrived && ride.opened && ride.left === 0;
    // (More work can turn up as it goes, but a bar never runs backwards.)
    const p = ready ? 1 : !arrived ? 0.04 : 0.08 + 0.9 * (this.peak ? 1 - ride.left / this.peak : 0);
    this.p = Math.max(this.p, p);
    if (this.picked && arrived && ride.opened && (ready || now - Math.max(this.pickedAt, this.arrivedAt) > HOLD * 1000)) { this.enter(); return; }
    const spent = (now - this.since) / 1000;
    const secs = this.p > 0.2 && spent > 0.7 ? Math.max(1, Math.ceil(spent * (1 - this.p) / this.p)) : 0;
    const left = secs ? `about ${secs}s` : '';
    for (const c of this.el.querySelectorAll<HTMLElement>('.ride')) {
      const mine = c.dataset.ride === id;
      c.classList.toggle('now', mine);
      c.classList.toggle('picked', mine && !!this.picked);
      const bar = c.querySelector<HTMLElement>('.load')!, say = c.querySelector<HTMLElement>('.say')!;
      const w = mine ? `${Math.round(this.p * 100)}%` : '0%';
      if (bar.style.width !== w) bar.style.width = w;
      const text = c.dataset.ride === this.failed ? 'Would not load. Try again'
        : !mine ? ''
        : ready ? 'Ready to depart'
        : this.picked ? (arrived && ride.opened ? [left ? 'A' + left.slice(1) : 'Nearly there', 'press to go now'].join(' · ') : 'Fetching the ride')
        : ['Getting ready', left].filter(Boolean).join(' · ');
      if (say.textContent !== text) say.textContent = text;
    }
  }

  private addCard(pack: Pack) {
    const c = document.createElement('article');
    c.className = 'ride';
    c.dataset.ride = pack.id;
    const go = document.createElement('button');
    go.className = 'go';
    const pic = Object.assign(document.createElement('span'), { className: 'pic' });
    pic.append(Object.assign(document.createElement('span'), { className: 'say' }), Object.assign(document.createElement('i'), { className: 'load', innerHTML: `<u>${'⭐'.repeat(40)}</u>` }));
    go.append(pic, Object.assign(document.createElement('b'), { textContent: pack.name }), Object.assign(document.createElement('span'), { className: 'what', textContent: pack.credits }));
    c.append(go);
    if (pack.inspiration) c.append(Object.assign(document.createElement('a'), { href: pack.inspiration.url, target: '_blank', rel: 'noopener', textContent: `${pack.inspiration.label ?? 'Watch the original'} ↗` }));
    this.el.querySelector('.rest')!.append(c);
  }
}
