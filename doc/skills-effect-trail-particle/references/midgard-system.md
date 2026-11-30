# How Midgard's effects work now

Paths are relative to the GoldFantasy repository root. Numbers are quoted from the code as of 2026-11-30.
The renderer is `packages/native-renderer/src/`, shortened below to `nr/`.

## 1. The frame, in order

In `nr/world-renderer.ts`, each frame of the world:

1. `updateCombatPresentation`, which calls `updateShotsInFlight` (`nr/shots-in-flight.ts`) and then
   `updateCombatEffects` (`nr/combat-effects.ts`). New hits and combat cues become shaped effects and particle
   bursts.
2. `updateFelling`, `updateGrowth`, `updateResourceHits` and the wind leaves add work and world bursts.
3. While a place is being purified, the `reward` burst is emitted over Odin.
4. `updateResourceMagnet` (`nr/resource-magnet.ts`) looses the icons of new `poolMoves`.
5. `drawParticles` (`nr/particles/particle-draw.ts`) fires sub-emitters, ends spent particles, poses every live
   particle and rebuilds the batched outlines.

Fire and smoke streams (`nr/hearth-fire.ts`, `nr/building-damage.ts`) are asked for every frame while in view.

## 2. The particle system, file by file

### `particle-recipe.ts`: what a recipe is

The `Recipe` interface is documented field by field in the file. Key enums:

- `ParticleTier`: `Ground` (flat under every unit), `Standing` (sorted by the row of ground it was born over, in
  front of every figure of that row) and `Overhead`. The combat look's fourth tier, `Body`, maps to `Standing`
  (`particleTier` in `combat-effects.ts`).
- `Priority`: `Ambient` < `Work` < `Crowd` < `Blow` < `Moment` < `Odin`.
- `Motion`:
  - `ease`: `speed` is the whole way travelled, run along `travel`, with `gravity` adding drop times t squared.
  - `ballistic`: px/s with `drag` and `gravity`. It can meet the ground with `land` or `bounce`, after which it
    makes one small hop over 0.15 s.
  - `flutter`: a leaf curling down to its ground. It turns over, and its tones swap when it does.
- `Travel`: `pull` (ease-out minus a 0.06 pull back over the first 12 %), `out`, `linear`, `magnet`.
- `SizeCurve`:
  - `pop`: 0.55 to 1.18 by t = 0.14, eases to 1 by 0.32, then goes linearly to `end`.
  - `shrink`: whole until 0.6, then down to 0.25.
  - `swell`: `start` to `end`.
  - `blink`: in over 6 % of the life, out over the last 17 %.
  - `magnet`: lift, hang, then shrink to 0.3.
  - `emerge`: grows at its ground anchor over 0.12 s, holds, then sinks to it in its final 0.28 s.
  - `steady`.
- `fade`:
  - `shrink`: the last quarter scales to 0, ease-in.
  - `alpha`: steps at t = 0.75, 0.83 and 0.92 to alpha shares 0.72, 0.45 and 0.2.
  - `wisp`: thin at birth (to t = 0.12), whole to 0.6, then three steps.
  - `none`.
- Extras:
  - `least`: minimum screen px for the long side.
  - `attachment: 'body'`: translate with a living person and use their current ground row.
  - `attachment: 'flightEnd'`: use the followed person's translation on a linear flight's endpoint.
  - `skipWithReducedMotion`: omit decorative motion, including particles already present when the setting changes.
  - `lofted`: drawn overhead while the arc is higher than 17 px.
  - `still`: a ground mark.
  - `replace`: at its cap, the oldest gives way.
  - `trail`, `then` (sub-emitters), `settle: 'mark'`.
  - `flow`: smooth lattice noise of `hash01`, given as `[px at end, scale, rate]`.
  - `uneven`: each puff swells at 0.7 to 1.3 of the pace.
  - `ring`: start on a ground ellipse of this many px.

### `particle-recipes.ts`: the table

There is one row per kind, with `sheetScale = 0.19` for shapes cut from the traced sheet. See section 4 for every row.

### `particle-pool.ts`: storage

This is a struct of arrays over typed arrays of fixed capacity. Live particles are kept dense. `free(i)` moves the
last particle into slot `i`. Nothing is allocated per frame or per particle.

### `particle-budget.ts`: the rules in order

| Rule | Value |
|---|---|
| `capacity` | 2048 |
| `leanShare` | 0.5. Over this load, a burst with priority `Blow` or lower keeps `lean`, or `ceil(count/2)` if `lean` is unset. |
| `wide` | Zoom 3. Under it, bursts with more than one particle make `wideCount` 0.6 of their count, `wideSize` 1.15 times larger. |
| `nearOdin` | 8 tiles. Within it, a particle's kept priority is one higher (`keptAt`). |
| Full pool | A new particle replaces the live one of the lowest priority below its own, the one nearest its end. Otherwise the new one is dropped and counted in `dropped`. |
| Per recipe | `cap` alive per base recipe (changed rows count against their base). A `replace` recipe ends its oldest. |

