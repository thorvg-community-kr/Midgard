# Cookbook: starting values for effects in Midgard's look

Each entry gives a recipe row you can paste into `particle-recipes.ts` (or the existing row to reuse), how to
emit it, and why the numbers are what they are. Sizes are pixels at zoom 1, where a tree child is 11.4 px tall.
Times are seconds; `held` is in frames of 60 per second. Tune at three zooms: about 2.46 (widest), 1.4 (usual)
and 12 (closest).

General reasons that apply to every entry below:

- **Two tones, dark under light.** A dark mass on `layer` 0 or 1 and its light companion on the next layer, offset
  by a few px and 0.03 to 0.04 s. This keeps the mass readable on both light ground (the dark tone carries it) and
  dark ground (the light tone carries it). The logperch look guide (section 1.7) makes the same point.
- **The peak comes early.** `sizeCurve: 'pop'` reaches its 1.18 overshoot by 14 % of the life and settles by 32 %.
  That is "peak within the first quarter of the lifetime" from Riot's VFX guide, as summarised by VFX Apprentice.
- **Held on twos or threes.** A held drawing reads as hand-made and costs nothing to re-send between drawings.

---

## 1. Footstep dust (now `step-dust`; the row below was the starting point)

```ts
/** A small kick of dust off a foot on dry ground. */
'step-dust': {
  shape: 'puff', count: 1, life: [0.28, 0.36], motion: 'ease', travel: 'out', speed: [2, 3.5], spread: 0.5,
  squash: 0.45, align: 'upright', size: [1.3, 1.8], sizeCurve: 'swell', start: 0.55, end: 1.2, uneven: true,
  tones: ['sand.shade'], held: 3, layer: 0, tier: ParticleTier.Standing, priority: Priority.Ambient, cap: 40,
  fade: 'alpha',
},
```

- **Emit** it on the figure's footfall key (the walk clip's contact), at the foot, with `angle` set to the way of
  travel plus pi. Emit it only for Odin, or for tree children within a few tiles of him while the zoom is 4 or
  more. Emit it only on dry open ground, read from the tile, and give it the ground's own tone through `tones` when
  the ground is not sand.
- **Why:** dust confirms contact with the ground and must hug it. `squash` 0.45 and no `rise` keep it low. It
  starts at about half size, because dust that grows from nothing reads as smoke. The logperch R7 notes "dust
  rising like smoke" and "growing from 0" as the classic faults. `Ambient` priority makes it the first thing
  dropped under load and absent under reduced motion. Do not emit it for a crowd of 160: a running band would
  bury itself in dust, and per-step bursts at that rate would compete with the blows.

## 2. Work chips (reuse `stone-chip`, `splinter`, `work-fleck`)

`stone-chip` is the model for anything struck at work:

```ts
shape: 'facet', count: 4, life: [0.56, 0.72], motion: 'ballistic', speed: [45, 75], spread: 1.1,
direction: -Math.PI / 2, gravity: 330, ground: 'bounce', spin: [-6, 6], angle: [0, 3.1], align: 'spin',
size: [0.67, 1.29], sizeCurve: 'steady', tones: ['stone'], toneB: 'stone.shade', layer: 1, held: 2,
tier: Standing, priority: Priority.Work, cap: 120, fade: 'alpha',
```

- **Emit** at the struck face (`dx` and `dy` from the foot), angled away from the worker
  (`-PI/2 - side * 0.7`), with `ground` set 2 px under the foot, at `event.at`. On the last blow, use `count` 7 and
  `speed` [55, 100].
- **Why:** `ballistic` with a hop on the ground gives weight. A faceted two-layer shape shows a lit face and a
  shaded underside, the two tones of the material. They are small (about 1 px at zoom 1), because chips are an
  accent, not a mass. A bigger final burst rewards the last blow without a new effect.

## 3. Impact (reuse the `spark` triple)

