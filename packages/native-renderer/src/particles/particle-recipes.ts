// Every kind of particle in the game, one row each: a new effect is a row here, not code. Sizes are pixels at
// zoom 1 (the shape's own units times `size` for shapes cut from a sheet), times seconds, ways in pixels.
import { ParticleTier, Priority, type Recipe } from './particle-recipe';

const { Ground, Standing, Overhead } = ParticleTier;
/** A pixel of Codex's traced effect sheet on screen: a chip is a few pixels at the usual zoom. */
export const sheetScale = 0.19;

const blowChip: Recipe = {
  shape: 'woodChipA', count: 2, life: 0.25, motion: 'ease', travel: 'out', speed: [6, 9], spread: 1.1,
  squash: 0.7, rise: -2, gravity: 4, align: 'spin', size: sheetScale, sizeCurve: 'shrink', tones: [],
  layer: 1, held: 2, tier: Standing, priority: Priority.Crowd, cap: 240, fade: 'none',
};

export const recipes = {

  // ---- Blows of the combat look (`combat-effects.ts`, `strike-effects.ts`, `swarm-effects.ts`) ----
  /** Small warm accent shards flung along the blow: two to seven a blow. */
  shard: {
    shape: 'shard', count: 3, lean: 2, life: [0.34, 0.46], motion: 'ease', travel: 'pull', speed: [0.6, 1.2],
    spread: 1.4, squash: 0.8, offset: 2, gravity: 5, angle: 0, spin: [-2.5, 2.5], align: 'spin', size: [2, 3.6],
    sizeCurve: 'pop', end: 0.35, tones: ['fx.ochre', 'fx.sand'], delay: 0.03, stagger: 0.008, layer: 2,
    held: 2, tier: Standing, priority: Priority.Blow, cap: 360, pales: true, fade: 'shrink',
  },
  /** Leaf-shaped motes rising off a healed or raised resident. */
  mote: {
    shape: 'lens', count: 5, life: [0.8, 1.1], motion: 'ease', travel: 'pull', speed: [20, 28], spread: 0.55,
    direction: -Math.PI / 2, scatter: [7, 0], angle: [-0.6, 0.6], spin: [-1.5, 1.5], align: 'spin', size: 4.8,
    aspect: 1, sizeCurve: 'pop', end: 0.6, tones: ['fx.leaf', 'fx.sage'], stagger: 0.07, layer: 2,
    held: 3, tier: Standing, priority: Priority.Moment, cap: 80, pales: true, fade: 'shrink',
  },
  /** Shards set round a ground ellipse, flying outward; `shard-ring-under` is the dark one under each. */
  'shard-ring': {
    shape: 'shard', count: 9, life: 0.48, motion: 'ease', travel: 'pull', speed: 26, spread: 0, even: true,
    squash: 0.5, ring: 10, align: 'velocity', size: [3.4, 4.8], sizeCurve: 'pop', end: 0.35,
    tones: ['fx.rust', 'fx.rust', 'fx.ochre'], delay: 0.015, layer: 2, held: 2, tier: Ground, priority: Priority.Moment,
    cap: 160, pales: true, fade: 'shrink',
  },
  'shard-ring-under': {
    shape: 'shard', count: 9, life: 0.5, motion: 'ease', travel: 'pull', speed: 26, spread: 0, even: true,
    squash: 0.5, ring: 10, align: 'velocity', size: [4.1, 5.8], sizeCurve: 'pop', end: 0.4, tones: ['fx.ink'],
    layer: 1, held: 2, tier: Ground, priority: Priority.Moment, cap: 160, pales: true, fade: 'shrink',
  },
  /** A dark puff of dust and the lighter one riding on it (`dust-light`). */
  dust: {
    shape: 'puff', count: 1, life: 0.7, motion: 'ease', travel: 'pull', speed: 3, spread: 0,
    direction: -Math.PI / 2, align: 'upright', size: 7.2, uneven: true, sizeCurve: 'pop', end: 1.5, tones: ['fx.brown'],
    layer: 0, held: 3, tier: Standing, priority: Priority.Blow, cap: 160, pales: true, fade: 'alpha',
  },
  'dust-light': {
    shape: 'puff', count: 1, life: 0.62, motion: 'ease', travel: 'pull', speed: 5, spread: 0,
    direction: -Math.PI / 2, align: 'upright', size: 5.8, uneven: true, sizeCurve: 'pop', end: 1.4, tones: ['fx.sand'],
    delay: 0.04, layer: 1, held: 3, tier: Standing, priority: Priority.Blow, cap: 160, pales: true, fade: 'alpha',
  },
  /** Faceted rocks thrown up by a heavy landing, a den or a newcomer climbing out. */
  rock: {
    shape: 'rock', count: 3, life: 0.42, motion: 'ease', travel: 'pull', speed: [13, 19], spread: 1.6,
    direction: -Math.PI / 2, scatter: [3, 0], gravity: 20, spin: [-2.5, 2.5], align: 'spin', size: 2.2,
    sizeCurve: 'pop', end: 0.6, tones: ['fx.sand', 'fx.brown'], delay: 0.02, layer: 1, held: 2, tier: Standing,
    priority: Priority.Blow, cap: 120, pales: true, fade: 'shrink',
  },
  /** A guardian's body breaking apart: dark shards with ochre among them, falling as they fly. */
  breakup: {
    shape: 'shard', count: 9, life: [0.55, 0.75], motion: 'ease', travel: 'pull', speed: [14, 28], spread: 2.8,
    direction: -Math.PI / 2, squash: 0.6, scatter: [5, 6], gravity: 20, spin: [-3, 3], align: 'spin',
    size: [3.2, 5.2], sizeCurve: 'pop', end: 0.4, tones: ['fx.ink', 'fx.dusk', 'fx.ochre'], delay: [0.06, 0.11],
    layer: 1, held: 2, tier: Standing, priority: Priority.Moment, cap: 60, pales: true, fade: 'shrink',
  },
  /** A slam or a Rune Burst breaking the ground: rocks (or shards for the rune) standing up and falling back. */
  erupt: {
    shape: 'rock', count: 1, life: 0.68, motion: 'ease', travel: 'pull', speed: [6, 14], spread: 0,
    direction: -Math.PI / 2, gravity: 11, angle: [-0.25, 0.25], align: 'fixed', size: [3.8, 7.2],
    sizeCurve: 'pop', end: 0.5, tones: ['fx.brown'], delay: 0.01, layer: 1, held: 2, tier: Standing, priority: Priority.Blow,
    cap: 200, pales: true, fade: 'shrink',
  },
  'erupt-under': {
    shape: 'rock', count: 1, life: 0.7, motion: 'ease', travel: 'pull', speed: [6, 14], spread: 0,
    direction: -Math.PI / 2, gravity: 11, angle: [-0.25, 0.25], align: 'fixed', size: [4.95, 9.35],
    sizeCurve: 'pop', end: 0.5, tones: ['fx.ink'], offset: 0, layer: 0, held: 2, tier: Standing, priority: Priority.Blow,
    cap: 200, pales: true, fade: 'shrink',
  },
  // ---- A boss's slam, its summons and Surtr's line of fire (`boss-strikes.ts`); the caller gives each family's tones ----
  /** The impact frame of the ground: the struck patch whole in its pale tone for two drawings. */
  'slam-flash': {
    shape: 'stain', count: 1, lean: 1, life: 0.05, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 30,
    sizeCurve: 'steady', tones: ['bone'], toneB: 'bone', still: true, held: 2, layer: 2, tier: Ground,
    priority: Priority.Moment, cap: 12, fade: 'none',
  },
  /** The broken ground it leaves, lying a moment and shrinking away. */
  'slam-scar': {
    shape: 'stain', count: 1, lean: 1, life: [1.5, 1.8], motion: 'ease', speed: 0, spread: 0, align: 'upright',
    size: 24, sizeCurve: 'pop', end: 1, tones: ['soil.shade'], toneB: 'soil', still: true, held: 3, layer: 0,
    tier: Ground, priority: Priority.Moment, cap: 24, pales: true, fade: 'shrink',
  },
  /** A crack run out from the middle in a few drawings, lying with the scar. The caller sets its angle and length. */
  'slam-crack': {
    shape: 'crack', count: 1, lean: 1, life: [1.2, 1.5], motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 20,
    sizeCurve: 'emerge', tones: ['soil.shade'], toneB: 'bone', still: true, held: 2, layer: 1, tier: Ground,
    priority: Priority.Moment, cap: 90, pales: true, fade: 'shrink',
  },
  /** Chunks of the ground thrown up: they hop once where they land and lie as marks in their shade a moment. */
  'slam-chunk': {
    shape: 'facet', count: 2, lean: 1, life: [0.9, 1.2], motion: 'ballistic', speed: [55, 95], spread: 1.3,
    direction: -Math.PI / 2, gravity: 340, drag: 0.6, ground: 'bounce', settle: 'mark', spin: [-6, 6], angle: [0, 3.1],
    align: 'spin', size: [1.7, 2.6], least: 3, sizeCurve: 'steady', tones: ['soil'], toneB: 'soil.shade', layer: 1,
    held: 2, tier: Standing, priority: Priority.Moment, cap: 120, pales: true, fade: 'shrink', stagger: 0.012,
  },
  /** The ground's dust thrown out from the rim: a few big uneven swells of clearly different sizes at uneven angles (never
   * an even necklace of small puffs: the user, 2026-12-06), in two tones, under the figures. */
  'slam-wave': {
    shape: 'kick', count: 4, lean: 2, life: [0.5, 0.62], motion: 'ease', travel: 'out', speed: [9, 17], spread: Math.PI * 2,
    ring: 60, squash: 0.5, rise: -2, align: 'upright', size: [3.5, 8.5], uneven: true, sizeCurve: 'swell', start: 0.6,
    end: 1.5, tones: ['bone.shade@190'], toneB: 'bone@215', layer: 0, held: 3, tier: Ground, priority: Priority.Moment,
    cap: 120, pales: true, fade: 'alpha',
  },
  /** A tongue of fire standing up out of the ground, licking up and guttering down. */
  'slam-tongue': {
    shape: 'tongue', count: 3, lean: 2, life: [0.5, 0.8], motion: 'ease', travel: 'out', speed: [2, 5], spread: 0.3,
    direction: -Math.PI / 2, scatter: [7, 2.5], sway: [1.2, 15], align: 'upright', size: [8, 12], least: 7,
    sizeCurve: 'pop', end: 0.2, uneven: true, tones: ['lava'], toneB: 'glass', stagger: 0.05, layer: 1, held: 2,
    tier: Standing, priority: Priority.Moment, cap: 120, pales: true, fade: 'shrink',
  },
  /** Embers going up off the fire: small round sparks that cool from flame to ash. */
  'slam-ember': {
    shape: 'dot', count: 4, lean: 2, life: [0.6, 1], motion: 'ease', travel: 'out', speed: [18, 30], spread: 0.7,
    direction: -Math.PI / 2, scatter: [6, 2], flow: [6, 0.08, 1.5], align: 'upright', size: [0.6, 0.9], least: 1.6,
    sizeCurve: 'blink', tones: ['glass', 'fire', 'ash'], steps: [0, 0.35, 0.8], stagger: 0.04, layer: 2, held: 3,
    tier: Standing, priority: Priority.Moment, cap: 120, fade: 'none', skipWithReducedMotion: true,
  },
  // ---- The bosses' own patterns (`boss-pattern-fx.ts`, `boss-held.ts`): breaths, shards, falling fire, debris ----
  /** Flame that lifts off the edge of Surtr's sword; its socket follows the grip. */
  'surtr-edge-fire': {
    shape: 'tongue', count: 1, lean: 1, life: [0.26, 0.4], motion: 'ease', travel: 'out', speed: [3, 7], spread: 0.4,
    direction: -Math.PI / 2, size: [3.4, 5], least: 3, align: 'upright', sizeCurve: 'pop', end: 0.18, uneven: true,
    tones: ['fire'], toneB: 'lava', layer: 1, held: 2, tier: Standing, priority: Priority.Work, cap: 16, fade: 'shrink', pales: true,
  },
  /** A small flat wisp left in the air as the burning blade moves on. */
  'surtr-edge-smoke': {
    shape: 'wisp', count: 1, lean: 1, life: [0.8, 1.15], motion: 'ease', travel: 'linear', speed: [12, 19], spread: 0.16,
    direction: -Math.PI / 2, sway: [2.6, 6, 1], wind: 7, align: 'upright', size: [0.46, 0.66], sizeCurve: 'swell', start: 0.5, end: 1.35,
    tones: ['ash.shade@140', 'shingle@120'], layer: 0, held: 4, tier: Standing, priority: Priority.Ambient, cap: 10, fade: 'wisp',
  },
  /** Hot flecks shed by the blade, carried along its tangent when it strikes. */
  'surtr-edge-spark': {
    shape: 'dot', count: 1, lean: 1, life: [0.34, 0.52], motion: 'ease', travel: 'out', speed: [7, 16], spread: 1.2,
    direction: -Math.PI / 2, size: [0.75, 1.3], least: 1.5, align: 'upright', sizeCurve: 'blink',
    tones: ['glass', 'fire', 'ash'], steps: [0, 0.42, 0.82], layer: 2, held: 2, tier: Standing, priority: Priority.Work, cap: 20, fade: 'none',
  },
  /** A breath rolling out over its cone in low flat swells, frost or fire by the caller's tones; it thins away. The
   * frost's is deep ice blue, never rime white, so it reads on the snow of its own step (the user, 2026-12-03: the
   * lord's frost "can't be seen, the background is too white"). */
  'boss-breath': {
    shape: 'puff', count: 18, lean: 8, life: [0.5, 0.7], motion: 'ease', travel: 'out', speed: [70, 120], spread: 0.5,
    squash: 1, gravity: 30, align: 'upright', size: [7, 12], uneven: true, sizeCurve: 'swell', start: 0.45, end: 1.5,
    tones: ['rimeCrest@230'], toneB: 'bannerBlue@240', stagger: 0.018, layer: 1, held: 3, tier: Standing, priority: Priority.Moment,
    cap: 96, pales: true, fade: 'alpha',
  },
  /** Flecks the breath leaves on the ground where it rolled: rime or char, lying a moment. */
  'boss-breath-fleck': {
    shape: 'facet', count: 8, lean: 4, life: [0.9, 1.3], motion: 'ease', travel: 'out', speed: [40, 110], spread: 0.5,
    squash: 1, align: 'spin', angle: [0, 3.1], size: [1.2, 1.9], least: 2.4, sizeCurve: 'steady', tones: ['rimeCrest'],
    toneB: 'bannerBlue.shade', settle: 'mark', stagger: 0.015, layer: 0, held: 3, tier: Ground, priority: Priority.Moment, cap: 96,
    pales: true, fade: 'shrink',
  },
  /** An ice shard thrown along its line: one long facet flying flat and fast, breaking where it ends. */
  'boss-shard': {
    shape: 'shard', count: 1, lean: 1, life: 0.24, motion: 'ease', travel: 'linear', speed: 0, spread: 0, squash: 1,
    align: 'velocity', size: [4.4, 5.2], least: 7, aspect: 0.45, sizeCurve: 'steady', tones: ['rimeCrest'], toneB: 'woad', layer: 2,
    held: 2, tier: Standing, priority: Priority.Moment, cap: 24, pales: true, fade: 'none',
    then: [{ recipe: 'boss-shard-break', at: 1, inherit: 'pose' }],
  },
  'boss-shard-break': {
    shape: 'facet', count: 3, lean: 2, life: [0.3, 0.42], motion: 'ballistic', speed: [30, 55], spread: 2.4,
    direction: -Math.PI / 2, gravity: 260, ground: 'land', spin: [-6, 6], align: 'spin', size: [1.3, 1.9], least: 2.6,
    sizeCurve: 'steady', tones: ['rimeCrest'], toneB: 'woad', layer: 1, held: 2, tier: Standing, priority: Priority.Moment,
    cap: 60, pales: true, fade: 'shrink',
  },
  /** Surtr's fire rain is a meteor storm (the user, 2026-12-02: "make the effects showy like a meteor. Pillars of fire
   * and so on."): a burning rock falling in at a slant with a thick flame tail, the tail breaking as it lands. */
  'boss-meteor': {
    shape: 'rock', count: 1, lean: 1, life: 0.6, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'spin',
    spin: [-5, 5], size: 4.6, least: 10, sizeCurve: 'steady', tones: ['lava'], toneB: 'ash.shade', layer: 2, tier: Standing,
    lofted: true, priority: Priority.Moment, cap: 16, fade: 'none', skipWithReducedMotion: true,
    trail: { name: 'meteorTail', spine: 'flight', tone: 'fire', light: 'lava', span: [1, 0] },
    then: [{ recipe: 'boss-meteor-break', at: 1, inherit: 'flight' }],
  },
  'boss-meteor-break': {
    shape: 'none', count: 1, life: 0.34, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 1, sizeCurve: 'steady',
    tones: ['fire.shade'], layer: 2, tier: Standing, priority: Priority.Moment, cap: 16, fade: 'none', skipWithReducedMotion: true,
    trail: { name: 'meteorBreak', spine: 'landed', tone: 'fire', light: 'lava', span: [0.4, 0.02] },
  },
  /** The meteor's shadow on its mark, growing and darkening as it nears. */
  'boss-meteor-shadow': {
    shape: 'dot', count: 1, lean: 1, life: 1, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 9, aspect: 0.45,
    sizeCurve: 'swell', start: 0.15, end: 1, tones: ['void@40', 'void@80', 'void@120'], steps: [0, 0.5, 0.85], still: true,
    held: 3, layer: 1, tier: Ground, priority: Priority.Moment, cap: 24, fade: 'none',
  },
  /** A short pillar of fire rising off the spot: tall tongues, dark fire under lit, stacked up and guttering down. */
  'fire-pillar': {
    shape: 'tongue', count: 5, lean: 3, life: [0.42, 0.62], motion: 'ease', travel: 'out', speed: [26, 62], spread: 0.18,
    direction: -Math.PI / 2, scatter: [4, 1.5], sway: [1.5, 10], align: 'upright', size: [10, 15], aspect: 1.7, least: 10,
    sizeCurve: 'pop', end: 0.25, uneven: true, tones: ['fire.shade', 'fire', 'lava'], toneB: 'glass', stagger: 0.035,
    layer: 1, held: 2, tier: Standing, priority: Priority.Moment, cap: 90, pales: true, fade: 'shrink', skipWithReducedMotion: true,
  },
  /** Molten chunks flung off an impact: they hop where they land and lie as char a moment. */
  'molten-chunk': {
    shape: 'facet', count: 5, lean: 2, life: [0.8, 1.1], motion: 'ballistic', speed: [80, 140], spread: 1.6,
    direction: -Math.PI / 2, gravity: 360, drag: 0.5, ground: 'bounce', settle: 'mark', spin: [-7, 7], angle: [0, 3.1],
    align: 'spin', size: [1.6, 2.4], least: 3, sizeCurve: 'steady', tones: ['lava', 'fire'], toneB: 'ash.shade', layer: 1,
    held: 2, tier: Standing, priority: Priority.Moment, cap: 90, pales: true, fade: 'shrink', stagger: 0.01, skipWithReducedMotion: true,
  },
  /** Leaves torn off a tree a giant swings, breaks or throws. */
  'boss-leaf': {
    shape: 'fallenLeaf', count: 5, lean: 3, life: [0.9, 1.3], motion: 'flutter', speed: [18, 42], spread: 0,
    scatter: [14, 8], align: 'spin', size: [0.8, 1.2], sizeCurve: 'blink', tones: ['pine'], toneB: 'pine.shade', layer: 1,
    held: 3, tier: Standing, priority: Priority.Moment, cap: 60, fade: 'none',
  },
  /** Chill on the struck: a fleck of rime clinging to the body a moment and dropping off. */
  'chill-fleck': {
    shape: 'facet', count: 1, life: [0.45, 0.6], motion: 'ease', travel: 'out', speed: [2, 4], spread: 0.8,
    direction: Math.PI / 2, scatter: [3.5, 4], gravity: 4, spin: [-2, 2], angle: [0, 3.1], align: 'spin', size: [0.8, 1.1],
    least: 2.4, sizeCurve: 'pop', end: 0.4, tones: ['rime'], toneB: 'rime.shade', layer: 2, held: 3, tier: Standing,
    attachment: 'body', priority: Priority.Crowd, cap: 90, pales: true, fade: 'shrink', skipWithReducedMotion: true,
  },
  /** Burn on the struck: a small flame licking up off the body and guttering. */
  'burn-tongue': {
    shape: 'tongue', count: 1, life: [0.3, 0.42], motion: 'ease', travel: 'out', speed: [3, 6], spread: 0.3,
    direction: -Math.PI / 2, scatter: [3, 2.5], align: 'upright', size: [3.2, 4.4], least: 4, sizeCurve: 'pop', end: 0.2,
    tones: ['lava'], toneB: 'glass', layer: 2, held: 2, tier: Standing, attachment: 'body', priority: Priority.Crowd,
    cap: 90, pales: true, fade: 'shrink', skipWithReducedMotion: true,
  },
  /** A fleck of char rising off what burns. */
  'burn-char': {
    shape: 'fleck', count: 1, life: [0.5, 0.7], motion: 'ease', travel: 'out', speed: [8, 13], spread: 0.6,
    direction: -Math.PI / 2, scatter: [3, 2], flow: [3, 0.1, 1.5], spin: [-3, 3], align: 'spin', size: [0.7, 1],
    sizeCurve: 'blink', tones: ['ash.shade'], layer: 2, held: 3, tier: Standing, attachment: 'body',
    priority: Priority.Crowd, cap: 90, fade: 'none', skipWithReducedMotion: true,
  },
  // ---- A fight between crowds (`crowd-blows.ts`): chips cut from Codex's sheet, a quarter of a second ----
  /** Two chips a blow knocks loose, by the weapon's shape (the caller names the cut). */
  'crowd-chip': blowChip,
  /** Rime sheared off a brow: smaller, shorter. */
  'crowd-rime': {
    shape: 'rimeChipA', shapes: ['rimeChipA', 'rimeChipB'], count: 2, lean: 0, life: 0.235, motion: 'ease', travel: 'out',
    speed: [5, 8], spread: 3, squash: 0.7, rise: -2, gravity: 4, align: 'spin', size: sheetScale * 0.7,
    sizeCurve: 'shrink', tones: [], layer: 2, held: 2, tier: Standing, priority: Priority.Crowd, cap: 120, fade: 'none',
  },
  /** A maul's scoop of earth under the figures. */
  'crowd-scoop': {
    shape: 'earthScoop', count: 1, life: 0.23, motion: 'ease', speed: 0, spread: 0, align: 'upright',
    size: sheetScale * 1.6, sizeCurve: 'shrink', tones: [], layer: 0, held: 2, tier: Ground, priority: Priority.Crowd,
    cap: 40, fade: 'none',
  },
  // ---- Shots in flight (`shots-in-flight.ts`): they move every frame and draw over everything while high ----
  /** An arrow: the shaft, the head and fletching, a pale streak drawn from its own arc; the streak breaks as it lands. */
  arrow: {
    shape: 'arrow', count: 1, life: 0.5, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 1, least: 10, sizeCurve: 'steady', tones: ['beam'], toneB: 'iron.shade', layer: 2, tier: Standing,
    lofted: true, priority: Priority.Blow, cap: 160, fade: 'none',
    trail: { name: 'shaftStreak', spine: 'flight', tone: 'bone', span: [0.14, 0.03] },
    then: [{ recipe: 'shot-break', at: 1, inherit: 'flight' }],
  },
  /** What is left of a shot's streak in the air as it lands: two pieces that thin and part. */
  'shot-break': {
    shape: 'none', count: 1, life: 0.234, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 1,
    sizeCurve: 'steady', tones: ['bone'], layer: 2, tier: Standing, priority: Priority.Crowd, cap: 160, fade: 'none',
    trail: { name: 'shotBreak', spine: 'landed', tone: 'bone', span: [0.14, 0.02] },
  },
  /** A staff's bolt: a crystal teardrop with a pale core and a comet tail of the way it flew, shed as motes at the hit. */
  bolt: {
    shape: 'teardrop', count: 1, life: 0.4, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 1.3, least: 8, sizeCurve: 'steady', tones: ['crystal'], toneB: 'crystal.shade', layerTones: ['limewash'],
    layer: 2, tier: Standing, lofted: true, priority: Priority.Blow, cap: 120, fade: 'none',
    trail: { name: 'boltComet', spine: 'flight', tone: 'crystal.shade', light: 'crystal', span: [1, 0] },
    then: [
      { recipe: 'comet-break', at: 1, inherit: 'flight' },
      { recipe: 'comet-mote', at: 0.999 },
    ],
  },
  // The mages' varieties (`kind-varieties.ts`): each element throws its own shot, seen in flight from the staff to the
  // hit (the user, 2026-12-03: "I'd like them to be thrown/flown rather than falling from above").
  /** A fire mage's fireball: a round flame with tongues trailing, its dark flame under a lit tail; it bursts into a
   * few tongues and embers where it lands. */
  fireball: {
    shape: 'fireball', count: 1, life: 0.4, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 2.3, least: 9, sizeCurve: 'steady', tones: ['fire.shade'], toneB: 'lava', layerTones: ['glass'],
    layer: 2, tier: Standing, lofted: true, priority: Priority.Blow, cap: 120, pales: true, fade: 'none',
    trail: { name: 'fireTail', spine: 'flight', tone: 'fire.shade', light: 'lava', span: [1, 0] },
    then: [
      { recipe: 'fireball-break', at: 1, inherit: 'flight' },
      { recipe: 'fire-pop', at: 0.999 },
      { recipe: 'ember-mote', at: 0.999 },
    ],
  },
  'fireball-break': {
    shape: 'none', count: 1, life: 0.27, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 1,
    sizeCurve: 'steady', tones: ['fire.shade'], layer: 2, tier: Standing, priority: Priority.Crowd, cap: 120,
    fade: 'none', trail: { name: 'fireBreak', spine: 'landed', tone: 'fire.shade', light: 'lava', span: [0.32, 0.02] },
  },
  /** A fireball's burst: three tongues standing up off the hit, dark flame and lit, and gone. */
  'fire-pop': {
    shape: 'tongue', count: 3, lean: 2, life: [0.24, 0.34], motion: 'ease', travel: 'out', speed: [3, 7], spread: 2.4,
    direction: -Math.PI / 2, scatter: [4, 1.5], align: 'upright', size: [5, 6.5], aspect: 1.2, least: 6, sizeCurve: 'pop',
    end: 0.2, tones: ['lava', 'fire', 'lava'], toneB: 'glass', stagger: 0.02, layer: 2, held: 2, tier: Standing,
    priority: Priority.Blow, cap: 150, pales: true, fade: 'shrink',
  },
  /** An ember a fireball sheds behind it in flight: round, hanging a moment and winking out. */
  'fireball-ember': {
    shape: 'dot', count: 1, lean: 0, life: [0.28, 0.42], motion: 'ease', travel: 'out', speed: [3, 6], spread: 1.2,
    direction: -Math.PI / 2, flow: [3, 0.1, 1.5], align: 'upright', size: [0.55, 0.8], sizeCurve: 'blink',
    tones: ['lava', 'glass'], layer: 1, held: 2, tier: Standing, priority: Priority.Crowd, cap: 200, fade: 'none',
  },
  /** An ice mage's icicle: a long faceted shard flying flat with a short pale streak; it shatters where it lands. */
  icicle: {
    shape: 'icicle', count: 1, life: 0.4, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 5.5, least: 14, sizeCurve: 'steady', tones: ['rimeCrest.shade'], toneB: 'rime', layerTones: ['limewash'],
    layer: 2, tier: Standing, lofted: true, priority: Priority.Blow, cap: 140, pales: true, fade: 'none',
    trail: { name: 'iceStreak', spine: 'flight', tone: 'rime', span: [0.35, 0.05] },
    then: [
      { recipe: 'icicle-shatter', at: 0.999 },
      { recipe: 'frost-mote', at: 0.999 },
    ],
  },
  /** An icicle shattering: shards thrown on along its way, landing and gone. */
  'icicle-shatter': {
    shape: 'shard', count: 4, lean: 2, life: [0.28, 0.4], motion: 'ballistic', speed: [40, 75], spread: 1.7,
    gravity: 260, ground: 'land', spin: [-7, 7], align: 'spin', size: [1.5, 2.3], least: 3, sizeCurve: 'steady',
    tones: ['rime', 'rimeCrest', 'limewash'], layer: 2, held: 2, tier: Standing, priority: Priority.Blow, cap: 200, pales: true,
    fade: 'shrink',
  },
  /** The head of a lightning mage's bolt racing from its staff: a small pale star, gone as it strikes. */
  'volt-head': {
    shape: 'burst', count: 1, life: 0.2, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'fixed',
    angle: [0, 1.2], spin: [-6, 6], size: 3, least: 7, sizeCurve: 'steady', tones: ['limewash'], toneB: 'gilt', layer: 2,
    tier: Standing, lofted: true, priority: Priority.Blow, cap: 120, fade: 'none',
  },
  /** Ball lightning: a larger star rolling slowly along its line, turning as it goes. */
  'ball-lightning': {
    shape: 'burst', count: 1, life: 1, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'fixed',
    angle: [0, 1.2], spin: [-14, 14], size: 6, least: 12, sizeCurve: 'steady', tones: ['gilt'], toneB: 'limewash', lift: 9,
    layer: 2, held: 2, tier: Standing, priority: Priority.Moment, cap: 16, fade: 'none',
  },
  /** A mote of a mage's arcane missiles (the caller gives it its element's tones): a small diamond with a streak. */
  'arcane-mote': {
    shape: 'diamond', count: 1, life: 0.4, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 2.4, least: 6, sizeCurve: 'steady', tones: ['crystal'], layer: 2, tier: Standing, lofted: true,
    priority: Priority.Blow, cap: 120, fade: 'none',
    trail: { name: 'arrowStreak', spine: 'flight', tone: 'limewash', span: [0.3, 0.03] },
    then: [{ recipe: 'comet-mote', at: 0.999 }],
  },
  /** A healer's mend thrown to the one it mends: a green leaf turning over in flight with a short streak. */
  'heal-mote': {
    shape: 'fallenLeaf', count: 1, life: 0.4, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 0.75, least: 8, sizeCurve: 'steady', tones: ['folkGreen'], toneB: 'folkGreen.shade', layer: 2, tier: Standing,
    lofted: true, priority: Priority.Blow, cap: 60, fade: 'none',
    trail: { name: 'arrowStreak', spine: 'flight', tone: 'folkGreen', span: [0.3, 0.03] },
  },
  /** A rune ward thrown to a hurt ally: a gilt diamond with a short streak. */
  'ward-rune': {
    shape: 'diamond', count: 1, life: 0.4, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 3, least: 8, sizeCurve: 'steady', tones: ['gilt'], layer: 2, tier: Standing, lofted: true,
    priority: Priority.Moment, cap: 24, fade: 'none',
    trail: { name: 'arrowStreak', spine: 'flight', tone: 'gilt', span: [0.3, 0.03] },
  },
  /** A rune ward on an ally while it holds: a small gilt glint rising off it now and then. */
  'ward-glint': {
    shape: 'diamond', count: 1, life: [0.45, 0.6], motion: 'ease', travel: 'out', speed: [4, 7], spread: 0.6,
    direction: -Math.PI / 2, scatter: [3, 2], align: 'upright', size: [1.8, 2.4], least: 3, sizeCurve: 'pop', end: 0.3,
    tones: ['gilt', 'limewash'], layer: 2, held: 3, tier: Standing, attachment: 'body', priority: Priority.Crowd,
    cap: 60, fade: 'shrink', skipWithReducedMotion: true,
  },
  /** A burning patch of ground a great fireball leaves: tongues standing up here and there over it while it lasts. */
  'patch-flame': {
    shape: 'tongue', count: 1, life: [0.36, 0.5], motion: 'ease', travel: 'out', speed: [3, 6], spread: 0.3,
    direction: -Math.PI / 2, scatter: [26, 13], align: 'upright', size: [5, 7], aspect: 1.3, least: 5, sizeCurve: 'pop',
    end: 0.2, tones: ['fire', 'lava'], toneB: 'glass', layer: 1, held: 2, tier: Standing, priority: Priority.Crowd, cap: 90,
    pales: true, fade: 'shrink', skipWithReducedMotion: true,
  },
  'bolt-heal': {
    shape: 'teardrop', count: 1, life: 0.4, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 1.3, least: 8, sizeCurve: 'steady', tones: ['folkGreen'], toneB: 'folkGreen.shade', layerTones: ['limewash'],
    layer: 2, tier: Standing, lofted: true, priority: Priority.Blow, cap: 120, fade: 'none',
    trail: { name: 'boltComet', spine: 'flight', tone: 'folkGreen.shade', light: 'folkGreen', span: [1, 0] },
    then: [
      { recipe: 'bolt-heal-break', at: 1, inherit: 'flight' },
      { recipe: 'comet-mote', at: 0.999 },
    ],
  },
  'bolt-heal-break': {
    shape: 'none', count: 1, life: 0.3, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 1,
    sizeCurve: 'steady', tones: ['folkGreen.shade'], layer: 2, tier: Standing, priority: Priority.Crowd, cap: 120,
    fade: 'none', trail: { name: 'cometBreak', spine: 'landed', tone: 'folkGreen.shade', light: 'folkGreen', span: [0.3, 0.02] },
  },
  /** Embers a fire bolt sheds at the hit: round, rising and winking out. */
  'ember-mote': {
    shape: 'dot', count: 4, lean: 0, life: [0.25, 0.45], motion: 'ease', travel: 'out', speed: [5, 11], spread: 2.4,
    direction: -Math.PI / 2, scatter: [6, 2], flow: [4, 0.08, 2], align: 'upright', size: [0.5, 0.8],
    sizeCurve: 'blink', tones: ['fire', 'bannerGold'], layer: 2, tier: Standing, priority: Priority.Crowd, cap: 160,
    fade: 'none',
  },
  /** Rime an ice bolt sheds at the hit: small facets falling as they part. */
  'frost-mote': {
    shape: 'diamond', count: 4, lean: 0, life: [0.3, 0.45], motion: 'ease', travel: 'out', speed: [4, 8], spread: 2.8,
    gravity: 3, scatter: [6, 2], align: 'upright', size: [0.9, 1.3], aspect: 0.6, sizeCurve: 'shrink', tones: ['rime', 'limewash'],
    layer: 2, held: 2, tier: Standing, priority: Priority.Crowd, cap: 160, fade: 'none',
  },
  /** A skald's shot: a note flying flat, gone with a pair of specks where it lands. */
  'note-shot': {
    shape: 'note', count: 1, life: 0.4, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'upright',
    size: 2.4, least: 6, sizeCurve: 'steady', tones: ['bannerGold.shade'], layer: 2, tier: Standing, lofted: true,
    priority: Priority.Blow, cap: 120, fade: 'none',
    then: [{ recipe: 'remains-tick', at: 0.999 }],
  },
  /** A skald's song: notes rising about it and drifting apart. */
  'song-note': {
    shape: 'note', count: 5, lean: 2, life: [0.9, 1.3], motion: 'ease', travel: 'out', speed: [12, 20], spread: 1.2,
    direction: -Math.PI / 2, scatter: [9, 3], sway: [3, 7], align: 'upright', size: [2.2, 3], sizeCurve: 'pop', end: 0.5,
    tones: ['bannerGold', 'limewash', 'bannerGold.shade'], stagger: 0.08, held: 3, layer: 2, tier: Standing,
    priority: Priority.Moment, cap: 60, fade: 'shrink',
  },
  /** A heartened tree child: one small note rising off it. */
  'heart-note': {
    shape: 'note', count: 1, life: [0.7, 0.9], motion: 'ease', travel: 'out', speed: [10, 14], spread: 0.6,
    direction: -Math.PI / 2, sway: [2, 4], align: 'upright', size: [1.6, 2], sizeCurve: 'pop', end: 0.5,
    tones: ['bannerGold'], held: 3, layer: 2, tier: Standing, priority: Priority.Crowd, cap: 60, fade: 'shrink',
  },
  /** A healer's mend: small leaves rising off the mended one and swaying away. */
  'mend-leaf': {
    shape: 'lens', count: 3, lean: 1, life: [0.7, 0.95], motion: 'ease', travel: 'out', speed: [10, 16], spread: 1,
    direction: -Math.PI / 2, scatter: [4, 2], sway: [3, 6], align: 'fixed', angle: [-0.8, 0.8], spin: [-2, 2],
    size: 3.2, aspect: 0.6, sizeCurve: 'pop', end: 0.5, tones: ['folkGreen', 'limewash', 'folkGreen.shade'], stagger: 0.06,
    held: 3, layer: 2, tier: Standing, priority: Priority.Crowd, cap: 60, fade: 'shrink',
  },
  'comet-break': {
    shape: 'none', count: 1, life: 0.3, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 1,
    sizeCurve: 'steady', tones: ['crystal.shade'], layer: 2, tier: Standing, priority: Priority.Crowd, cap: 120,
    fade: 'none', trail: { name: 'cometBreak', spine: 'landed', tone: 'crystal.shade', light: 'crystal', span: [0.3, 0.02] },
  },
  /** Motes the comet sheds: round, rising on the air, winking out one by one. */
  'comet-mote': {
    shape: 'dot', count: 4, lean: 0, life: [0.25, 0.4], motion: 'ease', travel: 'out', speed: [4, 9], spread: 2.4,
    direction: -Math.PI / 2, scatter: [6, 2], flow: [4, 0.08, 2], align: 'upright', size: [0.5, 0.8],
    sizeCurve: 'blink', tones: ['crystal', 'limewash'], layer: 2, tier: Standing, priority: Priority.Crowd, cap: 160,
    fade: 'none',
  },
  /** A spitter's shot of rime: three droplets one after another, the first the largest, with a pale core. */
  spit: {
    shape: 'facet', count: 1, life: 0.4, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 2.2, least: 5, sizeCurve: 'steady', tones: ['rime.shade'], toneB: 'rime', layer: 2, tier: Standing, lofted: true,
    priority: Priority.Blow, cap: 240, fade: 'none',
  },
  // ---- Swing smears by weapon: drawn behind the striker, held on twos, broken as they end ----
  'smear-sword': {
    shape: 'none', count: 1, life: 0.34, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 1,
    sizeCurve: 'steady', tones: ['iron.shade'], layer: 0, tier: Standing, priority: Priority.Crowd, cap: 120,
    fade: 'none', trail: { name: 'bladeArc', spine: 'arc', tone: 'iron.shade', light: 'limewash' },
  },
  'smear-axe': {
    shape: 'none', count: 1, life: 0.3, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 1,
    sizeCurve: 'steady', tones: ['iron.shade'], layer: 0, tier: Standing, priority: Priority.Crowd, cap: 120,
    fade: 'none', trail: { name: 'cleaveArc', spine: 'arc', tone: 'iron.shade', light: 'iron' },
  },
  'smear-maul': {
    shape: 'none', count: 1, life: 0.34, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 1,
    sizeCurve: 'steady', tones: ['wood.shade'], layer: 0, tier: Standing, priority: Priority.Crowd, cap: 120,
    fade: 'none', trail: { name: 'crushArc', spine: 'arc', tone: 'wood.shade', light: 'bone' },
  },
  'smear-thrust': {
    shape: 'none', count: 1, life: 0.27, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 1,
    sizeCurve: 'steady', tones: ['iron.shade'], layer: 0, tier: Standing, priority: Priority.Crowd, cap: 120,
    fade: 'none', trail: { name: 'thrustLine', spine: 'line', tone: 'iron.shade', light: 'limewash' },
  },
  /** A heavy landing: a ground ring in four arcs that widens, thins and opens. */
  'shock-arc': {
    shape: 'none', count: 4, lean: 0, life: 0.3, motion: 'ease', speed: 0, spread: 0, even: true, align: 'spin',
    size: 15, sizeCurve: 'steady', tones: ['bone'], layer: 0, tier: Ground, priority: Priority.Crowd, cap: 120,
    fade: 'none', trail: { name: 'shockArc', spine: 'ring', tone: 'bone' },
  },
  /** Its upright partner: dust lifting in three uneven lobes. */
  'land-dust': {
    shape: 'puff', count: 3, lean: 1, life: [0.4, 0.5], motion: 'ease', travel: 'out', speed: [3, 7], spread: 2.6,
    direction: -Math.PI / 2, squash: 0.5, scatter: [4, 1], align: 'upright', size: [2.2, 3.2], sizeCurve: 'swell',
    start: 0.5, end: 1.3, uneven: true, tones: ['sand.shade', 'sand'], held: 3, layer: 1, tier: Standing,
    priority: Priority.Crowd, cap: 120, fade: 'alpha',
  },
  /** A clod a heavy blow throws: it bounces once and rests as a mark for a moment. */
  clod: {
    shape: 'rock', count: 1, lean: 0, life: [1.4, 1.7], motion: 'ballistic', speed: [55, 80], spread: 1.4,
    direction: -Math.PI / 2, gravity: 300, ground: 'bounce', settle: 'mark', spin: [-5, 5], align: 'spin',
    size: [1.3, 1.8], sizeCurve: 'steady', tones: ['soil'], toneB: 'soil.shade', held: 2, layer: 1, tier: Standing,
    priority: Priority.Crowd, cap: 60, fade: 'shrink',
  },
  // ---- A raider's blow on Odin's side (`foeBlow` in `crowd-blows.ts`); the caller gives the family's tones ----
  /** A claw or bite raking across the struck: a thin crescent drawn just in front of it. */
  'foe-claw': {
    shape: 'none', count: 1, life: 0.2, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 1,
    sizeCurve: 'steady', tones: ['rime'], layer: 2, tier: Standing, priority: Priority.Crowd, cap: 120,
    fade: 'none', trail: { name: 'clawArc', spine: 'arc', tone: 'rime' },
  },
  /** The hit on the struck: a flat star in the attacker's tone, larger than the chips. */
  'foe-hit-burst': {
    shape: 'burst', count: 1, life: 0.1, motion: 'ease', speed: 0, spread: 0, align: 'fixed', angle: [0, 1.2],
    size: 4.2, least: 10, sizeCurve: 'pop', end: 0.55, tones: ['rime'], held: 2, layer: 1, tier: Standing,
    priority: Priority.Crowd, cap: 120, fade: 'none',
  },
  /** Wedges flung on through the struck along the blow. */
  'foe-hit-wedge': {
    shape: 'shard', count: 4, lean: 2, life: 0.24, motion: 'ease', travel: 'out', speed: [7, 12], spread: 0.9,
    squash: 0.8, gravity: 3, align: 'velocity', size: [2, 3], least: 3, sizeCurve: 'pop', end: 0.3, tones: ['rime'],
    delay: 0.02, held: 2, layer: 2, tier: Standing, priority: Priority.Crowd, cap: 240, fade: 'shrink',
  },
  /** A brute's or a giant's smash: a short crack in the ground under the figures. */
  'foe-crack': {
    shape: 'crack', count: 1, lean: 1, life: [0.55, 0.7], motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 9,
    sizeCurve: 'emerge', tones: ['soil.shade'], toneB: 'bone', still: true, held: 2, layer: 1, tier: Ground,
    priority: Priority.Crowd, cap: 40, fade: 'shrink',
  },
  /** A shooter's loose: a small glint where the shot leaves it, so a volley is seen being loosed. */
  'foe-loose': {
    shape: 'burst', count: 1, life: 0.08, motion: 'ease', speed: 0, spread: 0, align: 'fixed', angle: [0, 1.2],
    size: 2.2, least: 6, sizeCurve: 'pop', end: 0.5, tones: ['limewash'], held: 2, layer: 2, tier: Standing,
    priority: Priority.Crowd, cap: 80, fade: 'none',
  },
  /** A spitter's glob breaking on the struck: faceted shards of rime thrown on and down. */
  'spit-splat': {
    shape: 'facet', count: 4, lean: 2, life: [0.24, 0.34], motion: 'ballistic', speed: [35, 60], spread: 2,
    direction: -Math.PI / 2, gravity: 240, spin: [-6, 6], angle: [0, 3.1], align: 'spin', size: [1, 1.5], least: 2.6,
    sizeCurve: 'shrink', tones: ['rime'], toneB: 'rime.shade', held: 2, layer: 2, tier: Standing,
    priority: Priority.Crowd, cap: 160, fade: 'shrink',
  },
  /** A skeleton archer's arrow: bone with a thick pale streak. */
  'bone-arrow': {
    shape: 'arrow', count: 1, life: 0.5, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 1.2, least: 12, sizeCurve: 'steady', tones: ['bone'], toneB: 'void', layer: 2, tier: Standing,
    lofted: true, priority: Priority.Blow, cap: 160, fade: 'none',
    trail: { name: 'boneStreak', spine: 'flight', tone: 'rime', span: [0.16, 0.03] },
    then: [{ recipe: 'shot-break', at: 1, inherit: 'flight' }],
  },
  /** A fire archer's arrow: a burning shaft with a short flame tail. */
  'fire-arrow': {
    shape: 'arrow', count: 1, life: 0.5, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 1.2, least: 12, sizeCurve: 'steady', tones: ['ash.shade'], toneB: 'lava', layer: 2, tier: Standing,
    lofted: true, priority: Priority.Blow, cap: 160, fade: 'none',
    trail: { name: 'runnerStreak', spine: 'flight', tone: 'fire.shade', light: 'lava', span: [0.3, 0.02] },
  },
  // ---- A hit seen in a crowd: a pale flash (rationed), a burst, a few wedges, then gone in a quarter second ----
  'hit-flash': {
    shape: 'burst', count: 1, life: 0.034, motion: 'ease', speed: 0, spread: 0, align: 'fixed', angle: [0, 1.2],
    size: 3.6, least: 8, sizeCurve: 'steady', tones: ['limewash'], held: 2, layer: 2, tier: Standing,
    priority: Priority.Crowd, cap: 60, fade: 'none',
  },
  'hit-burst': {
    shape: 'burst', count: 1, life: 0.1, motion: 'ease', speed: 0, spread: 0, align: 'fixed', angle: [0, 1.2],
    size: 4.6, least: 11, sizeCurve: 'pop', end: 0.55, tones: ['limewash'], delay: 0.017, held: 2, layer: 1, tier: Standing,
    priority: Priority.Crowd, cap: 120, fade: 'none',
  },
  'hit-wedge': {
    shape: 'shard', count: 4, lean: 2, life: 0.24, motion: 'ease', travel: 'out', speed: [7, 12], spread: 0.9,
    squash: 0.8, gravity: 3, align: 'velocity', size: [2.2, 3.2], least: 3, sizeCurve: 'pop', end: 0.3, tones: ['gilt', 'fire'],
    delay: 0.033, held: 2, layer: 2, tier: Standing, priority: Priority.Crowd, cap: 240, fade: 'shrink',
  },
  // ---- A monster of the thought ends (`thoughtDeath` in `swarm-effects.ts`) ----
  /** Faceted pieces of its void body with rime on their tops, flying off (a guardian's end; its remains are `thought-remains.ts`). */
  'death-piece': {
    shape: 'facet', count: 5, lean: 3, life: [0.24, 0.32], motion: 'ballistic', speed: [45, 70], spread: 2.4,
    direction: -Math.PI / 2, gravity: 220, spin: [-0.8, 0.8], angle: [0, 3.1], align: 'spin',
    size: [1.2, 1.7], sizeCurve: 'shrink', tones: ['rime'], toneB: 'void', held: 2, layer: 1,
    tier: Standing, priority: Priority.Moment, cap: 200, fade: 'shrink',
  },
  /** A monster of the crowd breaking: a few small pale flecks of its rime hopping off it, gone at once. */
  'death-fleck': {
    shape: 'diamond', count: 3, lean: 1, life: [0.18, 0.26], motion: 'ballistic', speed: [28, 46], spread: 2.2,
    direction: -Math.PI / 2, gravity: 200, spin: [-6, 6], angle: [0, 3.1], align: 'spin', size: [1.1, 1.5], aspect: 0.6,
    least: 2.5, sizeCurve: 'shrink', tones: ['rime', 'limewash'], held: 2, layer: 1, tier: Standing,
    priority: Priority.Crowd, cap: 160, fade: 'shrink',
  },
  /** A puff of rime rising off it and breaking up. */
  'death-puff': {
    shape: 'puff', count: 2, life: 0.4, motion: 'ease', travel: 'out', speed: [6, 10], spread: 1.4,
    direction: -Math.PI / 2, scatter: [3, 1], align: 'upright', size: [3.6, 4.6], uneven: true, sizeCurve: 'swell', start: 0.55,
    end: 1.15, tones: ['limewash', 'rime'], delay: 0.033, held: 3, layer: 0, tier: Standing,
    priority: Priority.Moment, cap: 120, fade: 'alpha',
  },
  // ---- A boss felled (`bossBreak` in `boss-strikes.ts`): its body breaks big and slow by its family; the caller gives the tones ----
  /** Large faceted pieces of its body thrown up off it, falling slowly, hopping once and lying a moment in their shade. */
  'boss-piece': {
    shape: 'facet', count: 9, lean: 5, life: [1.6, 2.1], motion: 'ballistic', speed: [45, 90], spread: 2.3,
    direction: -Math.PI / 2, scatter: [9, 10], gravity: 150, drag: 0.5, ground: 'bounce', settle: 'mark', spin: [-2.2, 2.2],
    angle: [0, 3.1], align: 'spin', size: [3, 5], least: 4, sizeCurve: 'steady', tones: ['rime'], toneB: 'void',
    stagger: 0.035, layer: 1, held: 2, tier: Standing, priority: Priority.Moment, cap: 60, pales: true, fade: 'shrink',
  },
  /** A crack running across its brow before it breaks: a dark wedge with a pale lip on the body. */
  'boss-crack': {
    shape: 'crack', count: 1, lean: 1, life: 0.55, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 16,
    sizeCurve: 'emerge', tones: ['void'], toneB: 'rime', still: true, held: 2, layer: 2, tier: Standing,
    priority: Priority.Moment, cap: 12, fade: 'shrink',
  },
  /** The frost's dead: bones tumbling out of the broken body, lying a moment where they land. */
  'boss-bone': {
    shape: 'iconBone', count: 4, lean: 2, life: [1.5, 1.9], motion: 'ballistic', speed: [40, 75], spread: 2,
    direction: -Math.PI / 2, scatter: [6, 8], gravity: 160, drag: 0.5, ground: 'bounce', settle: 'mark', spin: [-4, 4],
    angle: [0, 3.1], align: 'spin', size: 0.4, least: 8, sizeCurve: 'steady', tones: ['bone'], toneB: 'bone.shade',
    stagger: 0.05, layer: 1, held: 2, tier: Standing, priority: Priority.Moment, cap: 20, pales: true, fade: 'shrink',
  },
  /** The body sinking into a heavy cloud of its own stuff, rising slowly and thinning (rime, snow or ash). */
  'boss-cloud': {
    shape: 'puff', count: 5, lean: 3, life: [1.1, 1.5], motion: 'ease', travel: 'out', speed: [8, 16], spread: 1.6,
    direction: -Math.PI / 2, scatter: [12, 4], align: 'upright', size: [7, 10], uneven: true, sizeCurve: 'swell',
    start: 0.5, end: 1.35, tones: ['rime', 'rime.shade'], stagger: 0.06, held: 3, layer: 0, tier: Standing,
    priority: Priority.Moment, cap: 30, fade: 'alpha',
  },
  /** A fire boss collapsing: embers going up off it, cooling from flame to ash. */
  'boss-ember': {
    shape: 'dot', count: 14, lean: 6, life: [1, 1.6], motion: 'ease', travel: 'out', speed: [20, 42], spread: 1.1,
    direction: -Math.PI / 2, scatter: [12, 6], flow: [8, 0.08, 1.5], align: 'upright', size: [0.8, 1.2], least: 1.8,
    sizeCurve: 'blink', tones: ['glass', 'fire', 'ash'], steps: [0, 0.35, 0.8], stagger: 0.03, layer: 2, held: 3,
    tier: Standing, priority: Priority.Moment, cap: 60, fade: 'none',
  },
  /**
   * The remains of a fallen enemy (`thought-remains.ts`): its pieces fall from where its body broke to where they lie,
   * lie flat on the ground with a low patch of ash, and a while later lift and are pulled into Odin one after another,
   * shrinking as they near him, each landing with a tick. The caller places each piece and names its cut.
   */
  'remains-fall': {
    shape: 'facet', count: 1, life: 0.3, motion: 'ease', travel: 'out', speed: 0, spread: 0, spin: [-3, 3], angle: [0, 6.2],
    align: 'fixed', size: [1.2, 1.6], sizeCurve: 'steady', tones: ['rime'], toneB: 'rimeCrest', held: 2, layer: 1, tier: Standing,
    priority: Priority.Moment, cap: 240, fade: 'none',
  },
  'remains-shard': {
    shape: 'facet', count: 1, life: 20, motion: 'ease', speed: 0, spread: 0, align: 'fixed', angle: [0, 6.2],
    size: [1.2, 1.6], sizeCurve: 'steady', tones: ['rime'], toneB: 'rimeCrest', still: true, layer: 1, tier: Ground,
    priority: Priority.Work, cap: 200, fade: 'shrink',
  },
  'remains-patch': {
    shape: 'ashMark', count: 1, life: 20, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: [3.6, 4.6],
    sizeCurve: 'steady', tones: ['bone.shade'], toneB: 'rime', still: true, layer: 0, tier: Ground, priority: Priority.Work,
    cap: 60, fade: 'shrink',
  },
  'remains-pull': {
    shape: 'facet', count: 1, life: 0.5, motion: 'ease', travel: 'magnet', lift: 5, speed: 0, spread: 0, align: 'fixed',
    angle: [0, 6.2], size: [1.2, 1.6], least: 3, sizeCurve: 'magnet', tones: ['rime'], toneB: 'rimeCrest', layer: 2, held: 2,
    tier: Standing, priority: Priority.Crowd, cap: 240, fade: 'none',
  },
  /** A piece landing in Odin: two rime specks that part and are gone. */
  'remains-tick': {
    shape: 'speck', count: 2, lean: 1, life: 0.12, motion: 'ease', travel: 'out', speed: [3, 5], spread: 0.6,
    direction: -Math.PI / 2, even: true, align: 'upright', size: 0.6, sizeCurve: 'shrink', tones: ['rime', 'limewash'],
    layer: 2, held: 2, tier: Standing, priority: Priority.Crowd, cap: 80, fade: 'none',
  },
  /** Odin's level gained: gold leaves rising and swaying about him. */
  'level-leaf': {
    shape: 'lens', count: 5, life: [0.9, 1.2], motion: 'ease', travel: 'out', speed: [18, 26], spread: 0.8,
    direction: -Math.PI / 2, scatter: [8, 2], sway: [4, 9], align: 'fixed', angle: [-0.8, 0.8], spin: [-2, 2],
    size: 5, aspect: 0.66, sizeCurve: 'pop', end: 0.6, tones: ['gilt', 'gilt.shade'], stagger: 0.05, held: 3, layer: 2,
    tier: Standing, priority: Priority.Odin, cap: 20, fade: 'shrink',
  },
  /**
   * A tree child born out of a tree (`moveSprout` in `world-sprouts.ts`): gilt leaves rising from its feet as it
   * stands up, swaying, larger and fewer than a level's. Moment priority and a cap of their own, so many births never
   * take Odin's level leaves.
   */
  'birth-leaf': {
    shape: 'lens', count: 6, lean: 3, life: [0.95, 1.2], motion: 'ease', travel: 'out', speed: [24, 32], spread: 0.7,
    direction: -Math.PI / 2, scatter: [7, 2], sway: [4, 8], align: 'fixed', angle: [-0.8, 0.8], spin: [-2, 2],
    size: [4.6, 5.6], aspect: 0.62, sizeCurve: 'pop', end: 0.55, tones: ['gilt', 'gilt.shade'], stagger: 0.04, held: 3,
    layer: 2, tier: Standing, priority: Priority.Moment, cap: 36, fade: 'shrink',
  },
  /** Four tree children stand in a ring to merge: slips of gilt and limewash rise out of it (`sprout-merge.ts`). */
  'merge-rise': {
    shape: 'diamond', count: 18, lean: 8, life: [0.6, 0.85], motion: 'ease', travel: 'out', speed: [30, 46], spread: 0.18,
    direction: -Math.PI / 2, scatter: [12, 4], align: 'upright', size: [3, 4.4], aspect: 0.5, sizeCurve: 'pop', end: 0.3,
    tones: ['gilt', 'limewash', 'gilt.shade'], stagger: 0.03, held: 2, layer: 2, tier: Standing, priority: Priority.Moment,
    cap: 60, fade: 'shrink',
  },
  /** The merged one stands up: a flat ring of gilt spreading on the ground under it. */
  'merge-ring': {
    shape: 'kick', count: 10, life: [0.45, 0.55], motion: 'ease', travel: 'out', speed: [8, 11], spread: 0.2, even: true,
    ring: 8, squash: 0.5, align: 'upright', size: [2.6, 3.4], sizeCurve: 'swell', start: 0.6, end: 1.3,
    tones: ['gilt.shade'], toneB: 'gilt', layer: 0, held: 3, tier: Ground, priority: Priority.Moment, cap: 40, fade: 'alpha',
  },
  /** A building struck: two chips of its wall and a curl of dust. */
  'wall-chip': {
    shape: 'shard', count: 2, lean: 1, life: 0.24, motion: 'ballistic', speed: [40, 70], spread: 1.6,
    direction: -Math.PI / 2, gravity: 340, spin: [-6, 6], align: 'spin', size: [1.6, 2.2], sizeCurve: 'steady',
    tones: ['wood', 'wood.shade'], held: 2, layer: 1, tier: Standing, priority: Priority.Blow, cap: 80, fade: 'shrink',
  },
  'wall-dust': {
    shape: 'puff', count: 1, life: 0.4, motion: 'ease', travel: 'out', speed: [4, 6], spread: 0.6,
    direction: -Math.PI / 2, align: 'upright', size: 3, sizeCurve: 'swell', start: 0.5, end: 1.2, uneven: true,
    tones: ['sand'], held: 3, layer: 0, tier: Standing, priority: Priority.Blow, cap: 60, fade: 'alpha',
  },
  /** A place purified: slips of gold fountaining up over Odin and tumbling down. */
  reward: {
    shape: 'shard', shapes: ['shard', 'diamond'], count: 28, lean: 28, life: [0.5, 0.67], motion: 'ballistic',
    speed: [120, 190], spread: 1.05, direction: -Math.PI / 2, gravity: 420, spin: [-6, 6], align: 'spin',
    size: [2.2, 3.4], sizeCurve: 'pop', end: 0.5, tones: ['gilt', 'gilt.shade', 'bronze'], stagger: 0.006, held: 2,
    layer: 2, tier: Overhead, priority: Priority.Odin, cap: 60, fade: 'shrink',
  },
  // ---- Work: felling, mining, building (`harvest-debris.ts`, `world-trees.ts`) ----
  /** Faceted chips off a struck stone: lit face and shaded underside, arcing to the ground and hopping once. */
  'stone-chip': {
    shape: 'facet', count: 4, life: [0.56, 0.72], motion: 'ballistic', speed: [45, 75], spread: 1.1,
    direction: -Math.PI / 2, gravity: 330, ground: 'bounce', spin: [-6, 6], angle: [0, 3.1], align: 'spin',
    size: [0.67, 1.29], sizeCurve: 'steady', tones: ['stone'], toneB: 'stone.shade', layer: 1, held: 2, tier: Standing,
    priority: Priority.Work, cap: 120, fade: 'alpha',
  },
  /** Splinters off a chopped trunk. */
  splinter: {
    shape: 'splinter', count: 3, life: 0.34, motion: 'ease', travel: 'out', speed: [3, 6.4], spread: 0.5,
    squash: 0.4, rise: -1.5, align: 'spin', angle: [-0.4, 0.4], size: 1, sizeCurve: 'steady',
    tones: ['glass.shade', 'wood'], layer: 1, held: 2, tier: Standing, priority: Priority.Work, cap: 60, fade: 'alpha',
  },
  /** A loose leaf: shaken from a crown by an axe or caught by a gust, it curls down to the ground. */
  'shed-leaf': {
    shape: 'fallenLeaf', count: 1, life: [1.23, 1.66], motion: 'flutter', speed: [8, 25], spread: 0,
    align: 'spin', size: [0.68, 1.08], sizeCurve: 'blink', tones: ['pine'], toneB: 'pine.shade', layer: 1,
    held: 3, tier: Standing, priority: Priority.Ambient, cap: 80, fade: 'none',
  },
  /** The earth the making closes over (`world-trees.ts`). */
  'work-dust': {
    shape: 'puff', count: 1, life: 0.52, motion: 'ease', travel: 'out', speed: [2, 4.5], spread: 0.3,
    direction: Math.PI, rise: -4.4, align: 'upright', size: 7, uneven: true, sizeCurve: 'swell', start: 0.36, end: 1.06,
    tones: ['wild.shade'], layer: 0, held: 3, tier: Standing, priority: Priority.Work, cap: 60, fade: 'alpha',
  },
  /**
   * What a mallet or a shovel knocks loose at its contact (`constructionDust` in `harvest-debris.ts`): a few small
   * pieces of the material worked, flung a little and dropping to the ground, lit face over shade. The caller names
   * the cut and its tones: splinters for timber, chips for stone, flecks of earth for a road.
   */
  'work-chip': {
    shape: 'splinter', count: 2, lean: 1, life: [0.3, 0.38], motion: 'ballistic', speed: [26, 40], spread: 0.9,
    direction: -Math.PI / 2, gravity: 240, ground: 'land', spin: [-5, 5], align: 'spin', size: [0.9, 1.25],
    sizeCurve: 'steady', tones: ['wood'], toneB: 'wood.shade', layer: 1, held: 3, tier: Standing,
    priority: Priority.Work, cap: 48, fade: 'shrink',
  },
  /** A short low puff where the tool met the wall or the ground: small, flat, two tones, gone in a third of a second. */
  'work-puff': {
    shape: 'kick', count: 1, life: 0.32, motion: 'ease', travel: 'out', speed: [2, 3.5], spread: 0.4, squash: 0.5,
    rise: -1.2, align: 'upright', size: 2.8, uneven: true, sizeCurve: 'swell', start: 0.55, end: 1.15,
    tones: ['bone.shade'], toneB: 'bone', layer: 0, held: 3, tier: Standing, priority: Priority.Work, cap: 16,
    fade: 'alpha',
  },
  /** The dust where a felled tree meets the ground. */
  'fell-dust': {
    shape: 'puff', count: 4, life: 0.75, motion: 'ease', travel: 'out', speed: [5, 9], spread: 0.6, even: true,
    squash: 0.4, scatter: [6, 1], align: 'upright', size: [2.2, 3.2], uneven: true, sizeCurve: 'swell', start: 0.5, end: 1.7,
    tones: ['sand.shade'], layer: 0, held: 3, tier: Standing, priority: Priority.Work, cap: 64, fade: 'alpha',
  },
  // ---- Resources acquired (`resource-magnet.ts`): the inventory's own icons, in their material's two tones ----
  /**
   * A resource drawn in like iron to a magnet: its icon lifts where it lay, hangs a beat, then is pulled along a
   * slight curve faster and faster and shrinks into whoever takes it. The caller sets its icon, tones, way and arc.
   */
  'magnet-pull': {
    shape: 'iconRock', count: 1, life: 0.62, motion: 'ease', travel: 'magnet', lift: 9, speed: 0, spread: 0,
    align: 'upright', size: 0.46, least: 12, sizeCurve: 'magnet', tones: ['stone'], toneB: 'stone.shade', layer: 2,
    held: 2, tier: Standing, priority: Priority.Odin, cap: 120, fade: 'none',
  },
  /** Where a piece lands, in Odin, a builder's hands or a store: two flecks of its material that hop apart. */
  'magnet-fleck': {
    shape: 'fleck', count: 2, lean: 1, life: 0.2, motion: 'ease', travel: 'out', speed: [4, 6], spread: 0.5, even: true,
    squash: 0.6, rise: -2, align: 'spin', size: 1.1, sizeCurve: 'shrink', tones: ['stone'], layer: 2, held: 2,
    tier: Standing, priority: Priority.Odin, cap: 60, fade: 'none',
  },
  /** A tree child's one put in at a store: its icon pops up off the door and is gone. */
  'store-pop': {
    shape: 'iconRock', count: 1, life: 0.5, motion: 'ease', travel: 'out', speed: 7, spread: 0, direction: -Math.PI / 2,
    align: 'upright', size: 0.36, least: 10, sizeCurve: 'pop', end: 0.45, tones: ['stone'], toneB: 'stone.shade',
    layer: 2, held: 2, tier: Standing, priority: Priority.Work, cap: 40, fade: 'shrink',
  },
  // ---- Fire and smoke (`hearth-fire.ts`, `building-damage.ts`) ----
  /** A thin uneven wisp rising from a hearth, leaning with the wind; `scale` sizes it to its fire. */
  'hearth-smoke': {
    shape: 'wisp', count: 1, life: 3.8, motion: 'ease', travel: 'linear', speed: 48, spread: 0,
    direction: -Math.PI / 2, offset: 10, sway: [5, 6, 1], drift: 9, wind: 13, flow: [6, 0.05, 0.6], align: 'upright', size: 1,
    sizeCurve: 'swell', start: 0.45, end: 1.68, tones: ['ash@160', 'shingle@160'], layer: 0, held: 4, tier: Standing,
    priority: Priority.Ambient, cap: 120, fade: 'wisp',
  },
  /** Embers going up from a fire: small round sparks that cool from flame to ash. */
  ember: {
    shape: 'dot', count: 1, life: [0.9, 1.4], motion: 'ease', travel: 'out', speed: [16, 26], spread: 0.5,
    direction: -Math.PI / 2, scatter: [2.5, 0.5], flow: [6, 0.08, 1.5], wind: 10, align: 'upright', size: [0.5, 0.8],
    sizeCurve: 'blink', tones: ['glass', 'fire', 'ash'], steps: [0, 0.35, 0.8], layer: 2, held: 3, tier: Standing,
    priority: Priority.Ambient, cap: 80, fade: 'none',
  },
  /** Smoke from a burning roof. */
  'ruin-smoke': {
    shape: 'puff', count: 1, life: 4.5, motion: 'ease', travel: 'linear', speed: 20, spread: 0,
    direction: -Math.PI / 2, drift: 7, align: 'upright', size: 2.8, uneven: true, sizeCurve: 'swell', start: 0.7, end: 2.2,
    tones: ['ash@60'], layer: 0, held: 4, tier: Standing, priority: Priority.Ambient, cap: 90, fade: 'wisp',
  },
  // ---- The world ----
  /** Muspell's step of the campaign (`step-sky.ts`): a flake of ash coming down on the wind, turning as it falls. */
  'ash-fall': {
    shape: 'lens', count: 1, life: [7, 10], motion: 'ease', travel: 'linear', speed: 13, spread: 0.2,
    direction: Math.PI / 2, sway: [12, 7], wind: 34, angle: 0, align: 'upright', size: 3.6, aspect: 0.6,
    sizeCurve: 'blink', tones: ['ash', 'ash.shade'], layer: 1, held: 3, tier: Standing, priority: Priority.Ambient,
    cap: 150, fade: 'none', skipWithReducedMotion: true,
  },
  /** An ember of Muspell drifting up off the burnt land, cooling from flame to ash. */
  'ash-ember': {
    shape: 'dot', count: 1, life: [2.6, 4], motion: 'ease', travel: 'out', speed: [8, 14], spread: 0.6,
    direction: -Math.PI / 2, scatter: [6, 2], flow: [8, 0.06, 1.2], wind: 26, align: 'upright', size: [0.8, 1.2],
    sizeCurve: 'blink', tones: ['glass', 'fire', 'ash'], steps: [0, 0.35, 0.8], layer: 2, held: 3, tier: Standing,
    priority: Priority.Ambient, cap: 70, fade: 'none', skipWithReducedMotion: true,
  },
  /** A golden leaf of the World Tree coming down past the trunk, swinging as a leaf does. */
  'gold-leaf': {
    shape: 'lens', count: 1, life: [26, 36], motion: 'ease', travel: 'linear', speed: 1, spread: 0,
    direction: Math.PI / 2, sway: [26, 9], wind: 40, angle: 0, align: 'upright', size: 14, aspect: 0.64,
    sizeCurve: 'blink', tones: ['gilt'], layer: 1, held: 4, tier: Standing, priority: Priority.Ambient, cap: 24,
    fade: 'none',
  },
  // ---- Feet on the ground (`footfall-dust.ts`): the crowd's cheapest effect, the lowest priority but ambient ----
  /** A footfall's dust: a low flat kick in two tones under the units, thrown back from the way it goes. */
  'step-dust': {
    shape: 'kick', count: 1, life: [0.28, 0.36], motion: 'ease', travel: 'out', speed: [1.5, 3], spread: 0.5, squash: 0.45,
    rise: -1.5, align: 'upright', size: [1.6, 2.1], uneven: true, sizeCurve: 'swell', start: 0.55, end: 1.45,
    tones: ['bone.shade'], toneB: 'bone', layer: 0, held: 3, tier: Ground, priority: Priority.Ambient, cap: 320,
    fade: 'alpha',
  },
  /** Snow, ash or a splash a foot throws: two round flecks that hop and are gone. */
  'step-fleck': {
    shape: 'dot', count: 2, lean: 1, life: [0.2, 0.28], motion: 'ease', travel: 'out', speed: [2.5, 4.5], spread: 1.2,
    direction: -Math.PI / 2, squash: 0.6, rise: -1.6, gravity: 5, align: 'upright', size: [0.4, 0.6], sizeCurve: 'shrink',
    tones: ['snow', 'snow.shade'], layer: 1, held: 3, tier: Ground, priority: Priority.Ambient, cap: 120, fade: 'none',
  },
  /**
   * Something meeting the ground (`groundThump` in `footfall-dust.ts`): a load put down, a boss's strike landing. A low flat kick out to both sides in two tones of the ground's dust; the caller gives the ground's tones.
   */
  'land-kick': {
    shape: 'kick', count: 2, lean: 1, life: [0.26, 0.34], motion: 'ease', travel: 'out', speed: [2.5, 4], spread: 0.3,
    even: true, offset: 2.5, squash: 0.45, rise: -1, align: 'upright', size: [1.7, 2.2], uneven: true, sizeCurve: 'swell', start: 0.6,
    end: 1.4, tones: ['bone.shade'], toneB: 'bone', layer: 0, held: 3, tier: Ground, priority: Priority.Work, cap: 60,
    fade: 'alpha',
  },
  // ---- A building finished or razed (`building-moments.ts`) ----
  /**
   * The dust a finished building's last stroke knocks out of it (the user, 2026-12-01: "The building's dust cloud should
   * be bigger and fewer in number, and should cover the building slightly"): a few big uneven puffs that billow up off
   * its foot in front of it, veil its lower half for a moment, then thin in flat steps and drift away. Sizes are for a
   * building one tile across; the caller scales them by its size. `finish-cloud-under` is the shade beneath each.
   */
  'finish-cloud': {
    shape: 'puff', count: 1, life: [0.74, 0.86], motion: 'ease', travel: 'out', speed: [10, 15], spread: 0.3,
    direction: -Math.PI / 2, drift: 5, wind: 8, align: 'upright', size: [10, 12.5], aspect: 1.2, uneven: true, sizeCurve: 'swell',
    start: 0.42, end: 1.3, tones: ['bone@235'], layer: 1, held: 3, tier: Standing, priority: Priority.Moment, cap: 40,
    fade: 'alpha',
  },
  'finish-cloud-under': {
    shape: 'puff', count: 1, life: [0.78, 0.9], motion: 'ease', travel: 'out', speed: [9, 13], spread: 0.3,
    direction: -Math.PI / 2, drift: 5, wind: 8, align: 'upright', size: [10.5, 13], aspect: 1.2, uneven: true, sizeCurve: 'swell',
    start: 0.45, end: 1.32, tones: ['bone.shade@235'], delay: 0.03, layer: 0, held: 3, tier: Standing,
    priority: Priority.Moment, cap: 40, fade: 'alpha',
  },
  /**
   * A small cloud at a tree child's feet (`smallCloud` in `footfall-dust.ts`): a newborn coming out of its tree, a merged
   * one standing up. The building's cloud made small: a puff of the ground's dust no taller than a tree child, rising a
   * little and thinning on threes; the caller gives the tones and scales it. `small-cloud-under` is the shade beneath.
   */
  'small-cloud': {
    shape: 'puff', count: 1, life: [0.56, 0.68], motion: 'ease', travel: 'out', speed: [6, 10], spread: 0.35,
    direction: -Math.PI / 2, drift: 2, wind: 4, align: 'upright', size: [3.8, 4.8], aspect: 1.25, uneven: true, sizeCurve: 'swell',
    start: 0.45, end: 1.25, tones: ['bone@230'], layer: 1, held: 3, tier: Standing, priority: Priority.Moment, cap: 24,
    fade: 'alpha',
  },
  'small-cloud-under': {
    shape: 'puff', count: 1, life: [0.6, 0.72], motion: 'ease', travel: 'out', speed: [5.5, 9], spread: 0.35,
    direction: -Math.PI / 2, drift: 2, wind: 4, align: 'upright', size: [4.1, 5.2], aspect: 1.25, uneven: true, sizeCurve: 'swell',
    start: 0.48, end: 1.27, tones: ['bone.shade@230'], delay: 0.03, layer: 0, held: 3, tier: Standing,
    priority: Priority.Moment, cap: 24, fade: 'alpha',
  },
  /** A few chips of what it is built of thrown up off its walls and roof, landing round its foot. */
  'finish-chip': {
    shape: 'splinter', count: 3, lean: 2, life: [0.5, 0.62], motion: 'ballistic', speed: [70, 110], spread: 1.7,
    direction: -Math.PI / 2, gravity: 340, ground: 'land', scatter: [7, 3], spin: [-7, 7], align: 'spin', size: [1.6, 2.2],
    sizeCurve: 'steady', tones: ['wood', 'wood.shade'], layer: 2, held: 2, tier: Standing, priority: Priority.Moment,
    cap: 48, stagger: 0.02, fade: 'shrink',
  },
  /** Straw or turf shaken off a roof as the last stroke lands, curling down. The caller gives the roofing's tones. */
  'finish-straw': {
    shape: 'fallenLeaf', count: 1, life: [0.8, 1], motion: 'flutter', speed: [6, 16], spread: 0, align: 'spin',
    size: [0.5, 0.75], sizeCurve: 'blink', tones: ['thatch'], toneB: 'thatch.shade', layer: 2, held: 3, tier: Standing,
    priority: Priority.Moment, cap: 16, fade: 'none',
  },
  /** A tree child struck down: a little two-tone puff and specks (`sproutGone`). */
  'sprout-gone': {
    shape: 'puff', count: 2, life: 0.4, motion: 'ease', travel: 'out', speed: [3, 6], spread: 2.4,
    direction: -Math.PI / 2, align: 'upright', size: [3, 4.2], sizeCurve: 'pop', end: 1.3,
    tones: ['linen', 'linen.shade'], layer: 1, held: 2, tier: Standing, priority: Priority.Crowd, cap: 80, fade: 'alpha',
  },
  'sprout-gone-speck': {
    shape: 'speck', count: 3, life: 0.35, motion: 'ease', travel: 'out', speed: [7, 11], spread: 3, even: true,
    squash: 0.7, rise: -3, align: 'upright', size: 0.8, sizeCurve: 'shrink', tones: ['linen'], layer: 2,
    held: 2, tier: Standing, priority: Priority.Crowd, cap: 80, fade: 'none',
  },
  // ---- A tree child taken up to Valhalla (`valhalla-rise.ts`; the user, 2026-12-05) ----
  /** Its soul: a pale flat figure lifting off where it fell, rising straight up, thinning in steps and narrowing away. */
  'valhalla-soul': {
    shape: 'soul', count: 1, life: [1.2, 1.25], motion: 'ease', travel: 'linear', speed: 40, spread: 0,
    direction: -Math.PI / 2, angle: -Math.PI / 2, align: 'fixed', size: 1.15, least: 10, sizeCurve: 'shrink',
    tones: ['limewash.shade'], toneB: 'limewash', layer: 2, held: 2, tier: Standing, priority: Priority.Moment, cap: 40,
    fade: 'alpha',
  },
  /** A short pale streak under the soul at lift-off. */
  'valhalla-streak': {
    shape: 'lens', count: 1, life: 0.22, motion: 'ease', travel: 'out', speed: 8, spread: 0, direction: -Math.PI / 2,
    angle: -Math.PI / 2, align: 'fixed', size: 10, aspect: 0.2, least: 6, sizeCurve: 'shrink', tones: ['limewash'],
    layer: 1, held: 2, tier: Standing, priority: Priority.Moment, cap: 30, fade: 'none',
  },
  /** Gilt motes spiralling up beside the soul. */
  'valhalla-mote': {
    shape: 'lens', count: 3, lean: 2, life: [1, 1.25], motion: 'ease', travel: 'out', speed: [34, 46], spread: 0.35,
    direction: -Math.PI / 2, scatter: [6, 1], sway: [5, 11], align: 'fixed', angle: [-0.8, 0.8], spin: [-3, 3],
    size: 3.4, aspect: 0.62, sizeCurve: 'pop', end: 0.4, tones: ['gilt', 'gilt.shade'], stagger: 0.08, held: 3,
    layer: 2, tier: Standing, priority: Priority.Moment, cap: 48, fade: 'shrink',
  },
  /** The body giving way: its pale figure tipping over and shrinking into the ground in a few drawings. */
  'valhalla-slump': {
    shape: 'soul', count: 1, life: 0.3, motion: 'ease', travel: 'out', speed: 4, spread: 0, direction: Math.PI / 2,
    angle: -Math.PI / 2, align: 'fixed', spin: [3.6, 4], size: 1.05, least: 9, sizeCurve: 'shrink',
    tones: ['linen.shade'], toneB: 'linen', layer: 1, held: 2, tier: Standing, priority: Priority.Crowd, cap: 40,
    fade: 'none',
  },
  /** The body gives way into leaves, green and gilt, curling down where it stood: it was a tree's child. */
  'valhalla-leaf': {
    shape: 'fallenLeaf', count: 4, lean: 2, life: [0.9, 1.2], motion: 'flutter', speed: [14, 28], spread: 0,
    scatter: [7, 5], align: 'spin', size: [0.7, 0.95], sizeCurve: 'blink', tones: ['folkGreen', 'gilt'],
    toneB: 'folkGreen.shade', layer: 1, held: 3, tier: Standing, priority: Priority.Crowd, cap: 80, fade: 'none',
  },
  /** A valkyrie's feather drifting down where the soul rose, lying a moment and sinking away. */
  'valhalla-feather': {
    shape: 'feather', count: 1, life: [2, 2.2], motion: 'flutter', speed: [26, 30], spread: 0, align: 'spin',
    size: 1.25, least: 6, sizeCurve: 'blink', tones: ['limewash'], toneB: 'bone.shade', layer: 1, held: 3,
    tier: Standing, priority: Priority.Moment, cap: 12, fade: 'none',
  },
  // ---- Merged tree children's skills (`kind-skill-fx.ts`, `kind-skills.ts`; the experiment `kindUpgrades`) ----
  /** A charge's or a glide's lance: one thick flat sliver along the whole way it went, broken as it ends. */
  'skill-lance': {
    shape: 'none', count: 1, life: 0.3, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 1,
    sizeCurve: 'steady', tones: ['iron.shade'], layer: 0, tier: Standing, priority: Priority.Moment, cap: 40,
    fade: 'none', trail: { name: 'skillLance', spine: 'line', tone: 'iron', light: 'limewash' },
  },
  /** A tongue of the fire runner's wall: a flat two-tone flame standing up off the ground and shrinking away. */
  'skill-flame': {
    shape: 'teardrop', count: 1, lean: 1, life: [0.42, 0.56], motion: 'ease', travel: 'out', speed: [5, 9], spread: 0.4,
    direction: -Math.PI / 2, scatter: [3, 1], angle: Math.PI / 2, align: 'fixed', size: [4.2, 5.4], least: 9,
    sizeCurve: 'pop', end: 0.3, tones: ['fire', 'fire.shade'], toneB: 'fire.shade', layer: 1, held: 2, tier: Standing,
    priority: Priority.Moment, cap: 160, pales: true, fade: 'shrink',
  },
  /** A tongue of an ice mage's runner: the same flat tongue in rime (`kind-varieties.ts`). */
  'skill-frost': {
    shape: 'teardrop', count: 1, lean: 1, life: [0.42, 0.56], motion: 'ease', travel: 'out', speed: [5, 9], spread: 0.4,
    direction: -Math.PI / 2, scatter: [3, 1], angle: Math.PI / 2, align: 'fixed', size: [4.2, 5.4], least: 9,
    sizeCurve: 'pop', end: 0.3, tones: ['rime', 'rimeCrest'], toneB: 'rimeCrest', layer: 1, held: 2, tier: Standing,
    priority: Priority.Moment, cap: 160, pales: true, fade: 'shrink',
  },
  // The runner (`kind-skill-fx.ts`; the user, 2026-12-03: "just shoot a projectile with a trail, and as that projectile
  // passes, fire blazes up along its path (ice the same)"): a low fast shot skimming the ground with a long tail, and
  // behind its head the ground blazes up, tongue after tongue, or ice juts up and shatters.
  /** A fire runner's head: a small fireball flying flat and low, its tail long behind it. */
  'runner-fire': {
    shape: 'fireball', count: 1, life: 0.6, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 1.9, least: 8, sizeCurve: 'steady', tones: ['fire.shade'], toneB: 'lava', layerTones: ['glass'],
    layer: 2, tier: Standing, priority: Priority.Moment, cap: 24, pales: true, fade: 'none',
    trail: { name: 'runnerTail', spine: 'flight', tone: 'fire.shade', light: 'lava', span: [1, 0] },
    then: [
      { recipe: 'fireball-break', at: 1, inherit: 'flight' },
      { recipe: 'fire-pop', at: 0.999 },
    ],
  },
  /** The ground blazing up where the fire runner's head has passed: tongues rising, standing a moment and dying down. */
  'runner-blaze': {
    shape: 'tongue', count: 2, lean: 1, life: [0.5, 0.7], motion: 'ease', travel: 'out', speed: [2, 4], spread: 0.3,
    direction: -Math.PI / 2, scatter: [5, 1.5], align: 'upright', size: [8.5, 11.5], aspect: 1.1, least: 9,
    sizeCurve: 'emerge', tones: ['fire', 'lava'], toneB: 'glass', stagger: 0.04, layer: 1, held: 2, tier: Standing,
    priority: Priority.Moment, cap: 120, pales: true, fade: 'shrink',
  },
  /** The fire runner's end: where its head stops the fire spills out over the ground, tall tongues popping up and down. */
  'runner-spread': {
    shape: 'tongue', count: 2, lean: 1, life: [0.42, 0.6], motion: 'ease', travel: 'out', speed: [4, 9], spread: 0.35,
    direction: -Math.PI / 2, scatter: [3, 1], align: 'upright', size: [11, 15], aspect: 1.45, least: 10, uneven: true,
    sizeCurve: 'pop', end: 0.25, tones: ['fire.shade', 'fire', 'lava'], toneB: 'glass', stagger: 0.03, layer: 1, held: 2,
    tier: Standing, priority: Priority.Moment, cap: 90, pales: true, fade: 'shrink', skipWithReducedMotion: true,
  },
  /** An ice runner's head: a long shard flying flat and low, its pale streak long behind it. */
  'runner-ice': {
    shape: 'icicle', count: 1, life: 0.6, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 4.6, least: 12, sizeCurve: 'steady', tones: ['rimeCrest.shade'], toneB: 'rime', layerTones: ['limewash'],
    layer: 2, tier: Standing, priority: Priority.Moment, cap: 24, pales: true, fade: 'none',
    trail: { name: 'runnerStreak', spine: 'flight', tone: 'rime', light: 'limewash', span: [1, 0] },
    then: [{ recipe: 'icicle-shatter', at: 0.999 }],
  },
  /** Ice jutting up where the ice runner's head has passed: a cluster of spikes, standing a moment, then shattering. */
  'runner-spike': {
    shape: 'iceSpike', count: 1, lean: 1, life: [0.55, 0.7], motion: 'ease', speed: 0, spread: 0, scatter: [3, 1],
    align: 'upright', size: [10, 13], least: 10, sizeCurve: 'emerge', tones: ['rimeCrest'], toneB: 'rime', layer: 1,
    held: 2, tier: Standing, priority: Priority.Moment, cap: 80, pales: true, fade: 'shrink',
    then: [{ recipe: 'spike-shatter', at: 0.8 }],
  },
  /** A spike breaking: a few pale shards hopping off it and gone. */
  'spike-shatter': {
    shape: 'shard', count: 3, lean: 1, life: [0.22, 0.3], motion: 'ballistic', speed: [16, 30], spread: 2.2,
    direction: -Math.PI / 2, gravity: 220, ground: 'land', spin: [-7, 7], align: 'spin', size: [1, 1.5], least: 2.5,
    sizeCurve: 'steady', tones: ['rime', 'limewash'], lift: 4, layer: 2, held: 2, tier: Standing, priority: Priority.Crowd,
    cap: 120, fade: 'shrink',
  },
  /** An arrow of the storm, or the pinning shot, standing in the ground where it fell, until it shrinks away. */
  'skill-stuck': {
    shape: 'arrow', count: 1, life: 2.4, motion: 'ease', speed: 0, spread: 0, angle: 1.2, align: 'fixed', size: 1.1,
    least: 9, sizeCurve: 'steady', tones: ['beam'], toneB: 'iron.shade', lift: 4, layer: 1, held: 4, tier: Standing,
    priority: Priority.Moment, cap: 120, fade: 'shrink',
  },
  /** Thor's hammer: one thick flat wedge of a bolt falling on its mark, a dark rim round a gilt body and a pale core,
   * two tree children tall in the world, held two drawings. */
  'skill-bolt': {
    shape: 'bolt', count: 1, life: 0.17, motion: 'ease', speed: 0, spread: 0, angle: Math.PI / 2, align: 'fixed',
    size: 12, least: 22, sizeCurve: 'steady', tones: ['slate.shade'], toneB: 'gilt', layerTones: ['limewash'], lift: 12,
    layer: 2, held: 2, tier: Standing, priority: Priority.Moment, cap: 8, fade: 'none',
  },
  /** Chain lightning: one angular snap a leap, there for two drawings and gone (the caller sets its length and keeps
   * its width). */
  'chain-crisp': {
    shape: 'boltCrisp', count: 1, life: 0.067, motion: 'ease', speed: 0, spread: 0, align: 'fixed', size: 20,
    sizeCurve: 'steady', tones: ['gilt'], toneB: 'limewash', lift: 9, layer: 2, held: 2,
    tier: Standing, priority: Priority.Blow, cap: 120, fade: 'none',
  },
  /** A small flash where the lightning strikes a body. */
  'chain-flash': {
    shape: 'burst', count: 1, life: 0.067, motion: 'ease', speed: 0, spread: 0, align: 'fixed', angle: [0, 1.2], size: 4,
    least: 8, sizeCurve: 'steady', tones: ['limewash'], toneB: 'gilt', lift: 9, layer: 2, held: 2, tier: Standing,
    priority: Priority.Blow, cap: 60, fade: 'none',
  },
  /** A raven's feather flung like an arrow, with a short pale streak. */
  'raven-feather': {
    shape: 'feather', count: 1, life: 0.3, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 1.3, least: 6, sizeCurve: 'steady', tones: ['void'], toneB: 'rime', layer: 2, tier: Standing, lofted: true,
    priority: Priority.Blow, cap: 24, fade: 'none',
    trail: { name: 'arrowStreak', spine: 'flight', tone: 'bone', span: [0.12, 0.03] },
  },
  /** A rune stone of Odin's by his camp (the caller names its rune), drawn again every second. */
  'rune-stone': {
    // Each stone lives well past the next one's birth and outranks the work and the crowd, so it never blinks out when
    // the pool is busy or the cap is reached (the user, 2026-12-02: "the runes feel like they are twinkling").
    shape: 'runeUruz', count: 1, life: 2.4, motion: 'ease', speed: 0, spread: 0, align: 'fixed', size: 1.2, least: 8,
    sizeCurve: 'steady', tones: ['stone'], toneB: 'stone.shade', layerTones: ['void'], layer: 1, tier: Standing,
    priority: Priority.Moment, cap: 24, fade: 'none',
  },
  /** The scorch a bolt leaves on the ground, a few seconds. */
  'skill-scorch': {
    shape: 'ashMark', count: 1, life: 3, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 2.2, aspect: 1.6,
    sizeCurve: 'steady', tones: ['ash.shade'], layer: 0, held: 4, tier: Ground, priority: Priority.Moment, cap: 8, fade: 'shrink',
  },
  // ---- A giant's cry (`giant-cry-look.ts`): its wave running out over the ground and the wind it drives ----
  /** A broken arc of the cry's wave: slivers laid across their way, running out at the wave's pace, thinning on twos. */
  'cry-wave': {
    shape: 'none', count: 4, lean: 4, life: 0.43, motion: 'ease', travel: 'linear', speed: 0, spread: 0, even: true,
    align: 'spin', size: 270, sizeCurve: 'steady', tones: ['limewash'], layer: 1, held: 2, tier: Ground,
    priority: Priority.Moment, cap: 40, fade: 'none', trail: { name: 'cryArc', spine: 'ring', tone: 'rimeCrest.shade', light: 'limewash' },
  },
  /** The wind of the cry: thin tapered streaks flying out along the ground ahead of the wave's arcs. */
  'cry-wisp': {
    shape: 'lens', count: 11, lean: 5, life: [0.36, 0.46], motion: 'ease', travel: 'linear', speed: [270, 330], spread: 0.3,
    even: true, ring: 30, squash: 0.5, align: 'velocity', size: [13, 19], aspect: 0.16, thin: 0.3, sizeCurve: 'shrink',
    tones: ['limewash@200'], toneB: 'rimeCrest.shade@190', layer: 1, held: 2, tier: Ground, priority: Priority.Moment,
    cap: 90, fade: 'none',
  },
  // ---- A run (`run-dust.ts`): the ground's dust kicked back in a low cloud, and flat wisps along the ground ----
  /** A runner's footfall: a low uneven puff of the ground's dust thrown back, billowing and thinning on threes. */
  'run-cloud': {
    shape: 'puff', count: 2, lean: 1, life: [0.42, 0.55], motion: 'ease', travel: 'out', speed: [6, 10], spread: 0.5,
    squash: 0.45, scatter: [1.5, 0.6], rise: -3, drift: 2, wind: 3, align: 'upright', size: [2.3, 3], aspect: 1.2,
    uneven: true, sizeCurve: 'swell', start: 0.45, end: 1.4, tones: ['bone'], stagger: 0.05, layer: 1, held: 3, tier: Ground,
    priority: Priority.Crowd, cap: 260, fade: 'alpha',
  },
  'run-cloud-under': {
    shape: 'puff', count: 2, lean: 1, life: [0.46, 0.6], motion: 'ease', travel: 'out', speed: [5, 9], spread: 0.5,
    squash: 0.45, scatter: [1.5, 0.6], rise: -2, drift: 2, wind: 3, align: 'upright', size: [2.6, 3.3], aspect: 1.2,
    uneven: true, sizeCurve: 'swell', start: 0.48, end: 1.42, tones: ['bone.shade'], stagger: 0.05, layer: 0, held: 3, tier: Ground,
    priority: Priority.Crowd, cap: 260, fade: 'alpha',
  },
  /** Speed wisps lying along the ground behind a runner: thin tapered slivers drawn back along its way. */
  'run-wisp': {
    shape: 'lens', count: 2, lean: 1, life: [0.22, 0.3], motion: 'ease', travel: 'out', speed: [8, 13], spread: 0.1,
    squash: 0.5, scatter: [0.6, 2.4], align: 'velocity', size: [11, 15], aspect: 0.32, thin: 0.2, sizeCurve: 'shrink',
    tones: ['bone'], toneB: 'bone.shade', layer: 1, held: 2, tier: Ground, priority: Priority.Crowd, cap: 160, fade: 'none',
  },
  /** A boss's dash scraping bare earth through the ground, one a ground: a flat ragged patch of bare earth along its
   * lane with a shallow rut on its far side (`dash-wake.ts`); the caller sets its line and width. */
  'dash-scuff-bone': {
    shape: 'gouge', count: 1, life: 2.8, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 1, sizeCurve: 'steady',
    tones: ['wild'], toneB: 'wild.shade', still: true, layer: 0, held: 4, tier: Ground, priority: Priority.Moment, cap: 48, fade: 'alpha',
    skipWithReducedMotion: true,
  },
  'dash-scuff-sand': {
    shape: 'gouge', count: 1, life: 2.8, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 1, sizeCurve: 'steady',
    tones: ['soil'], toneB: 'soil.shade', still: true, layer: 0, held: 4, tier: Ground, priority: Priority.Moment, cap: 48, fade: 'alpha',
    skipWithReducedMotion: true,
  },
  'dash-scuff-snow': {
    shape: 'gouge', count: 1, life: 2.8, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 1, sizeCurve: 'steady',
    tones: ['snow.shade'], toneB: 'slate', still: true, layer: 0, held: 4, tier: Ground, priority: Priority.Moment, cap: 48, fade: 'alpha',
    skipWithReducedMotion: true,
  },
  'dash-scuff-ash': {
    shape: 'gouge', count: 1, life: 2.8, motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 1, sizeCurve: 'steady',
    tones: ['ashDrift.shade'], toneB: 'ash', still: true, layer: 0, held: 4, tier: Ground, priority: Priority.Moment, cap: 48, fade: 'alpha',
    skipWithReducedMotion: true,
  },
  /** A dash's wake of the ground's dust (`dash-wake.ts`), one a ground: bone, sand on a road, snow, ash. */
  'dash-wake-bone': {
    shape: 'none', count: 1, life: 1.4, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 1, sizeCurve: 'steady',
    tones: ['bone.shade'], layer: 0, tier: Ground, priority: Priority.Crowd, cap: 40, fade: 'none', skipWithReducedMotion: true,
    trail: { name: 'dashWake', spine: 'line', tone: 'bone.shade', light: 'bone', paced: true },
  },
  'dash-wake-sand': {
    shape: 'none', count: 1, life: 1.4, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 1, sizeCurve: 'steady',
    tones: ['sand.shade'], layer: 0, tier: Ground, priority: Priority.Crowd, cap: 40, fade: 'none', skipWithReducedMotion: true,
    trail: { name: 'dashWake', spine: 'line', tone: 'sand.shade', light: 'sand', paced: true },
  },
  'dash-wake-snow': {
    shape: 'none', count: 1, life: 1.4, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 1, sizeCurve: 'steady',
    tones: ['snow.shade'], layer: 0, tier: Ground, priority: Priority.Crowd, cap: 40, fade: 'none', skipWithReducedMotion: true,
    trail: { name: 'dashWake', spine: 'line', tone: 'snow.shade', light: 'snow', paced: true },
  },
  'dash-wake-ash': {
    shape: 'none', count: 1, life: 1.4, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 1, sizeCurve: 'steady',
    tones: ['ash.shade'], layer: 0, tier: Ground, priority: Priority.Crowd, cap: 40, fade: 'none', skipWithReducedMotion: true,
    trail: { name: 'dashWake', spine: 'line', tone: 'ash.shade', light: 'ash', paced: true },
  },
  /** Study looks of a dash's dust (`dashDustRules.look` in `dash-wake.ts`), in the run cloud's language; the caller hands
   * the ground's tones and sets size, life and spread. A: a comet of cloud, its head at the body's heels. */
  'dash-cloud': {
    shape: 'puff', count: 2, life: [0.55, 0.7], motion: 'ease', travel: 'out', speed: [4, 8], spread: 0.6,
    squash: 0.45, scatter: [1.2, 0.5], rise: -4, drift: 3, wind: 3, align: 'upright', size: [1.8, 2.3], aspect: 1.35,
    uneven: true, sizeCurve: 'swell', start: 0.5, end: 1.35, tones: ['bone'], stagger: 0.04, layer: 1, held: 3, tier: Ground,
    priority: Priority.Crowd, cap: 160, fade: 'alpha', skipWithReducedMotion: true,
  },
  'dash-cloud-under': {
    shape: 'puff', count: 2, life: [0.6, 0.75], motion: 'ease', travel: 'out', speed: [3, 7], spread: 0.6,
    squash: 0.45, scatter: [1.2, 0.5], rise: -2, drift: 3, wind: 3, align: 'upright', size: [2, 2.5], aspect: 1.3,
    uneven: true, sizeCurve: 'swell', start: 0.52, end: 1.38, tones: ['bone.shade'], stagger: 0.04, layer: 0, held: 3, tier: Ground,
    priority: Priority.Crowd, cap: 160, fade: 'alpha', skipWithReducedMotion: true,
  },
  /** B: a low bank, its puffs wide and packed so their lit tops read as one billowing edge. */
  'dash-bank': {
    shape: 'puff', count: 1, life: [0.8, 0.9], motion: 'ease', travel: 'out', speed: [1, 3], spread: 0.4,
    squash: 0.45, scatter: [0.6, 0.2], rise: -1.2, drift: 2, wind: 3, align: 'upright', size: [2.2, 2.6], aspect: 0.9,
    uneven: true, sizeCurve: 'swell', start: 0.3, end: 1.6, tones: ['bone'], layer: 1, held: 3, tier: Ground,
    priority: Priority.Crowd, cap: 200, fade: 'alpha', skipWithReducedMotion: true,
  },
  'dash-bank-under': {
    shape: 'puff', count: 1, life: [0.85, 0.95], motion: 'ease', travel: 'out', speed: [1, 2], spread: 0.4,
    squash: 0.45, scatter: [0.6, 0.2], rise: -0.6, drift: 2, wind: 3, align: 'upright', size: [2.4, 2.8], aspect: 0.75,
    uneven: true, sizeCurve: 'swell', start: 0.32, end: 1.6, tones: ['bone.shade'], layer: 0, held: 3, tier: Ground,
    priority: Priority.Crowd, cap: 200, fade: 'alpha', skipWithReducedMotion: true,
  },
  /** C: a plume thrown up and back off the ground, a rally car's roost: tall puffs flung along the caller's angle. */
  'dash-plume': {
    shape: 'puff', count: 4, life: [0.5, 0.7], motion: 'ease', travel: 'out', speed: [3, 8], spread: 0.3,
    squash: 1, scatter: [0.8, 0.4], rise: -4, drift: 3, wind: 3, align: 'upright', size: [2, 3], aspect: 1.25,
    uneven: true, sizeCurve: 'swell', start: 0.45, end: 1.45, tones: ['bone'], stagger: 0.035, layer: 1, held: 2, tier: Ground,
    priority: Priority.Crowd, cap: 160, fade: 'alpha', skipWithReducedMotion: true,
  },
  'dash-plume-under': {
    shape: 'puff', count: 4, life: [0.55, 0.75], motion: 'ease', travel: 'out', speed: [2.5, 7], spread: 0.3,
    squash: 1, scatter: [0.8, 0.4], rise: -2, drift: 3, wind: 3, align: 'upright', size: [2.3, 3.3], aspect: 1.2,
    uneven: true, sizeCurve: 'swell', start: 0.48, end: 1.45, tones: ['bone.shade'], stagger: 0.035, layer: 0, held: 2, tier: Ground,
    priority: Priority.Crowd, cap: 160, fade: 'alpha', skipWithReducedMotion: true,
  },
} satisfies Record<string, Recipe>;
export type RecipeName = keyof typeof recipes;
export const recipeNames = Object.keys(recipes) as RecipeName[];