### `particle-clock.ts`

Particles run on the world clock (`town.clock()`), or on the frame clock while the title stands still
(`ParticleSystem.standing`). `feelRules = { hitStop: 0, shake: false }` and `ParticleClock.hold()` are hooks for a
hit-stop. Nothing calls them now.

### `particle-emitters.ts`

- `inSight` uses a 96 px margin for bursts and 160 px for streams. It also rejects anything in the mist when the
  mist is on, which it currently is not (`mistLifted`).
- Under reduced motion, a recipe with priority `Work` or lower is not born.
- The emitters are `burstAt`, `burstOn` (follow a person), `burstAlong` (spacing in tiles), `burstOver` (a scattered
  ellipse) and `streamAt` (`key`, rate per second, `phase`).
- In the current code, only `burstAt` and `streamAt` have callers outside the particle folder.

### `particle-system.ts`

- `burst()` compiles the recipe with `change`, applies the budget and then fills slots. Randomness is
  `hash01(worldSeed, burstSeed, k*16 + salt, 0x9a27)`. The recipe is not in the hash, so two recipes with one
  seed pair up particle for particle. That is how a dark row and a light row line up.
- `stream()` gives particle `n` the birth time `(n + phase) / rate`. A stream that comes back into view starts
  full. A stream not asked for in one second is forgotten.
- `burst.flight` accepts an exact flight vector and hands it down to a `landed` trail. Its optional `depthFrom`
  lets the body and wake sort along the ground from launch to destination. `visibleFrom` culls at the point of
  departure for a flight whose `foot` is its destination. `burst.arc` bows a flight. `scale` sizes everything.

### `particle-motion.ts`

- `compile()` turns names into indices. If `change` touches a posed field, a new row is made. There are at most
  240 rows (`variantRows`); past that, the nearest existing row is shared.
- `pose()` is a closed form of age. A capture at a given time is the same however the frames fell.
- `held` floors the age to the hold: `floor(age*60/held) * held/60`.

### `particle-tones.ts`

A tone is an index into a table of at most 1024 RGBA colours (`toneLimit`). Names are
`material`, `material.shade`, `fx.<combat tone>` or `name@alpha`. A colour handed over past the limit takes the
nearest tone already in the table.

### `particle-shapes.ts`

Shapes are closed cubic loops in the particle's own frame, pointing along +x. The catalogue:

- `none`, `dot`, `speck`, `diamond`
- `gungnir`, `rootFork`, `rootSeam`, `cryCut`, `pulseLeaf`: two-tone silhouettes for Odin’s skills
- `shard` (6 variants), `rock` (4), `puff` (4: one uneven swell of six spline points, flatter underneath), `lens`
- `fallenLeaf`, `wisp`, `facet` (4: two layers, lit face and shaded underside), `splinter`
- the resource icons `iconLog` through `iconCrystal`, `popRing`, `fleck`
- `arrow` (shaft, then head and fletching), `teardrop` (slivers, body, core), `burst` (4: seven points with curved
  hollows), `ashMark` (4)
- traced sheet cuts `woodChipA/B`, `barkChipA/B`, `coldChipA/B`, `rimeChipA/B`, `earthChipA/B`, `earthScoop`, from
  `nr/assets/fight-shapes.json`, which is baked by `studies/fx/bake-fight-shapes.py` from
  `studies/fx/01-unit-attacks.svg`. Each cut keeps its traced ink as a palette material. Never edit the JSON by hand.

### `particle-draw.ts`

Particles are batched:

- one `ShapeNode` per (depth, tone), filled with the union of every particle's posed loops;
- one group for the ground, under the units in `s.combatGround`;
- one group for the air, in `combatLayers(s).effects`;
- one group per row of ground that holds particles. A row's group is placed once in the world's depth order at
  the row's front edge. There are at most 48 rows (`rowLimit`), and a row with no particles for 1.2 s
  (`rowIdle`) gives its place back.

Bucket key: `((layer*4 + shapeLayer) * 2 + pales) * 1024 + tone`.

A bucket's outline is sent to ThorVG only when the order-free sum of its particles' drawing marks changed. So held
particles cost nothing to re-send between their drawings, while shots and `flight` trails are re-sent every frame.
`least` scales the pose up to a minimum screen size. Night pales the `pales` buckets toward `plaster` by
`0.45 * night`.

`particleDrawRules.mode` is `'batched'`; `'pooled'` is kept for measurements.

### `trail-ribbon.ts` and `trail-spines.ts`