| Step | Recipe | When | Size | Why |
|---|---|---|---|---|
| Flash | `hit-flash` (burst, `limewash`) | `hit.at`, life 0.034 s, held 2 (two frames) | 3.6, `least` 8 | The only near-white moment. It is 2 frames, so it never reads as a light source, and it is rationed to once per target every 0.33 s. |
| Burst | `hit-burst` (burst, `ochre`) | +0.033 s, life 0.067 s | 3, `least` 7 | Warm body of the hit, one drawing after the flash. |
| Wedges | `hit-wedge` (3 shards, `fire` and `ochre`) | +0.066 s, life 0.2 s | 1.6 to 2.4 | Accents flung along the blow. They show direction and leave by shrinking. |

- Total length is about 0.27 s: "gone in a quarter of a second".
- **For a new weapon,** change only the tones (`tones` per burst) and, if the weapon is heavy, add the crush
  ground set (`crowd-scoop` at contact, `shock-arc` at +1/30 s, `land-dust` at +0.05 s, `clod` at +0.033 s).
- **Do not** make the flash larger than its target. Do not add a ring around it.

## 4. Trail (reuse a `trailRecipes` row)

- **Shot:**
  - Body: copy `arrowStreak` (width 1.1, tail 0.9, head 0.12, tailPower 1.3, held 1) and the arrow's
    `span: [0.12, 0.03]`.
  - Landing: break with `then: [{ recipe: 'shot-break', at: 1, inherit: 'flight' }]`, which gives 2 pieces,
    gaps 0.25, thinning 0.7 per drawing and 14 frames.
- **Magic shot:** copy `boltComet`: width 3.2, bulge 0.15, `keep` 0.32 of the flight, and a companion 0.45 wide,
  1.6 px out, over 0.6 of the length. Break it with `comet-break` (3 pieces) and shed `comet-mote` dots at 0.999 of
  its life.
- **Swing smear:** copy `swordArc`: reach 3 frames, peak 4, break at 8, life 16, held 2, width 3.4, bias 0.5 and
  2 pieces. Emit it `3/60` s before the contact, so the reach is whole and the peak sits on the contact. Put its
  foot half a tile behind the striker so the figure stands over it.
