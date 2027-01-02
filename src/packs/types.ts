// Pack format (spec section 9). A pack is plain JSON so it can be loaded at runtime
// (drop a pack.json on the page) without rebuilding. Models are referenced by name: either
// one of the built-in procedural models (render/models.ts) or a glTF URL in `assets`.

import type { EventKind, Stem } from '../score/types';

export type ThemeName = string;
export type FxLookName = 'clean' | 'prism' | 'trip' | 'kaleido' | 'liquid' | 'thermal' | 'echo' | 'fold' | 'hyper' | 'tunnel' | 'crt' | 'film' | 'glitch';

export interface PackLayer {
  id: string;
  /** Distance from the camera's travel line, metres. */
  depth: number;
  /** Random extra depth (metres) so a layer is not a perfect line. */
  depthJitter?: number;
  /** Model names per theme; one is picked per event, deterministically from the music. */
  models: Record<ThemeName, string[]>;
  /**
   * Rare finds: now and then (chance per event, 0..1) one of these replaces the usual pick, so a
   * long ride turns up the odd surprise. Seeded by the song, so a song keeps its own.
   */
  rare?: { chance: number; models: Partial<Record<ThemeName, string[]>> };
  /**
   * Decluttering: a note whose object would land within `gap` metres (along the line) of this
   * layer's last one gets one of these small models instead, at `scale` times the size, so a busy
   * passage still shows every beat without a wall of big buildings.
   */
  crowd?: { gap: number; models: Partial<Record<ThemeName, string[]>>; scale?: number };
  /**
   * Variety along the line: every `bars` bars the layer re-deals which of its models each sound
   * gets (still the same object for the same sound within that stretch), and with chance `borrow`
   * a stretch takes its models from another theme, so the kits cross over.
   */
  vary?: { bars: number; borrow?: number };
  /** Base scale; velocity adds up to +scaleByVel. */
  scale?: number;
  scaleByVel?: number;
  /** If set, the model's height follows pitch: scaleY = 1 + (pitch - pitchCenter) * heightPerSemitone. */
  pitchCenter?: number;
  heightPerSemitone?: number;
  /** If set, the model's length along travel follows duration: length = dur x train speed x this. */
  lengthByDur?: number;
  /**
   * Which models may be stretched by lengthByDur (rows, sheds, hedges); everything else keeps its
   * own shape. Stretching is also held between 0.75x and 2x the model's own length, so nothing
   * becomes a sliver (a squashed gasholder seen edge-on) or one endless tenement.
   */
  stretch?: string[];
  /** Colour tints per theme (multiplied with the model's own colours). */
  tints?: Record<ThemeName, string[]>;
  /** Worlds without a floor: how high its things float there, m (between the two, seeded by the note), and how much higher each semitone. */
  float?: Partial<Record<ThemeName, { y: [number, number]; perSemitone?: number; scale?: number }>>;
  /** Ground offset, metres (e.g. sink hills). */
  y?: number;
  /** Which side of the track. 1 = in front of the window (default), -1 = behind (wraparound packs). */
  side?: 1 | -1;
}

export interface MappingRule {
  match: { stem?: Stem; kind?: EventKind; minDur?: number; maxDur?: number; minVel?: number };
  layer: string;
  /** 1 = top tier (refocused into the viewer's gaze), 2 = mid, 3 = ambient (never moved). */
  tier: 1 | 2 | 3;
  /** perform mode: which move the troupe makes for this event (e.g. 'stomp', 'clap'). */
  role?: string;
  /** Optional thinning, e.g. only every 2nd hat. */
  every?: number;
}

export interface AmbientLayer {
  /** Worlds without a floor: how high its things float there, m. */
  float?: Partial<Record<ThemeName, [number, number]>>;
  depthMin: number;
  depthMax: number;
  /** Objects per 100 m of travel, per theme. */
  density: Record<ThemeName, number>;
  models: Record<ThemeName, string[]>;
  scale?: [number, number];
  /** Laid end to end along the line at `depthMin`, facing it, instead of scattered: a street. Pieces are `step` m long (a divisor of 100), in blocks of `block`; `density` is then the share of blocks built. */
  run?: { step: number; block: number };
}