A trail is a filled ribbon, never a stroke. Width along it is
`w(v) = W * min(v/tail,1)^tailPower * min((1-v)/head,1)^headPower * (1 + bulge*sin(pi v))`, with `bias` shifting
it to one side. The stations crowd the tips (cosine spacing), and the outline is one closed Catmull-Rom loop that
is sharp only at the two tips. `trailPose` grows the reach with an expo ease, peaks, breaks into `pieces` at
`breakAt` (big, medium and small cuts; the smallest leaves first), thins by `thinning` per drawing and drifts the
pieces apart.

Spines: `FlightSpine` (a parabola over a chord), `ArcSpine` (an ellipse on the slant), `LineSpine`, and the
unused `pointsSpine` and `TrailHistory`.

| Trail | reach | peak | breakAt | life | held | width px | pieces | notes |
|---|---|---|---|---|---|---|---|---|
| `arrowStreak` | 0 | 0 | 99 | 99 | 1 | 1.1 | 1 | span set by the caller |
| `boltComet` | 4 | 4 | 99 | 99 | 2 | 3.2 | 1 | bulge 0.15, companion 0.45 at 1.6 px, keep 0.32 |
| `swordArc` | 3 | 4 | 8 | 16 | 2 | 3.4 | 2 | bias 0.5, companion 0.35 at 2.2 px |
| `axeArc` | 3 | 4 | 8 | 14 | 2 | 4.6 | 2 | bias 0.6, bulge 0.2 |
| `maulArc` | 2 | 4 | 10 | 16 | 2 | 4.4 | 2 | bias 0.5, bulge 0.25 |
| `shotBreak` | 0 | 0 | 0 | 14 | 2 | 1.1 | 2 | gaps 0.25 |
| `cometBreak` | 0 | 0 | 0 | 18 | 2 | 3.2 | 3 | companion |
| `shockArc` | 0 | 0 | 99 | 99 | 2 | 2.6 | 1 | the ring grows by `outExpo`, width 1 − 0.75t |
| `gungnirWake` | 0 | 0 | 99 | 99 | 2 | 2.6 | 1 | strong short wake on the one thrown spear |
| `gungnirStreak` | 15 | 18 | 24 | 34 | 2 | 3 | 3 | Gungnir's ground streak under its one flight |
| `spearThrust` | 2 | 2 | 6 | 12 | 2 | 2.2 | 2 | headPower 1.8 |

Frames are sixtieths of a second counted from the trail's birth.

## 3. The effects around the particles

### `nr/combat-effects.ts`

This file has two jobs: shaped effects (`Piece`s of `combat-paint.ts`, posed by `posePiece`) and the dispatch of
blows.

- **Who gets the shaped effects.** In the tree-born game (`crowdOdin >= 0`), only Odin's own blows get shaped
  effects: `slash`, `fistImpact`, `streak`, `block`, cleave, crush, pierce and splash. Every other blow goes to
  `crowdBlow`.
- **Cues:**
  - LevelUp: bronze chevrons overhead plus `level-leaf`.
  - SproutHeal: a green `hit-burst`.
  - Kill: `thoughtDeath`, or `killBurst` outside a crowd fight.
  - DenDestroyed: `denCollapse`.
  - A guardian's sprite is taken over and broken up (`releaseBeast`).
- **Limits:** `maxEffects` 40, `maxPieces` 480, `maxSorted` 40. Sorted parts join on a 1/30 s beat. Lean to 6
  pieces when importance is 4 or less and the pieces in use pass 0.4 × 480.
- **Importance:** Kill 8, DenCollapse 9, LevelUp 6, Block, Cleave, Crush, Pierce and Splash 3, Slash and Streak 2,
  Fall 1. Odin adds 6.
- **`traumaRules`:** `SiegeHorde` 0.6, `Slam` 0.35, `DenDestroyed` 0.8, `guardianFalls` 0.8. Trauma decays 1.5 a
  second and the most is 6 px, scaled by trauma squared. None under reduced motion.

### `nr/crowd-blows.ts`

- `crowdBlow`:
  - blows on tree children: two warm chips, plus spit's rime `hit-burst`;
  - blows by tree children: the smear, the `spark` (`hit-flash`, `hit-burst`, `hit-wedge`), chips chosen by weapon
    (`chipsOf`), and `crowd-rime` off the brow;
  - a maul (Crush): `crowd-scoop` at contact, `shock-arc` at +1/30 s, `clod` at +0.033 s and `land-dust` at +0.05 s.
- `flashGap` is 0.33 s per target. `smearRules` is `{ crowdZoom: 4, crowdShare: 3 }`.
- The smear sizes, in px about the shoulder 7 px up: sword rx 10, ry 6.5, sweep 2.98 rad; axe 8.5, 5.5, 2.5;
  mace 9, 7, 2.36. A spear's thrust is a line of reach plus 8 px.