- **Why:**
  - The head is the sharpest and the tail tapers to a point (logperch R14, and Riot's "leading tip is brightest").
  - A trail breaks into pieces instead of vanishing on impact. A trail that "vanishes abruptly on impact" is the
    common fault named in logperch R14.
  - It is a filled ribbon, not a stroke. ThorVG has no tapered stroke, and a filled outline batches with the
    particles of its tone.
  - Smears appear on only one blow in three under zoom 4. Otherwise a crowd turns into a field of crescents.

## 5. Death (reuse `thoughtDeath` for the thought; a variant for anything else)

| Piece | Recipe | Values | Why |
|---|---|---|---|
| Body breaks | `death-piece` | 5 (lean 3), ballistic 55–85 px/s, gravity 260, bounce, `settle: 'mark'`, 1.4–1.8 s, rime over void | The body visibly turns into the pieces. They land, and they lie as marks a moment (permanence), which lets the eye find where the kill happened. |
| Puff | `death-puff` | 2 puffs, swell 0.55 to 1.15, 0.4 s, `rime` and `rime.shade`, held 3 | A short, small cover for the moment the figure disappears. |
| Motes | `death-mote` | 4 dots, 0.9–1.5 s, `flow` [5, 0.06, 1.2], `blink` | A slow tail after the fast break: fast and slow elements contrasted. |
| Mark | `death-mark` and `death-mark-shard` | 20 s, ground tier, `still`, cap 40 and 80 with `replace` | Permanence, as in Bad North's stained soil or Vlambeer's corpses, but capped and oldest-out. |

- For a guardian, multiply by 3 (`thoughtDeath(seed, height, true)`).
- For a tree child, keep it tiny: `sprout-gone` (2 puffs of `linen`, 0.4 s) and `sprout-gone-speck` (3 specks,
  0.35 s). The rule book wants no alert and no memorial.

## 6. Pickup (reuse the magnet)

- `magnet-pull`: life 0.62. It lifts 9 px over the first 22 % of its life, hangs until 36 %, then is pulled along
  `magnetTravel = ((t - 0.36)/0.64)^2.4`, faster and faster. The arc is 0.28 of the way. Pieces are staggered
  0.07 s apart, three at most. It shrinks to 0.3 as it arrives and keeps `least` 12 px.
- `magnet-ring`: a flat two-tone `popRing`, 0.26 s, swelling 0.45 to 1.35, timed to the last piece's arrival.
- The count "+1" is shown by the interface at `magnetLands()`. Several pieces of one kind merge.
- **Why:**
  - Anticipation: the lift and the hang are a small wind-up, so the eye catches the icon before it moves.
  - Slow in and fast out: the accelerating pull reads as being drawn in by Odin, not merely moving to him.
  - One icon per unit carried, after Kingdom Two Crowns' "each coin is one coin in the bag". In Midgard, capped
    at three pieces per move.
  - The ring is the contact frame of the pickup.
  - No sound of its own, per the rule book.

## 7. Ambient smoke and embers (reuse the streams)

- `hearth-smoke`: wisp shape, 3.8 s, linear rise of 48 px, `sway` [5, 6, 1], `drift` 9, `wind` 13, `flow`
  [6, 0.05, 0.6], swell 0.45 to 1.68, tones `ash@160` and `shingle@160`, held 4, `fade: 'wisp'`. The stream rate
  is `wisps / 3.8` per second: a campfire keeps 3 wisps in the air, others 2.
- `ember`: dot, 0.9–1.4 s, a stream at 1.4 per second, stepping through `glass`, `fire` and `ash` at 0, 0.35 and
  0.8 of its life.
- **Why:** smoke is the slowest element and is held on fours. It is thin and see-through, so it never hides what is
  behind it. Embers cool through flat tones instead of glowing.

## 8. A reward or level moment

- Copy `level-leaf`: 5 lens leaves, 0.9–1.2 s, sway [4, 9], gilt and its shade, held 3, priority `Odin`, cap 20.
- Or copy `reward`: 28 shards and diamonds, ballistic 120–190 px/s, gravity 420, overhead, cap 60.
- **Why:** moments are rare, so they may be big and overhead. They are still flat gilt, never a glow or a light
  burst. Priority `Odin` keeps them under any load.

## 9. Something meeting the ground (`land-kick` through `groundThump`)

- `land-kick`: a `kick` shape, count 2 with `even: true` and `offset` 2.5, so one kick goes each way from the point;
  ease out 2.5 to 4 px, squash 0.45, swell 0.6 to 1.4, 0.26 to 0.34 s, held 3, ground tier, `Work` priority, cap 60.
- **Emit** through `groundThump(s, town, foot, seed, at, size, apart)` in `footfall-dust.ts`: it reads the footing
  (`footingAt`) and gives the ground's own tones (`bone` or `sand`, the shade at 175 and the lit at 205 alpha), or a
  few `step-fleck`s of snow, ash or water. At most six thumps a frame. `apart` widens the start so a kick shows on
  both sides of what landed (a load uses 6 px).
- **Why:** contact with the ground reads from a kick to both sides, not from a ring round the point (the user
  dislikes rings). It is the same material and look as the footfall dust, so the ground is one language.

## 10. A moment at a building (`finish-cloud`, `finish-cloud-under`, `finish-chip`, `finish-straw`)

- Cloud: four `puff`s (`uneven`, `aspect` 1.2) for a one-tile building and one more a tile, spread over the middle
  62 % of the two front edges and 0.1 tiles outside them, so they are sorted in front of the building. Each rises 10 to
  15 px (times its scale) leaning out by at most 0.22 rad, swells from 0.42 to 1.3 of a size of 10 to 12.5 px times
  the building's width in tiles (capped by its drawn height over 28 px, at least 0.55), lifted unevenly by up to 5 px,
  born within 0.07 s of each other; its shade twin is 2 px right and 1.5 down and 0.03 s late. Life 0.74 to 0.9 s,
  held on threes, stepped alpha at the end, drift 5 px. Tones are the ground's dust (`bone`, `sand`, `snow`, `ash`) at
  alpha 235.
- Chips: three (lean two), ballistic 70 to 110 px/s, from 0.55 of the drawing's height, two more of a shingle or slate
  roof. Straw: two flutters off a thatched or turfed roof.
- **Why:** the user wanted the finished moment "bigger and fewer in number, and should cover the building slightly".
  A few big puffs read as one event; their tops at uneven heights keep them from reading as a row of lobes. This is
  the only dust cloud at a building: the strokes of building keep small pieces.

## 11. A mark that lies a while (`snow-print`)

- `still: true`, ground tier, `replace: true` with a cap, `fade: 'shrink'`, life 3.2 to 4 s. A two-layer shape: the
  dent in the shade and its lip in the lit tone. `align: 'spin'` with spread 0 turns it to the burst's angle.
- **Ration** by the walker: Odin always; others at the footfalls that kick dust, and three in ten of those in a crowd
  view. A replace cap keeps the oldest giving way instead of the newest being dropped.

## 12. Gungnir thrown (one spear)

- The user, 2026-12-01: "really it should throw only one ... the throwing and then coming back is a bit not good
  either." One `gungnir-flight` from Odin's hand (29 px) to the far end of the line (6 px up), born at the cast's
  release with its life the engine's flight, carrying a strong short `gungnirWake` ribbon (2.6 px, the last 30% of
  the flight). Its `then` puts a `gungnir-bury` where it ends (the spear held on threes, shrinking away) and a
  `gungnir-break` of three cut pieces.
