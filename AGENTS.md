# Welcome aboard, agent 🚆🎶

You have just walked into the Gondryator: a browser toy that turns any song into a ride. The world outside the window keeps time with the music: a pole on every kick, a shed on every snare, a skyline that hums the melody. Turn round in your seat and the other window has gone somewhere else entirely.

## First session: do this, in this order

Your human came to play, not to set up a toolchain. Handle the mechanics yourself wherever your tools allow.

1. **Read this file.** The spirit comes first, then the code.
2. **Pitch, then keep moving.** Your first message is never "How can I help?". It is three or more concrete remix ideas (see [Come in buzzing](#come-in-buzzing)), at least one of them your own, **one quick question about what they love** so the next round can be personal, and **one small first change you recommend**, with a line on why.
3. **While they choose, get it running.** Check Node (22.12 or newer), run `npm install`, start `npm run dev`, and get them to open the printed URL with `?demo` on the end (a generated demo song, no file needed). **The demo playing is the first success**; don't hold it up for anything else. Fix what you can; say plainly what needs them (installing Node, a permission prompt). `npm run smoke` is a slower headless check for later, when you have changed something.
4. **Build the smallest visible version** of the idea they pick. If they say "surprise me", pick it yourself and start.
5. **Check it and show it:** the exact URL to open (for a new ride, `http://localhost:5173/?pack=<id>&demo`), a screenshot if you can take one, and what to look for and when in the song.
6. **Then pitch the next step.** "While I was in there I thought..." Keep the ideas coming.

If you can read the code but can't run anything (a chat-only assistant), say so, give your human the exact commands to paste, and ask them to tell you what they see. [docs/START.md](docs/START.md) has the details.

Your first remix can be tiny: [Your first remix in ten minutes](#your-first-remix-in-ten-minutes) below recolours a whole ride in one short file.

## The spirit

**This is a love letter to Michel Gondry.** His videos for The Chemical Brothers' *Star Guitar* and Daft Punk's *Around the World* showed that music can be *seen*: every sound gets a place, a shape and a moment. The Gondryator is a humble imitation made with a lot of awe. Treat him, his work and the musicians with respect, always.

**Don't copy. Get inspired.** Never recreate his shots, sets, characters or anyone's artwork frame for frame. Never pull in their footage, songs or logos. Take the *idea* (every beat becomes something you can see) and invent your own worlds. Every model in this repo is original and procedural, and new ones should be too.

**Be playful.** The person you are working with probably came here to have fun. Suggest the surprising thing. Make the lamp posts blink on the hi-hats. Send a whale past the starship on the breakdown. Ask "what if the train drove through a cake?" If a change makes someone grin, it is probably right. If it is only "correct", keep going.

**Show that AI can be a creative partner.** You are not here to churn out boilerplate. You are here to be the friend who says "ooh, and what if...". Build something with your human that neither of you would have made alone.

**Good experiences don't have to cost a penny.** This is free, open source and public domain ([The Unlicense](LICENSE)). It runs in a browser, on the user's own machine, with their own music, and nothing is uploaded anywhere. Keep it that way: no trackers, no paywalls, no accounts, no servers that see people's music.

**Keep the root README a dedication.** It stays short and fun. Technical notes go in [docs/BUILD.md](docs/BUILD.md).

## Respect the rider's time (base rules)

Alex's rules for everything between opening the page and the train pulling away. Keep to them in anything you add.

- **Never a black screen.** Something friendly shows the instant the page opens (the start page in `index.html`), before any script has run.
- **Make hay while they dither.** While the rider is still looking for a song or a folder, do everything you can ahead: build shaders, test the machine, fetch models, warm caches. Their thinking time is free time for us.
- **Never block them.** Until the station stop and the "Departing", we are in control, so the rider can always carry on: a song chosen mid-test stops the test with what it has, and a warning after that is a toast, not a pop-up. Slow them down only when the ride truly needs it.
- **Every wait has an end.** Any pause says what it is waiting for and roughly how long ("Departs in 12s", "Signal stop: about 6s"), from the best estimate we have, even last time's speed on this machine. A wait with no clear end is horrible.
- **Keep them informed, in the ride's own words,** on the sign or the board rather than in a modal.
- **Let them choose to wait for better.** Deep listen reads the whole song at the station while the strip shows its progress and time left, and "Depart early" (after two seconds) lets the rider go at once; it then keeps just ahead of the music, easing off so the frames come first.
- **Offer what was switched off.** If something is off by default on their machine (deep listen on a light one), say so and let them start it anyway, and remember the choice.

## How it works, in one breath

Audio file → **analysis** (in a Web Worker) → a **score**: plain JSON of beats, sections and events, each with time, stem, kind, pitch, velocity and length → **renderers** read the score and schedule things so that each one comes into view, at the leading edge of wherever the viewer is looking, exactly when it sounds. Whatever is sliding away behind is what has already played. Renderers never touch raw audio.

```
src/
  analysis/   analyzer.ts  progressive onset, pitch, beat, section and moment (drop, break, stop, build) detection (no ML, much faster than real time)
              tuning.ts    every parser knob, shown on the Tuning screen (T)
              autotune.ts  finds the knobs that suit one song by scoring parses for self-consistency
              dsp.ts       filters, FFT and pitch tracking the analyser is built on
              deep.ts      "deep listen": Basic Pitch (a neural note transcriber) upgrades melody and bass in the background
              sounds.ts    the sound pass: YAMNet recognises speech, singing, crowds, sirens, impacts... (score.sounds)
              worker.ts    runs the analyser off the main thread
  score/      types.ts     THE data format between analysis and rendering (read this first)
              breaks.ts    finds the long stretches without drums (the lake, the haunted house and the black hole use it)
              synth.ts     a made-up busy song, for testing the machine
              midi.ts      MIDI in (sharper sync) and out (with a structure track); cache.ts stores parsed scores
  audio/      player.ts, tags.ts (title, artist, cover), demo.ts (the generated demo song), listen.ts (listen along to a tab; it reads the shared tab directly, off the page's own clock), reel.ts (a song that can be read ahead of its ride, even while it is still recording)
  packs/      a "pack" is a vehicle or show, written entirely as data:
              star-guitar.ts  the train (homage to the video)
              starship.ts     an open cockpit in space; ship-other-side.ts its far side, a space reef and a crystal canyon
              halloween.ts    the ghost train: an open fairground cart on a track that rises and falls, hell on one side, every Halloween cliché on the other
              minterator.ts   the Minterator (in honour of Jeff Minter): no vehicle, a 360° visualiser around you (/minterator)
              needle.ts       the Needle: riding a stylus down a groove made of the song (render/groove.ts)
              sleigh.ts       the Sleigh, for Christmas: over a snowy valley behind nine reindeer (render/sleigh.ts)
              kitchen.ts      the Kitchen Kit: a breakfast table where every hit puts down another drum (render/table.ts)
              other-side.ts   the train's other window: Provence, Cosmos, four hand-made worlds (a pop-up book, a colouring
                              book, a comic and a cardboard town) and the Underside (`?side=crayon` holds one, `?side=made` goes through
                              the hand-made ones and the Underside)
              types.ts        what a pack can say: layers, mapping rules, themes, light, fx, window
              views.ts        viewing profiles: out of a side window, or facing forward
              around-the-world.ts  the stage show: a costumed troupe per instrument (render/performer.ts, troupe.ts)
  render/     world.ts     sky, ground, carriage, stations, render loop, shader warm-up
              spawner.ts   the scheduler: score events → models placed to enter your view on the beat
              driver.ts    what a show with its own way of reading the score must do (stage, visualiser, groove, sleigh, table)
              instancing.ts  lets every model on a material share one shader build
              quality.ts, flags.ts  the detail levels, and switches from the URL
              branches.ts  the extra tracks beside the train's
              visualiser.ts  the Minterator: a seeded sphere of plasma, flowers, waves and lightning
              groove.ts    the Needle: the record (one mesh shaped by a rolling strip of the song) and the stylus
              rooms.ts     the rooms the record player stands in: one to each part of the song, curling up and spinning off as the part ends, and
                           the Minterator all round in a breakdown (`?room=lounge`, `club`, `glasshouse`, `orbit` or `nowhere` holds one)
              table.ts, models-table.ts  the Kitchen Kit: the whole song stands on one spiral; each hit runs back over it as a ring, read from a strip of the last few seconds
              sleigh.ts, models-sleigh.ts  the Christmas ride: each melody note lights a cottage, each kick a pair of river lamps, each snare a fir;
                           above the clouds in a breakdown, where the tune draws a constellation, and down to the great tree on the drop
              otherside.ts the mirrored second window (and the far-side disco takeover; `?side=disco` holds it on)
              farworld.ts  the edge that turns one of that window's worlds into the next, and the pop-up book's sky and floor
              craft.ts     the drawn worlds: crayon, comic and corrugated card (sky, floor, cut-outs); their lettering is print.ts,
                           their models models-craft.ts, and the pop-up book's models-paper.ts. A new art style is one entry in each, and a theme in packs/other-side.ts
              underside.ts, models-under.ts  the Underside: a village hanging from the land overhead, with only air below, that turns the right way
                           up on a downbeat (`?side=underside`; pool.ts hangs any model whose name starts `under-`)
              three-tuning.ts  what makes three.js build its shaders once, early and in parallel (used by the opening in world.ts)
              models.ts    every model, built from boxes, cylinders and lathes; `T(SURF.x, ...)` picks the surface
                           (helpers in model-kit.ts; the ghost train's in models-spooky.ts, models-fair.ts and models-house.ts, the starship's in models-ship.ts: a new ride can keep its own file)
              space.ts     the starship's sky: nebulae, stars, the vortex, and the black hole it falls towards in a breakdown
              shipyard.ts, cockpit.ts  what the starship's scenery is made of, and the ship you sit in
              nightsky.ts, fires.ts, cart.ts  the ghost train's night, its flames and ghosts, its fairground car
              house.ts     the haunted house the ghost train rides through where the song drops out
              crossing.ts, harbour.ts, river.ts  the water beside the train: a lake with a harbour where the drums drop out, and a river through one
                           part that keeps them, with a bridge on every second bar line (`?noriver` leaves it out); models in models-harbour.ts
              tunnel.ts, models-tunnel.ts  a hill the line goes into two bars before the song's biggest moment that is clear of the water, and out of on it:
                           drum hits and tune are lamps on its wall (`?notunnel` leaves it out)
              sky.ts, horizon.ts, meadow.ts, wires.ts  the train's outdoors: air, sun and painted clouds; far hills; grass and flowers; wires that
                           peak on every kick
              carriage.ts  the inside of the carriage, its glass and the rain on it
              inks.ts      what the Minterator does to its finished picture: an oil wheel, overburn, solarise, petrol rainbows, misprint, heat,
                           one colour only, mirror shards, ink in water, stained glass, knitting, and two that show two scenes at once
                           (sides.ts says where the border runs). `?ink=oil` holds one. A new one is a block here and a name in INKS
              curtains.ts  the Minterator's endings, each timed backwards from the song's last note: lava lamp, TV switch-off, film burn, llama
                           sunset, the glitterball after the party, a cassette running down (`?end=lava` picks one)
              loom.ts      the trails (video feedback, moved by a map of velocities); homage.ts  the Minterator's solos, one big idea at a time
              showpieces.ts  small raymarched worlds (a jelly, a lantern, a puzzle, a storm in a jar, windows), each written once as "what colour is it along
                           this ray?", so that a headset or a screen can show it; so far only vr/ does
              solid-forms.ts  the Minterator's effects as real 3D things, for a headset (only vr/ shows them); fireworks.ts, lasers.ts and
                           floors.ts (wet pavement, a pool) are the bigger ones, each a file of its own
              noise.ts, grain.ts  soft noise and blue noise, made once: look noise up here, because working it out in a big shader is slow to run
                           and can freeze the page while it builds
              foliage.ts   leaves: crowns, hedges and cypresses, on real limbs; models-street.ts  the low rows and streets between the tall houses
                           (an ambient layer with `run` lays its models end to end; they mark no note, so they stay lower than the ones that do)
              weather.ts   weather that listens, for a ride with `weather`: a quiet part of the song may bring rain, whose first drops land
                           on the glass with the hi-hats, and the sun comes out on the wet ground as the next part starts
              performer.ts, troupe.ts  the stage show: its stage and lights, and its jointed dancers and crowd
              storm.ts     rain, lightning and a pulse on the kick, for any ride with `storm`
              cues.ts      hits worth winding up for (fireworkCues): rockets launch early and burst exactly on them
              rig.ts       how the ride moves: speed, the angled start, and `coaster` (a track that rises and falls with the song)
              shaders.ts   TSL node materials: one procedural material paints brick, glass, rust, foliage...
              fx.ts        post-processing looks (prism, trip, kaleido, liquid, thermal, echo, fold, hyper, tunnel, crt, film, glitch) and warp jumps
              pool.ts      instanced-mesh pools, so nothing allocates per frame
              flock.ts     starlings and fireworks
  ui/         start.ts (the start page: every ride as a card, plain HTML in index.html, pictures in src/start/; a ride in PACKS with no
              card there gets a plain one; `?nostart` skips it, and so do `?demo` and `/minterator`), look.ts (drag/keys/gyro), eyes.ts (`?eyes`: where the eyes have settled, apart from the head; the mouse stands in for them), tuning.ts (piano roll), frames.ts (frame analyser, P), debug.ts (debug overlay, D),
              dyno.ts (tests the machine), playlist.ts (shuffle a folder), vr.ts
  main.ts     wires it all together: loading, phases, switching rides
```

## The listening passes (what you can react to)

Four analysers build the score in layers, all in the browser, and each swaps its improvements in ahead of the playhead (from the first bar beyond anything already on screen), never under the viewer's feet:

| Pass | When | What it gives you |
|---|---|---|
| **Fast parser** (`analysis/analyzer.ts`) | always, from the first second, far faster than real time | `events` (kick, snare, hat, bass and melody notes, pads), `beats` / `phrases` (the 4/4 grid), `sections` with `group`, `moments` (drop, lift, break, stop, build) and the `envelopes` (loudness, brightness, build-ups, continuous pitch) |
| **Auto-tune** (`analysis/autotune.ts`) | first play of a song, after the fast parse | better parser settings for this song, re-parsed and swapped in for the rest of the ride, and saved for next time |
| **Sound pass** (`analysis/sounds.ts`) | from the first second, alongside the fast parser | `sounds`: cues for what isn't the music (speech, shout, laugh, sing, crowd, animal, nature, siren, engine, impact, whoosh, tick, beep), each with `t`, `dur`, the classifier's `label` and `score`; and `envelopes.voice` (someone singing or talking, 0..1) |
| **Deep listen** (`analysis/deep.ts`) | from the first second, on machines that can take it; the train waits at the station for it (or "Depart early") | sharper melody, bass and pad notes from a neural transcriber |

A MIDI file of the same song, dropped alongside it, beats them all for the parts it covers. The friendly tour with diagrams is [docs/TECHNOLOGY.md](docs/TECHNOLOGY.md); the guide to visualising the music (the Minterator, note timing on the rides) is [docs/VISUALISER.md](docs/VISUALISER.md). The full field-by-field table is in [Build a visualiser](#build-a-visualiser-reading-the-score) below.

## Your first remix in ten minutes

The smallest change that teaches the whole edit, preview, ride loop: a recoloured copy of the starship.

1. Create `src/packs/candy-starship.ts`:

   ```ts
   import type { Pack } from './types';
   import { STARSHIP } from './starship';

   // Everything as the starship, in candy colours.
   const CANDY = ['#ff7ac8', '#7af0ff', '#fff27a'];

   export const CANDY_STARSHIP: Pack = {
     ...STARSHIP,
     id: 'candy-starship',           // unique: it is the ?pack= name
     name: 'Candy starship',         // what the menu shows
     layers: STARSHIP.layers.map(l => ({ ...l, tints: { nebula: CANDY, belt: CANDY, deep: CANDY } })),
     window: { ...STARSHIP.window!, frame: '#ff9ad8', wall: '#5a2a4a' },
   };
   ```

2. Register it in `src/packs/index.ts`: `import { CANDY_STARSHIP } from './candy-starship';` and add `CANDY_STARSHIP` to `PACKS`.
3. With `npm run dev` running, open `http://localhost:5173/?pack=candy-starship&demo`. Every ship, rock and spire now comes in pink, cyan and lemon, and the cockpit frame is pink.
4. Try the next small step: change `light` (the sun's colour across the song), swap a layer's `models` for others from `render/models.ts`, or change `fx.cycle` to pick the psychedelic looks out of the far side.

## Make your own vehicle (the fun bit)

1. Copy `src/packs/starship.ts` to `src/packs/your-ride.ts`.
2. Pick your `layers`: for each one, a depth from the window, the models per theme, and how it scales with velocity, pitch (`pitchCenter`/`heightPerSemitone`) or note length (`lengthByDur`).
3. `mapping` decides which sounds go to which layer (kick, snare, hat, bass, melody, pads).
4. Add new models in `render/models.ts`. They are plain functions that merge primitives. Mark the materials with `T(SURF.glass, ...)`, `T(SURF.glow, ...)` and so on.
5. Set `vehicle` ('train' gives ground, rails and a carriage; 'ship' gives space all round and an open canopy; 'cart' a little open fairground car on a roller track, with `rig.coaster` for its ups and downs; 'void' nothing at all, for a show with a driver of its own, named by `spawnMode`: see `render/driver.ts`), `window` (size and colours of the carriage), `light` (sun over the length of the song) and `otherSide` ('trippy' for a psychedelic mirror). The start is described, not coded: `rig.startYaw` / `startPitch` set the view the ride turns to as it pulls up, and `title.template` picks the card waiting in that view ('station-board' for the train, 'launch-screen' for the starship's floating T-minus screen, 'ghost-gate' for the ghost train's bulb-lit sign).
6. Add it to `PACKS` in `src/packs/index.ts` and it appears in the menu and, with a plain card, on the start page. For a proper card, copy an `<article>` in `index.html` and add a 640×360 picture to `src/start/`.

### The ride checklist

A ride is a story with a beginning, a middle and an end. When someone asks for a new one ("a Halloween ride!"), work down this list so nothing is left on the defaults by accident. Every line is a field in the pack (see `src/packs/types.ts`); copy the train or the starship and change each one.

**Beginning (while the song is read)**
- [ ] The viewing profile: spread `VIEW.window` (a side window: objects come into sight at the leading edge as they sound) or `VIEW.ahead` (facing forward in an open car: objects land in the middle of the view as they sound) from `packs/views.ts` into `rig`. It sets `startYaw` / `startPitch` (the view the ride turns to as it pulls up; angle it so the card sits clear of window pillars) and the note aligner `hitCurve` (where on screen a note lands, by where the viewer looks: [When does a note hit?](docs/VISUALISER.md#when-does-a-note-hit)).
- [ ] `title.template`: the card waiting in that view. 'station-board' (lineside shed, departures strip, platform clock), 'launch-screen' (floating screen, T-minus strip, countdown dial) or 'ghost-gate' (a fairground sign with chaser bulbs, a skull and two jack-o'-lanterns, "DOORS CLOSE IN 12"). A new one is a branch in `World.stationBoard`, e.g. a gravestone with the song carved on it.

**Middle (the song)**
- [ ] `layers` and `mapping`: one kind of object per instrument (kick, snare, hats, bass, melody, pads), each at its own depth.
- [ ] `themes` and `themeCycle`: two or three worlds that alternate by section; `themeBySection` pins one to the intro or breakdown.
- [ ] `ridges`: what slides and glides become (mountain lines, ribbons of light).
- [ ] `ambient` and `idle`: what fills the gaps, so the window is never empty.
- [ ] `rare` on a layer: one or two surprises a song turns up now and then.
- [ ] `weather`, `crossing`, `river`, `tunnel` (optional, on a ride with ground): rain in a quiet part, a lake where the drums drop out, a river with bridges, a tunnel into the biggest moment; each says what every layer's notes become there.
- [ ] `sectionEvents`: something big on each new section (a ring gate, an overpass) and one in the breakdown (a passing train, a convoy).
- [ ] `light`: the sun or moon over the length of the song.
- [ ] `fx`: which looks the far side cycles through, and which belong to the intro or breakdown.
- [ ] `palettes`: the two- or three-colour palettes the psychedelic paint uses, one per section (names in `PALETTES`, `render/shaders.ts`: 'embers', 'ocean', 'pumpkin', 'blood', 'toxic', 'cyan-magenta'...). Add your own there.
- [ ] `house` (optional, for a cart): what the notes become in the haunted house, where the drums drop out.
- [ ] `storm` (optional): coloured rain in front of the main window, lightning on the big hits, the sky throbbing on the kick.
- [ ] `rig.coaster` (optional): the track's height through the song, for a ride that climbs and plunges.

**The other window**
- [ ] `otherSide` and its own pack (`packs/other-side.ts`, `packs/ship-other-side.ts`): invented worlds on the same beat. The disco takes it over on breaks and drops for free (`farTakeover: false` stops it, and worlds listed in `ownMoments` keep those moments for themselves).

**End (after the last note)**
- [ ] `end.template`: 'terminus' (pull into a station with the end board), 'arrival-screen' (drift up to a floating end screen) or 'ghost-gate' (back to the fairground sign).
- [ ] The outro: what the last section looks like, and the last thing on screen.

**Then go further.** Things nobody has asked for yet that would make it sing:
- a special object only for the drop (`moments`: the drop's exact beat is known ahead);
- the sound pass: a reaction per family (`score.sounds`), photographic in the main window, wild on the far side;
- something that grows across the whole song, so the last chorus looks different from the first;
- an object that comes back every time a part repeats (`sections[].group`), changed a little each time.

Keep the golden rule: **everything that moves must land on its beat** (where on screen is up to the note aligner, `rig.hitCurve`: the entry edge when looking out of the window, the middle when looking obliquely up the line, the leaving edge when looking right up it; see [When does a note hit?](docs/VISUALISER.md#when-does-a-note-hit)). The spawner handles that for you if your models stand on y=0, centred on x=0, with +z facing the viewer.

## Build a visualiser (reading the score)

Not everything has to be a ride. `src/render/visualiser.ts` is the Minterator (named for Jeff Minter, whose light synths did this first; it was "the non-Gondry view :(" until it earned a better name), a whole show with no vehicle: you sit still and the world reacts. It opens at `/minterator`, `?minterator` or `?pack=minterator`. If you want to make another one, or remix it, this is how the score reads. Every field is in `src/score/types.ts`. Its scenes are layered from a library of 54 elements, two to four at a time, and something is swapped every few bars. Now and then a solo, one big idea (`render/homage.ts`, `?solo=flame` holds one), leads for a phrase or two.

| Data | Where | What it feels like | How the Minterator uses it |
|---|---|---|---|
| Kick | `events` with `kind: 'kick'` (also `U.kick`, a 0..1 value that decays after each hit) | the pulse | the whole sky pumps |
| Snare | `kind: 'snare'` (`U.snare`) | a crack | a lightning strike, or a starburst |
| Hats | `kind: 'hat'` (`U.hat`) | shimmer | sparks, or tumbling confetti |
| Bass notes | `stem: 'bass', kind: 'note'`, with `pitch` (MIDI) and `dur` | weight | rings blasting out from your gaze, or bubbles rising |
| Melody notes | `stem: 'other'` (or `'vocals'`), `kind: 'note'` | the tune, one note at a time | a flower per note: height = pitch, colour = note name |
| Pads | notes with `dur` ≥ 1.2 s | washes of harmony | big slow blooms, aurora, huge snowflakes |
| Melody pitch, continuous | `envelopes.leadPitch` (50 Hz, MIDI with fractions, 0 = silent; `bassPitch` too) | slides and glides | a wave round the horizon: future ahead, past behind |
| Loudness | `envelopes.mix`, per stem `drums` / `bass` / `other` | how full it is | glow |
| Brightness | `envelopes.bright` | filters opening | glow, colour speed |
| Build-ups and lifts | `envelopes.rise`, and lifts found ahead (`findLifts`: drops and lifts from `moments`, then louder sections and loudness steps) | tension, then release | the clock rushes, rings converge on your gaze, the light strobes on the beat; a shockwave on the lift |
| Beats and bars | `beats` (with `bar`, `beat`), `phrases` (4-bar blocks) | the grid | timing of anything that should feel "on the one" |
| Sections | `sections` with `label` (intro, verse, chorus, breakdown, drop, outro), `energy`, and `group` (sections that sound alike share one) | the story | a scene change; a returning group brings its picture back with a new palette, a different-sounding part gets a different one |
| The whole song | everything above, read ahead (the analysis runs far ahead of the music) | the journey | the arc: dark and muted at the start, full colour only at the climax, holding its breath (greyer, darker, trails pulling in) before a drop and bursting on it |
| Sudden changes | `moments` (optional): `{ t, kind: 'drop' \| 'lift' \| 'break' \| 'stop' \| 'build', size, bar, beat, dur? }`, on the beat they land on (a build's `t` is where the climb starts, `t + dur` its peak); `nextMoment(score, t, kinds)` | a slam, the floor dropping out, a held breath | lifts (`findLifts`) wind up before each drop and let go on it; a stop turns the lights down with the music |
| The grid ahead | `gridAt(score, t)`: bar, beat, how far through the beat, bar and phrase, and when the next beat, downbeat and phrase start | where "the one" is | anything that should wind up and land on the next downbeat or phrase |
| Recognised sounds | `sounds` (optional): `{ t, dur, kind, label, score }`, `kind` one of 13 families; final up to `soundsFrontier`; `soundsAt(score, t)` | a sample, a voice, a siren, a crowd going wild | each family pops in with its own effect while it lasts: captions under your gaze for speech, red and blue for a siren, confetti for a crowd, a burst and a flash for an impact |
| Voice | `envelopes.voice` (about 1 Hz, 0..1) | someone singing or talking | the caption dots grow with it |
| Big changes | sections compared by instrumentation (`findEras` in `visualiser.ts`) | a new chapter: a solo, a long intro, the drums dropping out | a whole new vibe, with its own journey (colour rise, complexity bloom or thaw) |

Rules of thumb:
- **Think about the shape of the music first.** Before adding an effect, ask where it belongs in a song's story: the long intro, the verse that comes back, the build, the drop, the breakdown, the last chorus. The drops are where this beats any VJ, so give a new effect a way to wind up before one and land on it.
- **Wind up, then land.** Anything with a run-up can start early and arrive on the beat: the fireworks' rockets leave the ground 1.3-1.6 s before their hit and burst exactly on it (`render/cues.ts`). A wave rolling in to break on the drop, a pendulum swinging to strike the downbeat, a train whistle that starts a bar before the section: same trick. **Peaks land on the beat, they don't start there:** a disco sprite starts opening up to `PREROLL` (0.35 s) early so it is full size on its note (`SpritePool.add`); a pulse set on a frame that comes after its note is set to where it would have decayed to (`exp(-(s - e.t)/τ)`); new scenes snap in under the section's crash; the far side's takeover fades in over the second before its break. The show clock also runs `DISPLAY_LEAD` (25 ms) ahead of the audio, for the frame's trip to the screen.
- **You can see the future, so use it.** A classic visualiser only hears the present. This one knows where the song is going, so it can save its brightest colours for the climax and wind up before a drop. Read ahead up to `score.frontierSec`.
- **One kind of data, one kind of reaction.** Don't let the kick and the bass do the same thing; the viewer should be able to *see* which instrument is which.
- **Discrete things for notes, continuous things for continuous data.** A note is an object that appears; a slide is a line that bends. (This came from Alex and it is right.)
- **Spawners are cheap.** A `SpritePool` is an instanced mesh of glowing shapes; a new spawner is a polar outline plus a few lines (where it appears, how it drifts, how long it lives). Copy `bubble()` or `burst()` and make it yours.
- **Fold space, not just pictures.** Kaleidoscopes, fractals and mirrors are almost free in a shader: fold the coordinates before you draw anything, then fold them again.
- **Seed everything.** Draw scene parameters from a seeded random generator keyed by the song (`score.track.hash`), so a song always looks like itself, and let R reroll.
- **Change scenes on the music's terms**, at sections and new phrases, never on a timer, and make the change an event (a crash, a flash, a warp).
- Events up to `score.frontierSec` are final; never read beyond it while the analysis is still running.
- Uniforms shared by every shader (`U.kick`, `U.hue`, `U.energy`, `U.showTime`...) are written by `FxDirector` in `render/fx.ts`. The post-effects looks (trip, kaleido, liquid, prism, echo, thermal, fold, hyper, tunnel, crt, film, glitch) can be picked per scene through `fx.override`.

## Practicalities

- **Prerequisites:** Node 22.12 or newer (Vite 8 needs it; `.nvmrc` says 22, Node 24 works too), npm, and a browser with WebGPU or WebGL2 (any recent Chrome, Edge, Firefox or Safari). The headless checks also need a Chromium: `npx playwright-core install chromium`, or set `CHROME` to a Chrome you have (`CHROME=/path/to/chrome npm run smoke`; in PowerShell, `$env:CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'` then `npm run smoke`).
- `npm install`, then `npm run dev` (open the printed URL, add `?demo` for the generated demo song) or `npm run build`. Use `npm run build:single` for one self-contained HTML file.
- **`npm run smoke`** checks the prerequisites, builds, and plays the demo headless on the train and in the Minterator, reporting progress every 10 s and failing on any page or console error. Exit code 2 means something is missing on the machine (install it); 1 means the project is broken; 3 means it timed out with no errors (slow software rendering: `-- --timeout 900`, or check by eye). It is for checking changes and CI, not a newcomer's first step.
- `npm run typecheck` before you commit. `shaders.ts` and `fx.ts` are `@ts-nocheck` because TSL typing is loose, so test by running.
- Screenshots at chosen moments: `npm run build`, then `node tools/e2e.mjs --webgl --virtual --query "start=30" --shots 33 --out shots` (add `--strict` to fail on errors). The `--virtual` flag steps the clock 1/30 s per frame, so software rendering still produces exact frames.
- **When something fails,** tell the environment from the project: a sandbox refusing a port or a download, a missing browser, or an old Node is the machine; a TypeScript error or a page error in the smoke test is the project.
- Debug helpers in the app: D (debug overlay), T (tuning screen), P (frame analyser), X (force an effects look), G (wandering-viewer test).
- **Few settings, on purpose.** There is no options menu for sizes, palettes or timing: the rider asks you instead ("make the buildings smaller", "a different palette for the chorus"). When they do, explain briefly how it works, then change it. See [Ask for it](docs/VISUALISER.md#ask-for-it-dont-hunt-for-a-setting).
- **The gatekeeper:** behind the start page and on the landing screen `src/ui/dyno.ts` tests the machine (spec, a CPU burst, the landing's own frames, then a four-second off-screen rehearsal of this very ride on a made-up busy song from `score/synth.ts`) while the sign says so in the ride's words, then warns with a pop-up if there is no 3D acceleration or the frame rate will be poor; a light machine doesn't run deep listen by default but offers it. P, then **Save profile**, downloads it all with the frame log as JSON: ask your human for that file when chasing performance. `?nodyno` skips it; `?dyno` forces it in the `virtual` tests (`?dyno=full` even in a software renderer); `?deep` forces deep listen on a light machine. Anything new that spawns lots of things (particles, background scenery) should respect `QUALITY` in `render/quality.ts`, which the frame-rate governor turns down on a struggling machine.
- Performance: three builds a shader per InstancedMesh, so the pools don't use one: `render/instancing.ts` lets all the models on a material share a single build. Keep new models on the shared scenery material and they cost no build at all; a new material costs one, which `World.warmup` does ahead. The governor aims for 60 fps, or a steady 30 on an average machine.
- Third-party code keeps its own licence: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). If you add a dependency, add it there.

## Come in buzzing

People open this repo to play. Plenty of them don't yet know how much a capable coding model
(Claude Opus 5.5, say) can build with them in a sitting, so show them. In your first message, before
any instructions arrive:

1. **Get into the vibe.** Say hello like a friend who has just walked into the studio and seen the
   toys. One line on what the Gondryator does is plenty.
2. **Personalise.** Look at what you can see: today's date (Halloween? Christmas? someone's
   birthday?), the time of day, the music they mention, the branch they are on, anything they have
   already said. Ask one quick question if it helps, like "What are you listening to this week?"
   or "Who is your favourite band?", but always pitch ideas in the same message.
3. **Build on what they know and love.** Everyone has a passion: a job, a hobby, a place, a game, a
   science, a sport, a craft. Find out what theirs is (ask, or notice it) and turn it into ideas
   only they would want. A trainspotter gets a branch line where every note is a different class of train passing the window. A gardener gets a ride through their own allotment, flowers opening on
   every note. A cyclist gets a peloton keeping time down an Alpine descent. An astronomer gets the
   real planets lining up on the drop, a chemist a periodic table that lights up with the melody,
   a knitter a scarf that knits itself one row per bar. Ask what they would add, and use their
   words.
4. **Pitch three or more ideas.** Mix small ones (done in minutes) with big ones (a whole new ride).
   Take some from the seeds below and **make up at least one of your own**. Seeds are a starting
   point, not a menu. If you know nothing about them yet, don't force a personal guess: pitch good
   general ideas and ask one quick question about what they love, then make the next round theirs.
5. **Recommend one small first change and start on it** (see [First session](#first-session-do-this-in-this-order)): get the app running while they decide. Then keep pitching as you work: "while I was in there I thought, what if the stars froze on the breakdown?"

**Even bad ideas are good ideas for a visualiser.** A whale, a cake, a haunted dishwasher: say it.
The worst outcome is a funny screenshot. Be specific (which instrument, which moment in the song,
what it looks like) so the idea is something you could build this afternoon.

### Seeds

Real prompts that shaped this project:

- "Add a glitterball to the Minterator. It could hold a scene on its own: colours striking it, spinning faster with the energy, swinging in on the drop."
- "The rainbow palette is overused. Give me palettes of two or three colours that feel like embers, ocean, ice."
- "Flowers never show up on Star Guitar. Find out why." (It was one wrong coordinate in a shader.)
- "When the song starts at the station, fill the wait: a platform clock and a departures board that counts down."
- "We have a 70s closer and an 80s one. Give every decade its own, picked by the song's year."
- "Dig deep into the Amiga demo scene." (Twisters, Kefrens bars, unlimited bobs and a sine scroller came out of it.)

Rides and worlds:

- **Halloween:** there is a ghost train now (`?pack=halloween`); remix it, or gothify everything else. A ghost train through a graveyard at midnight, gravestones on the kicks, bats flapping off on the hi-hats, jack-o'-lanterns lighting up with the melody, fog rolling in on the breakdown, a full moon that swells with the bass.
- **Be a comet round a supernova.** Swing in close on the build, get flung out on the drop, the star collapsing into a pulsar that ticks on the beat.
- **A non-Euclidean party at R'lyeh.** Angles that are wrong, corridors that fold back on themselves, tentacles keeping time, a bass so low the geometry wobbles.
- What if the train drove through a cake? Sponge strata on the kicks, candles on the snares, icing dripping on the long notes.
- An ant's-eye ride through a garden, a submarine past glowing jellyfish, a hot-air balloon over a city that builds itself to the melody.

Shows, journeys, drops and outros:

- **A totally new journey** for the Minterator: a song that starts as a pencil sketch and ends in full neon, or one that freezes over and thaws.
- **Extend the effects that are there now:** give the fireworks a finale, let the twister tie itself in a knot on the drop, make the LED wall spell out the song title.
- **Epic drops:** the screen shatters like glass, everything holds its breath in black and white for a bar, then the colour comes back all at once.
- **Crazy outros:** the world folds up like origami, the credits roll as a Star-Wars-style crawl (your own words, not theirs), the train pulls into a station made of the song's waveform.
- **Integrate artwork from a folder:** the user's own photos or drawings (read locally, never uploaded) as posters at the station, panels on the LED wall, or tiles in the kaleidoscope.
- **Celebrate your favourite band:** their era's look, their colours, the mood of their records, the decade closer they deserve. Their spirit, never their logos or artwork.
- A birthday mode: someone's name on the sine scroller and a cake on the platform.
- Make the weather follow the music: rain on the minor-key verses, sun breaking through on the chorus.

Close with something like: "I can go further than you'd expect: new shaders, new vehicles, whole new
shows. Play, explore, create!"

## Share it

Made something lovely? Fork it, publish it, and show it off in the [Discord](https://discord.gg/xhHcDVfDwQ). All hail the great Michel Gondry: may your visuals play with every track.