- `wallHit`: `wall-chip` and `wall-dust`, lifted 9 px.
- `sproutGone`: `sprout-gone` and `sprout-gone-speck`, lifted 6 px.

### `nr/shots-in-flight.ts`

- `shotRules`: `arrowSpeed` 340 px/s, `shortest` 0.22 s, `longest` 0.7 s. The arc shares are arrow 0.22, bolt 0.08
  and spit 0.14.
- A bow or staff shot is loosed at the engine's `loosed` time and lands exactly at `lands`.
- A spitter's spit is read ahead from `Monster.ready` and drawn as three droplets 0.035 s apart, sized 1.8, 1.2 and
  0.8.
- A shot not read ahead is loosed at the hit (`looseLate`) and the impact waits for its flight.

### `nr/hit-response.ts`

- `impactRules` is `{ crowd, crowdShare: 3, frame: 2/60 }`. The struck body is drawn whole in its pale tone for
  2/60 s (`limewash` for people, `rime` for the thought), then in a `linen` tint until 0.083 s (0.11 s for a heavy
  blow).
- `tintGap` is 0.33 s.
- `recoilSeconds` is 0.22. The push is 2.9 px, or 4.6 px for a heavy blow.
- `afterContact` holds the striker's contact pose for 0.055 s (0.09 s heavy), at most 12 % of its period, and
  releases by 0.27 s.

### `nr/swarm-effects.ts`

- `killBurst`: dust plus three shards.
- `denCollapse`: three dust pairs, nine rocks, five shards and ground wave fronts.
- `thoughtDeath`: `death-piece` at 0.45 of the height, `death-puff` at 0.4, `death-mote` at 0.5 with a 0.1 s
  delay, then `death-mark` and `death-mark-shard` on the ground. A guardian's end is three times as large.

### `nr/resource-magnet.ts`

- `magnetRules`: at most `pieces` 3 per move, `stagger` 0.07 s apart, `arc` 0.28 of the way, ending at `into`
  0.5 of Odin's height or 9 px (`hands`) for a builder.
- The pieces are `magnet-pull` (following the taker) and a `magnet-ring` when the last piece lands. A store
  deposit is `store-pop` plus the ring at the door.
- The count over Odin (`acquired-count.ts`) shows at `magnetLands()`, which equals the `magnet-pull` life of
  0.62 s.
- Under reduced motion nothing flies.

### `nr/combat-paint.ts`

This holds the tones of the combat look (`tone`: teal, sage, rust, peach, ochre, olive, brown, sand, leaf, dusk,
ink, pale, frost, frostDeep, rime, grove, each a palette material). It also holds the shaped pieces (`appendBlade`,
`appendStreak`, `appendChevron`, `appendArc`, `appendTaperArc`, `appendStar`, `appendRock`, `appendSmooth`) and the
`Spray` helpers (`shards`, `motes`, `shardRing`, `dust`, `waveFronts`).

`posePiece` uses the same pop curve as particles, but it fades its last quarter by a smooth per-frame opacity and is
not held.

### Other emitters

| File | What it emits |
|---|---|
| `nr/harvest-debris.ts` | `constructionDust` (`work-dust`, `work-dust-light`, `work-fleck`), `stoneChips` (`stone-chip`: 7 on the last blow, else 4), `shakenTree` (`splinter`, and 2 to 5 `shed-leaf`) |
| `nr/world-trees.ts` | the making (4 `shed-leaf` and `work-dust` at `makingTiming.down × 0.6`), and `fell-dust` at `treeFallTiming.duration × 0.45` |
| `nr/wind-leaves.ts` | `shed-leaf` on gusts |
| `nr/world-tree.ts` | `gold-leaf` |
| `nr/hearth-fire.ts` | streams `hearth-smoke` at `wisps/3.8` per second (campfire 3, other 2) and `ember` at 1.4 per second |
| `nr/building-damage.ts` | three `ruin-smoke` streams at 0.22 per second |
| `nr/ground-telegraphs.ts` | `erupt`, `erupt-under`, `shard`, `dust`, `dust-light` for slams |
| `nr/strike-effects.ts` | `shardRing` and dust for Odin's strikes |
| `nr/footfall-dust.ts` | `step-dust` and `step-fleck` at footfalls, `snow-print` in snow, and `groundThump` (`land-kick`, or `step-fleck` on snow, ash and wet ground) for anything that meets the ground |
| `nr/building-moments.ts` | a building finished (four or more `finish-cloud` over `finish-cloud-under` puffs billowing off the middle of its front, a few `finish-chip` of its walls and its shingle or slate roof, two `finish-straw` off a thatched or turfed roof) and razed (a bigger cloud, more chips) |
| `nr/ground-load-thumps.ts` | `groundThump` for every load put down on the ground, at the load's `since` |
| `nr/world-sprouts.ts` | `groundThump` at a new tree child's landing from its hop (`hopLands` 0.95 of the hop) |
| `nr/crowd-blows.ts` | also looses a watchtower's `arrow` from `towerLoose` (34 px) above the tower's foot |