- Under it a `gungnir-streak` in the ground tier: a `line` ribbon from Odin to the end that grows behind the spear,
  holds and breaks in three.
- Each enemy run through gets one `gungnir-chip` at the engine's contact, the first of a throw at 1.9 times the size.
- His hand is empty while it flies; `gungnir-regrip`, two small two-tone cuts at the hand, marks Gungnir back.
- With reduced motion only the chips show, still.

## 13. Grasping roots

- Sample visible enemies the engine marked `heldFast`. Place a `root-seam` under the world and a `root-fork` in
  each target's standing row. Its hooked bark and pine silhouette grows from its own foot in 0.12 s, stays
  upright through the hold and contracts to the same foot over the next 0.28 s. Give foes already felled by
  the eruption a shorter picture.
- `root-earth` puts one or two bark flecks in flight just after the break, with drag, a bounce and
  `settle: 'mark'`. Keep the earth thin in the crowd by sampling only eight targets below zoom 3 and thirteen
  closer in. The split soil is enough with reduced motion.

## 14. War cry

- Use `cry-dash` below the units. Short gilt cuts travel along as many as seven bearings toward visible hastened
  children. Release two staggered groups, with the second starting partway down each path. Keep the dashes
  thin and short-lived so they read as direction through a melee.
- `cry-mark` is one still 4 px minimum two-tone pennant on the sampled child's flank. Follow the living child in
  its current depth row, with a life equal to the engine's haste. Keep up to twelve marks below zoom 3 or
  seventeen closer in. With reduced motion the pennants still give the full duration.

## 15. Mending pulse

- `mend-wave` sends six or fewer curved green and gilt leaves along bearings from Odin toward the mended
  children. Their `flow` is small so the outward movement still reads.
- `mend-leaf` starts at a mended foot, with up to 0.19 s of delay by distance. It rises 15–24 px and drifts
  with `flow: [6, 0.065, 1.4]` and a little sway. Use flat living green and its shade, with a delayed gilt leaf
  on every fourth sampled child and at Odin. Leaves draw on threes, clear in under a second and share a cap
  of 28. Sample at most 15 children below zoom 3 or 22 closer in.