export interface TroupeSpec {
  id: string;
  /** How this troupe moves: one of the built-in choreographies. */
  style: 'stompers' | 'climbers' | 'walkers' | 'swimmers' | 'hoppers';
  count: number;
  body: string;
  accent: string;
  /** Where on the stage: angle (degrees, 0 = towards the camera's start) and radius (m). */
  at: { angle: number; radius: number; spread: number };
  label?: string;
}

/**
 * A skyline that follows the melody's contour: a model every `spacing` metres whose height is
 * the melody's pitch at the moment you pass it, so the line rises and falls with the tune, and
 * swells further through a build-up (`riseBoost`).
 */
export interface ContourLayer {
  depth: number;
  spacing: number;
  models: Record<ThemeName, string[]>;
  tints?: Record<ThemeName, string[]>;
  /** Height scale at the bottom and the top of the melody's range. */
  minScale: number;
  maxScale: number;
  riseBoost?: number;
  y?: number;
}

/**
 * Slides as one continuous shape: a ridge of hills, a ribbon of light. Wherever the stem's pitch
 * glides (moves smoothly by a semitone or so, with no leaps) for at least `minDur`, segments line
 * up along the way, each as high as the pitch at the moment it comes into view. Separate notes
 * stay separate objects.
 */
export interface RidgeLayer {
  /** Which pitch track: the melody or the bass. */
  pitch: 'leadPitch' | 'bassPitch';
  depth: number;
  spacing: number;
  /** Shortest held line that makes a ridge, seconds. */
  minDur: number;
  models: Record<ThemeName, string[]>;
  tints?: Record<ThemeName, string[]>;
  pitchCenter: number;
  /** Ground ridges: height scale per semitone from pitchCenter, clamped to [minScale, maxScale]. */
  heightPerSemitone?: number;
  minScale?: number;
  maxScale?: number;
  /** Floating ribbons: height above the ground at pitchCenter, and metres per semitone. */
  float?: { y: number; perSemitone: number };
}

/** Regularly spaced scenery shown while the title block runs (before the music is synced). */
export interface IdleLayer { model: string; depth: number; spacing: number; jitter?: number; chance?: number }

export interface SectionTheme {
  name: ThemeName;
  ground: { base: string; stripes: string[]; rows?: boolean };
}

export interface RigSpec {
  type: 'lateral-rail' | 'dolly-forward' | 'locked-off' | 'orbit' | 'static';
  /** orbit: radius (m), seconds per revolution, and the height the camera looks at. */
  orbitRadius?: number;
  orbitPeriod?: number;
  lookAtY?: number;
  /** Cruise speed, m/s. */
  speed: number;
  /** How much section energy changes speed (0..1). */
  speedByEnergy?: number;
  eyeHeight: number;
  /** Look-around limits, degrees. */
  maxYaw: number;
  /** How far the viewer may turn, degrees, if more than maxYaw (180: right round to the other window). */
  lookYaw?: number;
  /** Where the view rests, degrees (positive yaw looks ahead along the line). */
  startYaw?: number;
  startPitch?: number;
  maxPitch: number;
  fov: number;
  /**
   * Where a sound's object is when it sounds. 'entry' (the default): just coming into view at the
   * leading edge, so everything you watch slide away is what has already played. 'centre': in the
   * middle of the view.
   */
  hitAt?: 'entry' | 'centre';
  /**
   * The note aligner: where a sound's object is when it sounds, by where the viewer is looking.
   * Pairs of [gaze yaw in degrees (negative looks back down the line, positive ahead), place on
   * screen (1 = the entry edge, where things come into view; 0 = the middle; -1 = the leaving
   * edge)], in order of yaw; in between it slides smoothly. Overrides `hitAt`. See "When does a
   * note hit?" in docs/VISUALISER.md.
   */
  hitCurve?: readonly (readonly [number, number])[];
  /**
   * A fairground track that rises and falls (the Halloween ride): each section of the song sets
   * its own height between `low` and `high` metres, the track swoops there across the change, rolls
   * a gentle swell each phrase, plunges on a drop, and in the loudest parts lifts on each downbeat (`bump`, metres).
   */
  coaster?: { low: number; high: number; bump?: number };
}