## 4. Every recipe

Tier: G is Ground, S is Standing, O is Overhead. Life is in seconds. "Held" is frames at 60 per second (a dash
means every frame).

| Recipe | Shape | Count (lean) | Life | Motion | Tier | Prio | Cap | Held | Fade | Emitted by | What it is for |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `root-fork` | rootFork | 1 (1) | engine hold + 0.28 | rooted, emerge and sink | S | Moment | 24 | 2 | none | Grasping roots | hooked pine face over bark; stands at a held enemy's feet |
| `root-seam` | rootSeam | 1 (1) | engine hold + 0.24 | fixed at feet | G | Crowd | 24 | 3 | shrink | Grasping roots | the split in the soil |
| `root-earth` | facet | 2 (1) | 0.26–0.42 | ballistic, drag, bounce, settle mark | S → G | Crowd | 30 | 3 | shrink | Grasping roots | flecks thrown clear when the root breaks out |
| `cry-dash` | cryCut | 1 (1) | 0.23 | linear, along the ground | G | Crowd | 16 | 2 | shrink | War cry | two staggered sets of gilt cuts run toward the band |
| `cry-mark` | cryCut | 1 (1) | engine haste | still, follows body | S | Moment | 18 | still | none | War cry | small pennant pinned to a quickened child |
| `mend-wave` | pulseLeaf | 1 (1) | 0.34 | ease out, flow | S | Crowd | 12 | 3 | shrink | Mending pulse | green and gilt leaves travel outward from Odin |
| `mend-leaf` | pulseLeaf | 1 (1) | 0.56–0.86 | ease up, flow, sway | S | Crowd | 28 | 3 | shrink | Mending pulse | living green leaves and occasional gilt rise from mended feet |
| `mend-still` | pulseLeaf | 1 (1) | 0.4 | still | S | Moment | 18 | still | none | Mending pulse | brief readable leaf with reduced motion |
| `shard` | shard | 3 (2) | 0.34–0.46 | ease pull | S | Blow | 360 | 2 | shrink | `shards()` in slash, block, kill and den; ground-telegraphs | small warm accent shards along a blow |
| `mote` | lens | 5 | 0.8–1.1 | ease pull, up | S | Moment | 80 | 3 | shrink | `motes()`, which has no caller | leaf motes rising off a figure (unused) |
| `shard-ring` | shard | 9 | 0.48 | ease, even ring 10 px | G | Moment | 160 | 2 | shrink | `shardRing()` in strike-effects | shards round a ground ellipse |
| `shard-ring-under` | shard | 9 | 0.5 | same | G | Moment | 160 | 2 | shrink | same | the dark one under each |
| `dust` | puff | 1 | 0.7 | ease pull, up | S | Blow | 160 | 3 | alpha | `dust()`, killBurst, denCollapse, telegraphs, building-animation | dark dust puff |
| `dust-light` | puff | 1 | 0.62 | same, 0.04 s delay | S | Blow | 160 | 3 | alpha | same, and streak | light puff riding on it |
| `rock` | rock | 3 | 0.42 | ease pull, gravity 20 | S | Blow | 120 | 2 | shrink | denCollapse and others | faceted rocks thrown up |
| `breakup` | shard | 9 | 0.55–0.75 | ease pull | S | Moment | 60 | 2 | shrink | `breakup()` outside crowds | a guardian's body breaking |
| `erupt` / `erupt-under` | rock | 1 | 0.68 / 0.7 | ease, fixed angle | S | Blow | 200 | 2 | shrink | ground-telegraphs | ground breaking under a slam |
| `crowd-chip` | woodChipA (sheet) | 2 | 0.25 | ease out, rise −2 | S | Crowd | 240 | 2 | none | crowdBlow | two chips a blow knocks loose, by weapon |
| `crowd-rime` | rimeChipA/B | 2 (0) | 0.235 | ease out | S | Crowd | 120 | 2 | none | crowdBlow | rime sheared off a brow |
| `crowd-scoop` | earthScoop | 1 | 0.23 | still | G | Crowd | 40 | 2 | none | crowdBlow (crush) | a maul's scoop of earth |
| `arrow` | arrow | 1 | 0.5, set per shot | ease linear, lofted | S | Blow | 160 | – | none | shots-in-flight | arrow in flight, with an `arrowStreak` trail, then `shot-break` |
| `shot-break` | none | 1 | 0.234 | – | S | Crowd | 160 | (trail 2) | none | `then` of arrow | the streak breaking on landing |
| `bolt` | teardrop | 1 | 0.4, set per shot | ease linear, lofted | S | Blow | 120 | – | none | shots-in-flight | a staff's bolt with a `boltComet` tail, then `comet-break` and `comet-mote` |
| `comet-break` | none | 1 | 0.3 | – | S | Crowd | 120 | (trail 2) | none | `then` of bolt | the comet breaking |
| `comet-mote` | dot | 4 (0) | 0.25–0.4 | ease out, flow | S | Crowd | 160 | – | none | `then` of bolt | motes shed at the hit |
| `spit` | dot | 1 | 0.4, set per shot | ease linear, lofted | S | Blow | 240 | – | none | shots-in-flight | rime droplets (three per spit) |
| `smear-sword` | none (`swordArc`) | 1 | 0.267 | – | S | Crowd | 120 | (trail 2) | none | crowdBlow `smear` | sword crescent behind the striker |
| `smear-axe` | none (`axeArc`) | 1 | 0.234 | – | S | Crowd | 120 | (trail 2) | none | same | axe arc |
| `smear-maul` | none (`maulArc`) | 1 | 0.267 | – | S | Crowd | 120 | (trail 2) | none | same | maul arc |
| `smear-thrust` | none (`spearThrust`) | 1 | 0.2 | – | S | Crowd | 120 | (trail 2) | none | same | spear thrust sliver |
| `gungnir-flight` | gungnir | 1 (1) | the flight | linear along the throw | S | Odin | 4 | – | none | Gungnir thrown | iron-shade haft, rime blade, linen wake; `then` bury and break |
| `gungnir-bury` | gungnir | 1 (1) | 0.42 | still | S | Odin | 4 | 3 | shrink | end of its flight | the spear buried, sinking away in flat steps |
| `gungnir-break` | cryCut | 3 (2) | 0.16–0.24 | ease out | S | Moment | 8 | 2 | shrink | end of its flight | the wake breaking into cut pieces |
| `gungnir-streak` | none (`gungnirStreak`) | 1 | 0.6 | line | G | Moment | 4 | 2 | none | Gungnir thrown | ground streak under the path |
| `gungnir-chip` | coldChipA/B (sheet) | 2 (1) | 0.2 | short ease out | S | Blow | 96 | 2 | none | each enemy run through | the first of a throw 1.9 times larger |
| `gungnir-regrip` | cryCut | 2 (1) | 0.1–0.16 | ease out, follows Odin | S | Moment | 4 | 2 | shrink | flight over | Gungnir back in his hand |
| `shock-arc` | none (`shockArc`) | 4 (0) | 0.3 | even | G | Crowd | 120 | (trail 2) | none | crowdBlow (crush) | ground ring in four arcs |
| `land-dust` | puff | 3 (1) | 0.4–0.5 | ease out, squash 0.5 | S | Crowd | 120 | 3 | alpha | crowdBlow (crush) | the ring's upright partner |
| `clod` | rock | 1 (0) | 1.4–1.7 | ballistic 55–80, gravity 300, bounce, mark | S | Crowd | 60 | 2 | shrink | crowdBlow (crush) | a clod that bounces once and rests |
| `hit-flash` | burst | 1 | 0.034 | still | S | Crowd | 60 | 2 | none | crowdBlow `spark` (rationed) | pale flash, `least` 8 px |
| `hit-burst` | burst | 1 | 0.067, delay 0.033 | still, pop | S | Crowd | 120 | 2 | none | spark, spit hit, SproutHeal | warm burst, `least` 7 px |
| `hit-wedge` | shard | 3 (0) | 0.2, delay 0.066 | ease out | S | Crowd | 240 | 2 | shrink | spark | fire and ochre wedges along the blow |
| `death-piece` | facet | 5 (3) | 1.4–1.8 | ballistic 55–85, gravity 260, bounce, mark | S | Moment | 200 | 2 | shrink | thoughtDeath | void pieces with rime tops |
| `death-puff` | puff | 2 | 0.4 | ease out, swell | S | Moment | 120 | 3 | alpha | thoughtDeath | rime puff |
| `death-mark` | ashMark | 1 | 20 | still | G | Ambient | 40 (replace) | – (still) | shrink | thoughtDeath | ash and rime patch |
| `death-mark-shard` | facet | 2 | 20 | still | G | Ambient | 80 (replace) | – (still) | shrink | thoughtDeath | two shards on the patch |
| `death-mote` | dot | 4 (2) | 0.9–1.5 | ease out, flow | S | Moment | 160 | 3 | none | thoughtDeath | rime motes rising |
| `level-leaf` | lens | 5 | 0.9–1.2 | ease out, sway | S | Odin | 20 | 3 | shrink | LevelUp cue | gold leaves round Odin |
| `wall-chip` | shard | 2 (1) | 0.24 | ballistic 40–70, gravity 340 | S | Blow | 80 | 2 | shrink | `wallHit` | wall chips |
| `wall-dust` | puff | 1 | 0.4 | ease out, swell | S | Blow | 60 | 3 | alpha | `wallHit` | curl of dust |
| `reward` | shard, diamond | 28 (28) | 0.5–0.67 | ballistic 120–190, gravity 420 | O | Odin | 60 | 2 | shrink | world-renderer, while purifying | gold fountain over Odin |
| `stone-chip` | facet | 4 | 0.56–0.72 | ballistic 45–75, gravity 330, bounce | S | Work | 120 | 2 | alpha | stoneChips | stone chips |
| `splinter` | splinter | 3 | 0.34 | ease out | S | Work | 60 | 2 | alpha | shakenTree | trunk splinters |
| `shed-leaf` | fallenLeaf | 1 | 1.23–1.66 | flutter | S | Ambient | 80 | 3 | none | shakenTree, wind-leaves, making | a leaf curling down |
| `work-dust` | puff | 1 | 0.52 | ease out, rise −4.4 | S | Work | 60 | 3 | alpha | constructionDust, making | earth from mallet or shovel |
| `work-dust-light` | puff | 1 | 0.48 | same | S | Work | 60 | 3 | alpha | constructionDust | the lighter puff on it |
| `work-fleck` | fleck | 2 | 0.52 | ballistic 14–22, land | S | Work | 60 | 2 | alpha | constructionDust | earth flecks |
| `fell-dust` | puff | 4 | 0.75 | ease out, even, squash 0.4 | S | Work | 64 | 3 | alpha | tree fall | dust where the trunk lands |
| `magnet-pull` | iconRock (set per burst) | 1 | 0.62 | ease magnet, lift 9 | S | Odin | 120 | 2 | none | resource-magnet | resource icon pulled in |
| `magnet-ring` | popRing | 1 | 0.26 | swell 0.45–1.35 | S | Odin | 60 | 2 | alpha | resource-magnet | flat pop ring |
| `store-pop` | iconRock | 1 | 0.5 | ease out, up 7 | S | Work | 40 | 2 | shrink | resource-magnet | icon popping off a store door |
| `hearth-smoke` | wisp | 1 | 3.8 | ease linear, sway, flow | S | Ambient | 120 | 4 | wisp | hearth-fire stream | hearth wisp in `ash@160` and `shingle@160` |
| `ember` | dot | 1 | 0.9–1.4 | ease out, flow | S | Ambient | 80 | 3 | none | hearth-fire stream | ember stepping through glass, fire, ash |
| `ruin-smoke` | puff | 1 | 4.5 | ease linear, drift | S | Ambient | 90 | 4 | wisp | building-damage stream | roof smoke in `ash@60` |
| `gold-leaf` | lens | 1 | 26–36 | ease linear, sway 26 | S | Ambient | 24 | 4 | none | world-tree | World Tree leaf drifting down |
| `step-dust` | kick | 1 | 0.28–0.36 | ease out, squash 0.45 | G | Ambient | 160 | 3 | alpha | `footfall` | a footfall's dust, toned by the ground |
| `step-fleck` | dot | 2 (1) | 0.2–0.28 | ease out | G | Ambient | 120 | 3 | none | `footfall`, `groundThump` | snow, ash or a splash a foot throws |
| `snow-print` | print | 1 | 3.2–4 | still, spin to the way | G | Ambient | 90 (replace) | – (still) | shrink | `footfall` in snow | a footprint: dent in `rime.shade`, lip in `snow` |
| `land-kick` | kick | 2 (1) | 0.26–0.34 | ease out, even, offset 2.5 | G | Work | 60 | 3 | alpha | `groundThump` | a load put down, a hop landing: dust out to both sides |
| `finish-cloud` | puff, aspect 1.2 | 1 a burst | 0.74–0.86 | ease out 10–15 px up, drift 5 | S | Moment | 40 | 3 | alpha | `buildingMoments` | a big dust puff before a finished building, scaled by its width |
| `finish-cloud-under` | puff | 1 a burst | 0.78–0.9 | ease out 9–13 px, 0.03 s late | S | Moment | 40 | 3 | alpha | `buildingMoments` | the shade under each puff, 2 px right and 1.5 down |
| `finish-chip` | splinter (facet for stone) | 3 (2) | 0.5–0.62 | ballistic 70–110, gravity 340, land | S | Moment | 48 | 2 | shrink | `buildingMoments` | chips of a finished or razed building's walls and roof |
| `finish-straw` | fallenLeaf | 1 | 0.8–1 | flutter | S | Moment | 24 | 3 | none | `buildingMoments` | straw or turf off a thatched or turfed roof |
| `sprout-gone` | puff | 2 | 0.4 | ease out | S | Crowd | 80 | 2 | alpha | `sproutGone` | a tree child's end |
| `sprout-gone-speck` | speck | 3 | 0.35 | ease out, even | S | Crowd | 80 | 2 | none | `sproutGone` | specks |