- With reduced motion, `mend-still` puts a still leaf on the body for 0.4 s.

## 16. A boss's slam, summons, line of fire, chill and burn (no strokes)

The user, 2026-12-01: "Polish the bosses' skill effects. Right now they are a little odd: they feel too much like
vectors... Is a stroke outline really needed on an effect?" What read as "vector" before: a perfect ellipse of even
translucent red with a thin ring at its rim and twelve straight triangular teeth (`appendArc`, `lineTo`), a fill that
was the same circle scaled, a mark that appeared and vanished whole; on the strike, rocks standing up each over a
larger dark copy of itself (`erupt` over `erupt-under`), which reads as an outlined clip-art rock, and round dust puffs.

- **Danger mark** (`ground-telegraphs.ts`, `markRules`; shapes drawn directly, not particles, because the mark lives
  as long as the engine's wind-up): an uneven loop of eleven points (`stainLoop`, wobble 0.055) in `lava.shade` at
  alpha 118 whose edge is the blow's true radius; a feather 7.5% wider, leaning down-right, at alpha 64 so the edge
  reads soft without a line; the same loop in `lava` at alpha 168 scaled from 0.12 to 1 by the engine's fill time
  (smoothstep), so it touches the edge exactly on the blow; six crack wedges (`appendCracks`, `tone.ink` at 196) scaled
  in from the middle over the second half. Opens from 0.72 of its size in 0.1 s; broken off or run out, it shrinks
  away in 0.2 s. Progress is counted on twos. Its tones pale toward `plaster` by `0.45 * night`.
  **Why:** the boundary stays legible by tone contrast (shade stain against the ground, lit fill against the shade),
  which is what play needs; a stroke adds nothing a stain's edge does not already say.
- **Strike** (`boss-strikes.ts`, `breakGround`): `slam-flash` (the `stain` shape at 0.92 of the radius in the family's
  pale tone, two drawings, ground tier); `slam-scar` (the stain at 0.78, its lit tone lying toward the light, 1.5 to 1.8 s,
  shrinks); seven `slam-crack`s (`crack` shape, `emerge` from the middle, angle and length from the ground ellipse,
  0.38 to 0.7 of the radius); six places of `slam-chunk` (ballistic facets, bounce, `settle: 'mark'`); one `slam-wave`
  (nine `kick`s, `even`, `ring` at 0.72 of the radius, ground tier) in the ground's own dust (`footingAt`: bone, sand,
  snow, ash, or wet soil). Tones by family (`strikeTones`): thought earth (`soil`, `bone.shade`), frost rime
  (`rime`, `snow`, `water.shade` cracks), fire ash with `lava` seams plus `slam-tongue` (the `tongue` shape: two licking
  tips and a `glass` core, after the campfire) and `slam-ember` (round dots stepping `glass`, `fire`, `ash`).
- **Knock-back:** `groundThump` at each of Odin's thrown, 0.14 s after the blow (six at most).
- **Summons:** a smaller break at the boss's feet (no flash) and a small break (three cracks, one chunk) under each
  summoned, sixteen at most, found by `bornAt` equal to the cue's time.
- **Surtr's line:** each mark breaks small (three cracks, one chunk, no wave) and stands up tongues and embers.
- **A boss's fall:** a break of 1.3 tiles 0.22 s after the kill, as the body meets the ground; fire adds tongues.
- **Chill and burn** (`showAfflictions`): streams on the struck while the engine's `chilled` or `burning` holds, the
  nearest fourteen to Odin within twelve tiles: `chill-fleck` (rime facets, five a second, drop off), `burn-tongue`
  (seven a second, guttering) and `burn-char` (three a second). `attachment: 'body'`, `Crowd` priority; none with
  reduced motion.