/** What a layer's notes become for the length of a break. `from`: never nearer than this, m (default 13.5). */
export interface CrossingLayer { models: string[]; depth: number; from?: number; jitter?: number; scale?: number; y?: number; pitchDepth?: number; pitchY?: number; tints?: string[]; /** The model's length, m, for one that is as long as its note. */ length?: number }

export interface Pack {
  id: string;
  name: string;
  credits: string;
  /** The music video this pack pays homage to (official upload). */
  /** What the ride bows to, linked from the credits; `label` replaces the default "Watch the original". */
  inspiration?: { title: string; url: string; label?: string };
  viewpoint: 'fixed-window' | 'wraparound' | 'cockpit';
  rig: RigSpec;
  /** pass-by: scenery scheduled past a window; perform: a cast on a stage; visualise: a 360° abstract world (render/visualiser.ts); groove: a ride down a record (render/groove.ts); table: drums piling up on a breakfast table (render/table.ts). */
  spawnMode: 'pass-by' | 'replicate' | 'perform' | 'loop-layer' | 'visualise' | 'groove' | 'sleigh' | 'table';
  layers: PackLayer[];
  mapping: MappingRule[];
  ambient: AmbientLayer[];
  /** Scenery whose height traces the melody's contour (see ContourLayer). */
  contour?: ContourLayer;
  ridges?: RidgeLayer[];
  idle?: IdleLayer[];
  themes: SectionTheme[];
  /** Theme order as sections advance. A section label can force a theme. */
  themeCycle: ThemeName[];
  themeBySection?: Partial<Record<string, ThemeName>>;
  /** Lighting keyframes over track position 0..1. */
  light: { at: number; sky: string; horizon: string; sun: string; sunIntensity: number; sunElevation: number; sunAzimuth?: number; fog?: number }[];
  /** 0..1: how much of the sky has cloud in it (rides with a real sky; 0.5 when left out). */
  clouds?: number;
  /**
   * The card the ride waits at while the song is read: 'station-board' (a lineside shed with the
   * name board, a departures strip and a platform clock) or 'launch-screen' (a floating screen
   * with a T-minus strip and a countdown dial) or 'ghost-gate' (a fairground ghost-train sign:
   * a bulb-lit board on crooked posts, a skull and two pumpkins on top). It stands in the start view (rig.startYaw and
   * startPitch), so the ride rolls up and turns to face it.
   */
  title: { template: 'station-board' | 'launch-screen' | 'ghost-gate'; stationPrefix?: string };
  /**
   * How the ride ends after the last note: 'terminus' (pull into a station with the end board)
   * or 'arrival-screen' (drift up to a floating screen with the end card) or 'ghost-gate' (roll
   * up to the ghost-train sign again, with the end card on it). Default 'terminus'.
   */
  end?: { template: 'terminus' | 'arrival-screen' | 'ghost-gate' };
  /**
   * The page turn: in the beat before a new world everything standing folds flat, and stands up again as
   * the new world on the section's first beat, so nothing of the old one lingers in view.
   */
  pageTurn?: boolean;
  /** Worlds that keep their own breakdowns and drops (elsewhere the disco takes over the far window). */
  ownMoments?: ThemeName[];
  /** Things that happen on structure: overpass at new sections, passing train in breakdowns. */
  sectionEvents?: { onNewSection?: string; onBreakdown?: string; /** How far out the breakdown convoy passes, m (default 4.3: the next track). */ breakdownDepth?: number };
  /**
   * The Crossing (render/crossing.ts): where the drums drop out of the song for a while, the land ends
   * and the line runs over still water, from sunset into night, and the sun comes up on the hit that
   * brings the drums back. `layers`: what each layer's notes are on the water, and how far out;
   * `pitchDepth` puts higher notes further away (m per semitone), `pitchY` higher up.
   */
  /** Rain in some of the song's quiet stretches, and the sun coming out on what follows (render/weather.ts). */
  weather?: boolean;
  crossing?: { theme: ThemeName; layers: Record<string, CrossingLayer> };
  /** A river beside the line (render/river.ts) through a part of the song that keeps its drums, a bridge over it on every second bar line: what each layer's notes are there (a layer left out is as ever). */
  river?: Record<string, CrossingLayer>;
  /** A tunnel (render/tunnel.ts) into the song's biggest moment that is clear of the water: what each layer's notes are on its wall (a layer left out is not seen in there). */
  tunnel?: Record<string, CrossingLayer>;
  /** The haunted house (render/house.ts) a cart ride crashes through in the song's breaks: what each layer's notes are in there. */
  house?: Record<string, CrossingLayer>;
  /** perform mode: the cast. Mapping rules send events to a troupe by its id (as `layer`). */
  troupes?: TroupeSpec[];
  /** perform mode: text and colours for the stage screen. */
  stage?: { floor: string; ring: string[]; screen: string };
  /** Effects: a look per section (cycled), or forced for some section labels. */
  fx?: {
    cycle: FxLookName[]; bySection?: Partial<Record<string, FxLookName>>;
    /** A look for just the first two bars of some section labels, before its usual one. */
    burst?: Partial<Record<string, FxLookName>>;
    /** How hard a new section zooms, 0..1 (default 1). */
    warp?: number;
  };
  /**
   * The colours the psychedelic paint, the vortex and the warp use, by name (render/shaders.ts
   * PALETTES: 'embers', 'ocean', 'pumpkin', 'blood', 'toxic', 'cyan-magenta'...). One per section,
   * a returning part gets its colours back. Default: all of the general ones.
   */
  palettes?: string[];
  /** Optional glTF models: name -> url. */
  assets?: Record<string, string>;
  /** What you are riding: 'train' (ground, track, carriage), 'ship' (space all round, an open canopy), 'cart' (a little open fairground car on a track that rises and falls: rig.coaster) or 'void' (nothing: the visualiser draws the whole world). */
  vehicle?: 'train' | 'ship' | 'void' | 'cart';
  /** The window across the aisle: another pack's id, or 'trippy' for a psychedelic mirror of this one. */
  otherSide?: string;
  /**
   * The weather and the night: `rain` (a colour: rain of that colour falls in front of the main
   * window, heavier in loud parts), `lightning` (0..1, how often strikes land on big hits, drops and
   * section changes, on both sides), `pulse` (a colour the sky and the fog throb towards on every kick).
   */
  storm?: { rain?: string; lightning?: number; pulse?: string };
  /** The far window's disco takeover on breaks and drops (render/otherside.ts). Default true. */
  farTakeover?: boolean;
  window: { width: number; height: number; bottom: number; pillar: number; distance: number; frame: string; wall: string; /** Seat cloth. */ seat?: string;
    /** How far behind you the other window is, m (default 2.5). Under 1.5 it is a carriage for one: a stool, and no racks or seats. */ back?: number; /** Windows along each side (default 7). */ count?: number; /** The ceiling's height above your eyes, m (default 1.05). */ roof?: number };
  /** The lines beside ours, in place of the usual ones (render/branches.ts). */
  lines?: Line[];
}

/** A line beside ours (render/branches.ts). */
export interface Line {
  /** Resting distance from our track (negative: the main window's side). */
  z: number;
  /** The track it branches from, and joins again. */
  from: number;
  /** Scenery themes it runs through. */
  themes: string[];
  /** Always there, always straight. */
  main?: boolean;
  /** It comes and goes: stretches this long (m), built where `turn` says (0 the even ones, 1 the odd ones). */
  spell?: number; turn?: number;
  /** How much of the weaving it takes part in (default 1). */
  sway?: number;
}