## 5. Worked examples

### 5.1 A new dust: dust kicked by a breaker's charge

1. Event: no engine event exists, so take Odin's or a unit's displayed step. Footfalls are the figure's job (see
   the cookbook, "footstep dust"). For a charge, read the engine's state change once per unit, not every frame.
2. Add the row to `particle-recipes.ts`, after `land-dust`:

```ts
/** Dust a charging breaker kicks back off its heels. */
'charge-dust': {
  shape: 'puff', count: 2, lean: 1, life: [0.32, 0.42], motion: 'ease', travel: 'out', speed: [4, 7], spread: 0.7,
  squash: 0.5, scatter: [2, 0.5], align: 'upright', size: [1.8, 2.6], sizeCurve: 'swell', start: 0.5, end: 1.25,
  uneven: true, tones: ['sand.shade', 'sand'], held: 3, layer: 0, tier: Standing, priority: Priority.Crowd,
  cap: 60, fade: 'alpha',
},
```

3. Emit it with the angle pointing back from the way of travel:

```ts
burstAt(s, town, 'charge-dust', { foot: unit.position, seed: unit.id * 977 + step, at: town.clock(), angle: way + Math.PI });
```

4. Ration it: one burst per unit per 0.3 s, and only for units within 8 tiles of Odin when the zoom is under 4.

