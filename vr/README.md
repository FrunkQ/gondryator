# The Minterator in a headset

A test app for Windows: the website's own effects, drawn by Node on Dawn (Chrome's WebGPU, without Chrome) and handed to
any OpenXR headset, following your real eyes where the headset shares them. The website doesn't use anything in this folder.

**Just want to try it?** [TRY-IT.md](TRY-IT.md) has the download and every step, eye tracking included. What follows is for
running it from the source.

## Try it

1. Connect the headset to the PC with Steam Link, so that SteamVR is running.
2. For your eyes to steer it: in SteamVR's Steam Link settings, turn on "Share eye tracking data to other apps on this PC"
   Without it the show follows your head.
3. Double-click `Minterator-VR.cmd` and choose a song with your eyes (below), or drop a song on it.
4. Close any menu in the headset. The music waits until the app is in front, and both the sign in the headset and the black
   window say so. No picture at all? The window, and `last-run.log`, say whether the headset is showing the app.

| Do | Controller | Key in the black window |
|---|---|---|
| Next test | Right A (trigger on simple controllers) | N |
| Eyes on or off | Left X | E |
| Turn the show to face you | Right B | F |
| Play even behind a menu | | P |
| How much goes on: the next level of detail | | D |
| Hold one stage: floor, horizon, circuit, sea, city, space, inside, or as the song goes | | G |
| Make it rain now | | R |
| Crack the sky now | | K |
| Gather the fireflies now | | L |
| Choose another song | Left Y (B on Index) | S |
| The Minterator or the train, while you choose a song | | T |
| Leave | | Q |

## Choosing a song with your eyes

Covers hang in front of you, and a small soft spot shows where the app thinks you are looking. Look at a cover for a second
and a circle closes in on it; about a second later it has closed, and the song starts. Look away and it lets go. The covers come
back when the song ends. The show is made ready while you choose, so a song usually starts a second or two after that.

- **Quicker:** any of the four buttons below chooses what you are looking at. So does a slow blink, if SteamVR says when your
  eyes are shut: set Advanced Settings to Show, then under Steam Link turn on "Enable OSC" (SteamVR 2.18.2 or newer, with a
  Steam Frame). The app listens on ports 9000 and 9015 of this PC only; VRChat uses 9000 too, so not both at once.
- **Steady:** an eye tracker trembles, so the app goes by the average of the last fifth of a second, and ignores it while your
  eyes are shut (`src/steady.ts`).
- **How much goes on:** the five blocks under the songs run from calm to everything. Look at one for a second to set it
  there. It is remembered in `detail.json`.
- **Without eye tracking,** turn your head to a cover.
- **If it won't choose,** `last-run.log` says every three seconds where your eyes point and what it thinks you are looking at.
- **Which songs:** `music.json` in this folder, which stays on your PC (`src/music.ts` says what goes in it): some songs of your
  own, and a library to find a varied handful in, one to an artist. A library on a drive that is away is left out until it
  is back. After those come the newest songs in your Music and Downloads folders. `--test` plays its `test` song straight away.

## The train

Look at the train's plate over the songs, or press T, then choose a song. `--train "song.mp3"` goes straight to it.

It is a carriage for one, with a big window on each side and a stool to turn round on. The beats happen in the middle
distance, where your eyes can follow them, and each thing is timed to where your gaze settles (`src/train-gaze.ts`). Close by
there are only spare tracks, low bushes and verge. This ride does travel: the rule below against it is the Minterator's.

- `src/train-pack.ts` has the distances, the speed and the carriage; `src/train-trip.ts` runs a ride, and makes the picture
  smaller or plainer when frames come late.
- `src/train-fast.ts` keeps down what the processor sends to the graphics card, which was what made it slow.
- `node try-train.mjs "song.mp3" --shots 30,60@180 --bench` makes pictures and timings without a headset (60@180 looks out
  of the other window). `bash null.sh "song.mp3"` times the processor's part without using the graphics card.

## The comfort tests

The show comes first, then the comfort tests: **1** bursts everywhere, each with its own centre; **2** the same bursts from
one centre; **3** test 2 with stars fixed to the room behind; and **an eye check** (yellow: where your eyes are now, blue:
where the show thinks they have settled). Give each about a minute and score two things: did I feel I was moving, and do I
feel ill? Take the headset off at the first sign of the second.

`last-run.log` has the frame rate, missed frames and how often your eyes were seen, every ten seconds.

## The rules it keeps