### 5.2 A new trail: a thrown hand-axe

1. Add a `trailRecipes` row, taking the arrow's streak and widening the head:

```ts
axeThrow: { reach: 0, peak: 0, breakAt: 99, life: 99, held: 2, taper: { width: 1.8, tail: 0.8, head: 0.2, tailPower: 1.4 }, stations: 5, thinStart: 1, pieces: 1, gaps: 0, thinning: 1, drift: 0 },
```

2. Add a particle row that spins the axe and draws the trail along its own flight:

```ts
'thrown-axe': {
  shape: 'splinter', count: 1, life: 0.45, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'spin',
  spin: [9, 12], size: 4, least: 8, sizeCurve: 'steady', tones: ['iron'], toneB: 'iron.shade', layer: 2,
  tier: Standing, lofted: true, priority: Priority.Blow, cap: 60, fade: 'none',
  trail: { name: 'axeThrow', spine: 'flight', tone: 'bone', span: [0.15, 0.04] },
  then: [{ recipe: 'shot-break', at: 1, inherit: 'flight' }],
},
```

3. Loose it as `shots-in-flight.ts` looses an arrow: `change: { speed: way, life: flight }`, `arc: way * 0.2`,
   `at` equal to the engine's loose time, so it lands exactly at `lands`.

### 5.3 A new impact: a breaker's club on a brute

1. Reuse `spark` (`hit-flash`, then `hit-burst` at +0.033 s, then `hit-wedge` at +0.066 s), keeping the rationed
   flash.
2. Add weight with the crush recipe: `crowd-scoop` at contact and `shock-arc` at +1/30 s. Skip the clod for
   non-crush blows.
3. Make the crack visible from afar by giving the burst `least: 9` through `change`. `least` is a posed field, so
   use one fixed value.
4. Check it against `swingRules.shapes`. The club's contact is at 0.67 of its 0.65 s swing, so the `hit.at` from
   the engine is already that moment. Do not offset it.

## 6. Gaps: what is still missing or deliberately left out

Checked on 2026-11-30, when the user asked to "add the missing effects".

| Moment | State |
|---|---|
| A building finished or razed | Done (`building-moments.ts`): a big dust cloud in front of it (reworked on 2026-12-01 from small kicks along the foot, which the user found odd). A repair has no moment of its own. |
| A load put down | Done (`ground-load-thumps.ts`). Odin's own felling is usually drawn into him the same tick, so only its magnet shows. |
| A hop's landing | Done (the making's hop, the only hop there is). |
| Footprints in snow | Done (`snow-print`); the old per-step circles of `tread` are gone. |
| A watchtower's arrow | Done: it flies from the tower top. A torch has no attack. |
| Wading, ripples at a ford | Not possible: water is shut to walking (`walk-paths.ts`), so nobody stands in it. Rain rings stay on open water only. |
| A tree falling, a rock breaking | Already there: `fell-dust` where the trunk lands and the tree's shed leaves; the last pick blow throws seven `stone-chip`s. |
| A building catching fire, a repair's hammer | Ruin smoke streams exist; repair strokes use the work dust. Nothing further asked for. |