Nothing may look like travel. `src/calm.ts` holds the show to that from outside, leaving `src/render/visualiser.ts` as it
is: no tunnels, starfields, zooms or whole-sky turning; every burst has its own centre and fades in place; before a drop
sparks gather at places all round you and burst there; faint stars stay fixed to the room. Left out for now: inks and
trails.

## How it follows the song

`src/shape.ts` reads the whole song ahead and plans the show like a story: it opens calm, climbs, empties where the song
breaks, winds up before each lift, and is only ever at its fullest in the finale. Each part of the song gets a **stage** (the
disco floor; a horizon, as in the meadow and the desert; the circuit board; under the sea; one of four cities; space, with no floor at all; or something all round you), a **place** on it, and
sometimes a **guest**, one big idea for a quarter of a minute. The longest break is always bare space and galaxies, with
nothing in front. The plan is written to the
log as the song starts, so you can see what comes when.

Parts that sound alike (the score's `group`) share a **theme**: the same place, guest and effects each time they come round, with
another thing behind, one effect more and a step more intensity. A song keeps to three to six places and about nine effects until
its finale, and the next song leans towards others, so there is always something left.

A level from 0 to 1 says how much goes on at each moment. Everything has a grade to go with it (`src/grades.ts`, and `wild` on
places and backdrops): flowers and fireflies when it is quiet, lasers and fireworks when it is full. Give anything new its grade.

After the last note comes an ending (`src/endings.ts`). Every other song is left among the stars. The rest take turns: the
glitterball after the party, a llama at sunset, a television switched off, a film that jams and burns, a cassette that runs down
(those three are `src/machines.ts`). A quiet part in the middle of a song may have one of them too, or a giant lava lamp, and a
mushroom cloud may go up on a big drop (`src/blast.ts`). `END=llama` (`ball`, `lamp`, `set`, `film`, `cassette`, `stars`) holds an
ending, and `STAGE=space` holds a stage. An effect can also be planned to pay off: small versions of it early in the song, and the
big one on a drop or the last note (`families` in `src/shape.ts`).

The disco's ground follows the song: a pool when it is calm, wet pavement in the middle, tiles when it is full.

## Effects that are set up, and pay off

Some effects come back small a few times in a song and then pay off on a drop (`src/payoffs.ts`; `families` and `visits` in `src/shape.ts`
plan when).

- **The rain** lands on the glass of your headset, on the hats. Each drop is a lens with the world upside down in it (`src/visor.ts`). Before a
  lift it becomes a shower and a sun comes up to one side. From the drop on, the next time you look at the sun a huge rainbow opens round it, on
  the beat, its seven colours playing the tune from low (red) to high. If you never look, it opens by itself about 16 seconds after the drop. R in
  the window starts it at once.
- **The atom** is helium, then carbon, then iron. The last is uranium: it shakes, splits on the drop, and the mushroom cloud (`src/blast.ts`)
  goes up where it hung. In some songs that is kept for the last note.

- **The cracked sky** (`src/crack.ts`) is a hairline at first, a step further on each bar's kick, and it heals. Before its drop the cracks run over the
  whole sky, a few pieces fall out, and through the hole is the place that really comes next. On the drop it all breaks, and each piece takes
  its own part of the old world down with it. K in the window starts it at once.

- **The fireflies** (`src/fireflies.ts`): a handful at first, and a few more with every phrase. Before the drop they all draw together, and on it they
  fly into their places and are a huge animal made of stars, which moves with the beat: a stag, a bird, a dragon or a centaur (`ANIMAL=dragon` picks
  one). L in the window starts them at once.

A song of more than about three minutes has two of the quieter ones (rain, sky, fireflies), one big moment each.

The drops are stuck to the glass, so they turn with your head; few, and small in the middle. The sun and the rainbow belong to the world. `PAY=atom`, `PAY=last`
(on the last note), `PAY=rain`, `PAY=crack` and `PAY=flies` hold them, and `bash soft.sh 97` draws small pictures without the graphics card.

## Why it isn't a giant television

The website's sky is a painting, the same for both eyes. `src/room.ts` and `deepen` in `src/calm.ts` give the headset real
depth: every flower, star and ring opens at its own distance, from 2 metres to 60 or more, leaning its own way; the tune
drops solid gems, and the bass hoops, knots and spools, that hide what is behind them; the show's figures (dot sphere, atom, twister, the
oscilloscope's curve) are built of beads up to the size of a building, and its lasers are beams standing in the ground. The
ground under you never moves.

The show moves between its settings during a song (`src/places.ts`; `PLACE=meadow`, or a number, holds one): a disco of light towers
(`src/fill.ts`), a bowl of stone columns, a meadow at night, solid things thrown from place to place that land on the
kicks, clockwork that turns a tooth a beat, and the void, where the floor goes tile by tile and leaves you among stars. What makes up one flies apart as the next flies together, every piece its own
way. The floor plays the kick, snare and hats, and glows where you look. Now and
then a shape opens to one side with something in it (`src/openings.ts`; `OPENING=mirror` holds one kind).

Solid things come in seven skins (`src/skins.ts`; `SKIN=1` holds one): gloss, mirror, glass, plasma, contours, windows onto
stars, and lava. The mirrors show the real place, from a small picture of it in six directions, one drawn every third frame.

Some of those settings are the website's own backgrounds, built solid so that you stand inside them
(`src/render/solid-forms.ts`, which pairs each with its flat form): the plasma as a room of swelling beads, the truchet tiles
as a maze of pipes that turns on the beat, the honeycomb, stained glass at four distances, a kaleidoscope with you in the
middle, and the LED wall as cubes of lights. Some are new: a circuit board as big as a town, where every note runs away along its own tracks; a night meadow, whose flowers open on their own notes while the bass climbs the trees; a desert of rock columns, where each layer of the rock beats with its own band and each seam shines on its own note; a reef, sunlit in the full parts of a song and dark in the quiet ones, when the jellyfish shine (`DAY=0` holds the dark); and three cities, where the lights climb each building like a level meter: wet streets and signs, an old hill town, and one with a second city hanging over your head. Seven more go in the sky of the other settings when the show calls for them
(`src/skies.ts`): bass mountains with peaks behind them that light up like level meters, lightning, the aurora, clouds, six galaxies or one great one, a planet whose rings are a level meter, fire, and the surface of the water over your head. Nothing in
them drifts one way: they boil where they are. `--bench --each` times everything by itself: every place, painted element, sky, solo and wash.

Fireworks and lasers are solid too. The lasers only show where they cut through a bank of smoke (`BACK=lasers`). Two floors can
go under anything that has none of its own, and melt from one to the other: `BACK="wet pavement+lasers"`, `BACK="pool+fireworks"`.

They borrow from each other: each may come back wearing another effect as its surface (`COATS`; `COAT=2` holds lava), and a
setting has something far behind it (`BACK="bass mountains+lightning"`). Now and then, when the song changes mood, a colour lies
over the whole picture for a while (`src/wash.ts`; `WASH=heat` holds one). Every effect has a number, `wild`, from calm to full
on, to match it to the part of the song it suits.

Every so often one big idea leads for a phrase or two (`src/solos.ts`, `--solo flame` holds one): a globe of beads that falls
into line on the phrase, the tune as a path of cubes in eight mirrors, a fractal flame, dust that forms each note as it
sounds, curtains of light, a glitterball
let down on a cord, and four pieces written for any screen in `src/render/showpieces.ts`. They stand where they are; you look at them or away.
The website's tunnel is left out, and the ball's spots each go their own slow way, because spots that sweep round together
feel like the room turning.

## How fast it follows your eyes

Nobody can say beforehand what is right, so it asks. After a while it says it is trying your eyes a bit faster (or slower),
and half a minute later asks if that was better: look at your answer for a second and a half, or press A or B on the right
controller. No answer means no. It keeps what you liked in `eyes.json` and goes on from there, and once a step either way
has been turned down it waits ten minutes before asking again. + and - in the window change it by hand.
(`src/pace.ts`; `--hurry 10` asks ten times as soon.)

## How a frame gets there

`native/` (Rust) opens the graphics card before Dawn does, so it can see the texture Dawn makes for the picture and the queue
Dawn works on. Each frame three.js draws both eyes and one shared sky, `src/glass.ts` puts them together, and native copies
the picture into the headset's own on that same queue. Nothing passes through the processor. When the card falls behind, the
picture gets a little smaller until it keeps up. Each eye is drawn at up to 2300 pixels across (`--sharp 3000` for more).

## Build and check

Needs Node 22.12 or newer, Rust and the Visual Studio C++ build tools. Run `npm install` in the folder above, then here:

```
npm install
npm run native && npm run build
npm run typecheck
node prove.mjs                       # does Dawn's picture cross over intact?
node dist/app.mjs --shots 12,35      # pictures of those moments, in shots/ (--mode 1 for a test)
node dist/app.mjs --skycheck         # is the shared sky where each eye would have drawn it?
node dist/app.mjs --bench            # how long a frame takes on this card
node pack.mjs 0.1                   # the download for other people, in release/ (no songs, logs or names go in)
npm run mock && bash try-mock.sh full   # the whole headset path, with a stand-in for the headset (mock/)
```
