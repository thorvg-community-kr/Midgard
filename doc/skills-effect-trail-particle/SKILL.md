---
name: skills-effect-trail-particle
description: Use when adding, tuning or reworking any particle, hit effect, trail, smear, dust, debris, death, pickup or ambient effect in Midgard (GoldFantasy), or when an effect looks wrong (glow, round blobs, clouds that hide units, everything on top) or costs too much per frame. Covers the look rules, which tier and emitter to use, recipe fields with typical values, timing against the engine's contact, held frames, budget and caps, crowd rationing, reduced motion, a checklist and common faults with fixes.
---

# Effects, trails and particles in Midgard

Midgard is drawn with ThorVG vector shapes in a flat, painterly, two-tone look. Every small thing that is born, moves
and dies goes through one particle system in `packages/native-renderer/src/particles/`. A new effect is normally
**one or more rows in `particle-recipes.ts` plus one call to an emitter**, not new drawing code.

Read these before you change anything:

- `AGENTS.md`, the bullets **Particles**, **Look**, **Army combat**, **Sound of a fight**, **Carried resources**
  and **Movement without jitter**. The rule book wins over this skill. Quote the user's words when a rule changes.
- `references/midgard-system.md`: how the system works, file by file, with every recipe in a table.
- `references/recipes-cookbook.md`: starting values for dust, work chips, impacts, trails, deaths and pickups.
- `references/games.md`: what reference games do and what Midgard takes from them.
- `references/thorvg-fx.md`: the ThorVG project's effect demos (thorvg.demo.fx), what each ThorVG feature costs on
  the game's binding, and which of them fit the look. Read it before reaching for a mask, a blend method, a scene
  effect or a cached picture.

## 1. The look rules (never break these)

1. **Flat two tones, never glow.** A material's lit tone and its shade (`midgard-palette.json`; `fire`,
   `fire.shade`). No gradient, blur, additive blend, halo disc or light ring. A "bright" moment is the pale tone
   (`limewash`, `rime`, `bone`) drawn opaque for a frame or two, not light added on top.
2. **Palette materials only.** Name tones in recipes (`'sand.shade'`, `'iron'`, `'fx.ochre'`). The `fx.*` tones of
   `combat-paint.ts` (`tone`) are themselves materials. Do not write RGB literals where a material fits.
   `toneOf(rgb)` is only for colours handed over from the world (a stone's deposit, a tree's own leaf).
3. **Smooth cubic outlines, sharp only where truly sharp.** Shapes are closed cubic loops (`smoothLoop`, a
   Catmull-Rom spline through a few points). A shard's point, a leaf's ends and an arrow head may be sharp.
   Nothing else is spiky. No needle tips, no rows of round lobes, no rings around a light. Puffs are one uneven
   swell (`puff`: six points, never a cluster of circles). Small round things (embers, motes) stay round.
4. **Leave by shrinking, thinning or breaking.** `fade: 'shrink'` for masses, `'alpha'` (three flat steps) for
   dust, `'wisp'` for smoke. Trails break into pieces that drift apart (`trailRecipes.*.pieces`, `gaps`, `drift`).
   They never just fade out.
5. **Held drawings.** Masses are held on twos (hits, chips, deaths: `held: 2`), threes (dust, puffs: `held: 3`) or
   fours (smoke, slow leaves: `held: 4`). Only shots in flight and the magnet's pull move every frame.
6. **Draw order in tiers.** Ground marks lie under every unit. Standing pieces are depth-sorted with the world by
   their row of ground. Overhead is only for what must read over everything. Never put everything on the top layer.
7. **Size reads from Odin's view.** At zoom 1 a tree child is 11.4 px tall. At the usual zoom (about 1.4) it is
   16 px and Odin is 48 px. The view runs from about 2.46 to 12. A hit must read at the widest view, so use `least`
   (a minimum screen size) on anything that has to stay visible.
8. **The crowd is quiet. Odin and moments are loud.** A tree child's blow is two to four chips for a quarter of a
   second and never a number. Only Odin's blows get the large shaped effects and numbers. The view shakes only for
   big moments (`traumaRules`).
9. **Deterministic.** Randomness comes from `hash01` of the world seed, the burst seed, the particle index and a
   salt. Never use `Math.random`. Pass a seed derived from the event's serial.
10. **Never hide the fight.** Dust and smoke stay low and small next to the figures. They sit behind accents
    (`layer`), and a dust cloud never covers a unit's feet for longer than a few frames.

## 2. Decision steps for a new or reworked effect

### Step 1: Name the event and its clock time

Find the engine fact the picture reads. Effects only **read** the engine. Nothing visual may change rules or
timing, and nothing is saved.

| Event | Where it comes from | Time to use |
|---|---|---|
| A blow lands | `town.hits()` (`Hit.at` is the engine's contact) | `hit.at`, shifted by a ranged shot's late flight (`looseLate`) |
| A shot is loosed or lands | `shotsInFlight(town)` (`loosed`, `lands`), a spitter's `Monster.ready` | loose at `loosed`, arrive at `lands` |
| Work contact (chop, pick, mallet, shovel) | `TreeWorkEvent` (`event.at`, on `harvestTiming` or `hammerTiming`) | `event.at` |
| A tree's fall or making | `treeFallTiming`, `makingTiming` | `event.at + duration * share` |
| A kill, level, den, slam, heal | `town.combatEvents()` (`CombatCue.*`) | `event.at` |
| A resource moves | `town.behaviour.poolMoves` (`PoolMove`) | `move.at` |
| Fire and smoke | the hearth or ruin, every frame | a stream (`streamAt`) |

The contact frame is sacred. A blow's damage, sound and impact all land on the engine's contact (`swing.ts`,
`swingRules.shapes`). The effect's **peak drawing must fall on that time**. Anticipation goes before it. Smears are
born `3/60` s before the contact so that their reach is whole on it. A flash comes first, the burst a drawing later
and the debris a drawing after that.

### Step 2: Pick the tier and layer

- `ParticleTier.Ground`: flat on the earth under every figure. Use it for scoops, shock rings and marks that
  remain. Anything with `settle: 'mark'` drops to the ground group once it comes to rest.
- `ParticleTier.Standing`: the default. It is sorted with the world in the row of the burst's `foot` and drawn
  in front of every figure of that row. Use it for chips, dust, puffs, motes, shots and smears. To draw something
  behind a figure, give it a foot in the row behind (the smears use `striker.position - 0.5`).
- `ParticleTier.Overhead`: over everything. Use it only for moments meant to cover the scene (the `reward`
  fountain over Odin). A shot with `lofted: true` goes overhead only while its arc is higher than 17 px.
- `layer` within a group: 0 for dark masses underneath, 1 for the body, 2 for accents on top. Pair a dark
  `*-under` row with a light row of the same seed so they line up (`shard-ring` with `shard-ring-under`,
  `erupt` with `erupt-under`).

### Step 3: Pick the emitter (`particle-emitters.ts`)

| Need | Call |
|---|---|
| One burst at a ground point (most effects) | `burstAt(s, town, name, { foot, lift, dx, dy, angle, seed, at, change, tones, toneB, scale, ground, arc, flight })` |
| A burst that rides on a moving person | `burstOn(...)` (or `follow: id` in the burst) |
| Bursts spaced along a line | `burstAlong(...)` |
| Bursts scattered over a ground ellipse | `burstOver(...)` |
| A steady stream while something is in view | `streamAt(s, town, key, name, ratePerSecond, burst, phase)` |
| Part of a shaped effect | a `Spray` in a `Look` of `combat-effects.ts` (it calls `burstAt` and maps the combat tier) |
| A child burst when a particle reaches a share of its life | the recipe's `then: [{ recipe, at, inherit }]` |

Every emitter refuses a burst that is out of sight (96 px margin, 160 px for streams). Under reduced motion it also
refuses any recipe whose priority is `Work` or lower.

### Step 4: Write the recipe row

Start from the closest row in the table in `references/midgard-system.md` and change as few fields as you can.
Typical values in this look:

| Field | Typical | Notes |
|---|---|---|
| `count` / `lean` | 1 to 5 / 1 to 2 | `lean` is what survives when the pool is over half full. `lean: 0` means the burst vanishes under load (use it for decoration only). |
| `life` | chips 0.2 to 0.46 s, dust 0.4 to 0.75 s, deaths 1.4 to 1.8 s, smoke 3.8 to 4.5 s, marks 20 s | Ranges `[a, b]` are picked per particle. |
| `motion` | `ease` (a whole way run along `travel`), `ballistic` (px/s with gravity, can hit the ground), `flutter` (leaves) | Ballistic: speed 40 to 190, gravity 260 to 420. Ease: speed is the total travel in pixels (3 to 28). |
| `travel` | `pull` (small pull back first, for blows), `out`, `linear` (shots, smoke), `magnet` | |
| `spread` | 0.3 to 1.6 rad for a directed spray, 2.4 to 3 for all around | Use `even: true` for rings. |
| `squash` | 0.4 to 0.8 | Flattens vertical travel onto the ground's slant. |
| `size` | chips 1.6 to 3.6, puffs 2.2 to 7.2, sheet cuts `sheetScale` (0.19) | Pixels at zoom 1, or the shape's own units times this. |
| `sizeCurve` | `pop` (overshoot to 1.18 at t of 0.14 to 0.32, then down to `end`), `swell` (`start` to `end`), `shrink`, `steady`, `blink`, `magnet` | |
| `tones` / `toneB` / `steps` | two tones of one material | Use `steps` to pass through tones over its life (an ember: `glass`, `fire`, `ash` at 0, 0.35, 0.8). |
| `held` | 2, 3 or 4 | Required for everything except shots and the magnet. |
| `fade` | `shrink`, `alpha`, `wisp`, `none` | |
| `cap` | 20 to 360 | Per recipe base, alive at once. |
| `priority` | `Ambient` < `Work` < `Crowd` < `Blow` < `Moment` < `Odin` | Near Odin (8 tiles) a particle counts one higher. |
| `least` | 4 to 12 screen px | For anything that must read at the widest zoom. |
| `pales` | true for the combat look | At night, mixes toward `plaster` by up to 0.45. |

Per-burst overrides go in `change`. Fields that change how a particle is **posed** (the `posed` list in
`particle-motion.ts`: motion, travel, gravity, sway, wind, drift, align, curves, held, layer, tier, fade, trail, and
others) create a separate compiled row. Only 240 rows may exist in total. **Pass discrete values for posed fields**
(a handful of sizes or scales), never a continuous number per burst. Count, speed, size, spread and life are free.

### Step 5: Trails

A trail is a recipe with `trail: { name, spine, tone, light?, span? }` and `shape: 'none'` (or the shot's own
shape). The ribbon is one closed outline per piece, with sharp tips at both ends, held on twos, and it breaks into
pieces. Pick a spine:

- `flight`: the shot's own parabola. `span` is the stretch behind the head (the arrow uses 0.12 to 0.03).
- `landed`: the last part of a finished flight, for a `then` sub-emit with `inherit: 'flight'`.
- `arc`: an ellipse on the ground's slant about a shoulder (sword, axe, maul smears).
- `line`: a thrust.
- `ring`: a quarter ground ring that grows (`shock-arc`, four of them with `even: true`).

Tune the ribbon in `trailRecipes` of `trail-ribbon.ts`. `reach` is the frames until the whole length is drawn,
`peak` the frame of full width, `breakAt` the frame it breaks, `life` the frames until it is gone. `taper` holds the
width in px at zoom 1, the tail and head shares, the tip powers, `bulge` and `bias` (crescent). `pieces`, `gaps`,
`thinning` and `drift` shape the break. `companion` is a lighter ribbon offset to the outer side.

### Step 6: Budget, caps and crowd rationing

- The pool holds **2048** particles (`particleBudget.capacity`).
- While the pool is more than half full, a burst of priority `Blow` or lower keeps only `lean`. If `lean` is
  unset, it keeps half of `count`, rounded up.
- When the zoom is under 3 (a wide view), a burst with more than one particle makes 0.6 of its count, each 1.15
  times larger.
- When the pool is full, a new particle replaces the lowest-priority live one below its own priority, the one
  nearest its end.
- Crowd rationing, which you must keep for any per-blow effect:
  - flash at most once per target every 0.33 s (`flashGap`);
  - tint at most once per target every 0.33 s, and in a crowd view only one blow in three gets the impact frame
    (`impactRules`, `tintGap`);
  - smears appear on one blow in three when the zoom is under 4 (`smearRules`);
  - health bars show only within six tiles of Odin.
  - Any new per-blow effect needs a rationing rule of the same kind.
- `combat-effects.ts` has its own ceilings for shaped effects: 40 effects, 480 pieces and 40 sorted parts. Its
  `importanceOf` decides what is evicted first.

### Step 7: Reduced motion and accessibility

- `Ambient` and `Work` particles are never born under reduced motion, and those already alive end.
- `hit-flash` is skipped. Shots are not loosed (the impact still shows). The magnet does not fly; only the count
  shows. The view does not shake.
- Flashes stay under three a second per target, which follows the WCAG 2.3.1 limit (see `references/games.md`).
- A new effect must decide its reduced-motion form explicitly. That form is either nothing, or one still drawing
  of its peak.

### Step 8: Verify

- Use the gates of the GoldFantasy checkout: `npx tsc` and `npm test` (`tests/regression`). Never run pnpm there.
  `tests/regression/particles.test.ts` and `tests/regression/trail-ribbon.test.ts` cover the system. Add a test only
  for a rule that would fail if your change were reverted.
- Look at the effect in a headless browser with `--mute-audio` and the WebGL flags of `AGENTS.md`. Check the
  widest zoom (about 2.46), the usual zoom (1.4 to 2) and the closest zoom (12), by day and at night. Check a crowd
  of 160 against 250 in the Combat Simulator preset.
- Measure: `particleCensus(s)` for live particles by recipe, `particleNodes(s)` for shapes and groups sent, and
  `ParticleSystem.dropped` for particles the budget refused.
- For a frame's cost in the real app, `node studies/perf/frame.browser.mjs --roots BEFORE,AFTER` (scenes `rain`,
  `dusk`, `fight320`, `levelup` and others), the two trees taken in turn; one run of one tree varies by a couple of
  milliseconds. For a ThorVG feature on its own, `node studies/thorvg-fx/bench.browser.mjs`.

## 3. Checklist

- [ ] The effect reads an engine fact and its peak drawing lands on that fact's time (the contact).
- [ ] Every tone is a palette material, there are two tones per material, and nothing glows, blurs or is additive.
- [ ] Outlines are smooth cubics. Sharp tips appear only where the thing is truly sharp. There are no lobes and no
      rings around a light.
- [ ] `held` is 2, 3 or 4 (shots and the magnet are the only exceptions).
- [ ] It leaves by shrinking, stepped thinning or breaking, never by a smooth fade.
- [ ] The tier is right: ground marks under units, standing sorted by its row, overhead only for real moments.
      Dark `layer` 0 lies under the body and accents are on 2.
- [ ] `cap`, `lean` and `priority` are set. A crowd effect is `Crowd` or lower and has a rationing rule.
- [ ] It reads at zoom 2.46 (use `least` where needed) and does not swamp zoom 12.
- [ ] Reduced motion is handled.
- [ ] The seed comes from the event's serial, not `Math.random`.
- [ ] Posed fields in `change` take only a few discrete values.
- [ ] It does not hide a unit's feet or face for more than a few frames.
- [ ] Night: `pales: true` for combat-look recipes.
- [ ] No sound of its own unless `AGENTS.md` says so. Blows sound on the contact, from `game-combat-sound.ts`.
- [ ] Every new player-facing string, if any, has a Korean entry in `packages/localization`. Effects normally have
      none.

## 4. Common faults and fixes

| Fault | Why it happens | Fix |
|---|---|---|
| A dust or smoke cloud hides the units | The puff is too big, lives too long, or sits on `layer` 2 or overhead | Keep `size` at 7.2 or less and `life` at 0.75 s or less for blow dust. Put it on `layer` 0 or 1 in the standing tier. Use `squash` 0.4 to 0.5 and a low `rise`. Use `fade: 'alpha'` so the last quarter steps thinner. For hearth smoke, `ash@160` is the most see-through tone allowed. |
| Round blobs, or a "cluster of balloons" | Circles stacked as smoke, or a `dot` used for a mass | Use `puff` (one uneven swell) with `uneven: true`, two tones (dark under, light over, offset by `delay` and `dx`). Keep `dot` for embers and motes under about 1 px. |
| Everything on the top layer, effects floating over trees and roofs | `ParticleTier.Overhead`, or an effect node added to `combatLayers(s).effects` for a standing thing | Use `Standing` with the right `foot`, so the row sorts it. Use `Ground` for things that lie on the ground. Use overhead only for shots higher than 17 px (`lofted`) and real moments. |
| Glow or a light look | A pale colour at partial alpha over a large area, a ring around a bright point, or an attempted additive blend | Make the bright part a small opaque pale shape held for 2 frames (`hit-flash`: 2 frames, `least: 8`). A flash larger than its target is wrong. |
| Strobing in a crowd | Every blow flashes or tints | Ration it per target (0.33 s) and per crowd view (one in three). |
| An effect lands before or after the hit | Using `town.clock()` instead of the event's time, or a smear born at contact | Use `at: hit.at` (plus `late` for shots). Start anticipation pieces earlier (`hit.at - 3/60`). Check against `swingRules.shapes` contact shares. |
| A trail that pops off on impact | The recipe has no break | Add `then: [{ recipe: '<name>-break', at: 1, inherit: 'flight' }]` with a `landed` spine and `pieces` 2 to 3. |
| High per-frame cost | Bursts that are not held (re-sent every frame), many distinct tones, or many changed posed rows | Set `held`. Reuse named tones, since the tone table is capped at 1024 and buckets are per tone. Give posed fields discrete values. Check `particleNodes` and the ThorVG frame time with the census. |
| High cost while the view moves | ThorVG prepares every shape again when the world's matrix changes; cubics cost it about 3.5 times straight steps (`references/thorvg-fx.md`) | For many soft outlines, lay the curve as short straight steps (as the shadows do). Fade by opacity, which costs nothing, not by rebuilding. A picture costs nothing to move but blurs when zoomed past its texels. |
| Reaching for bloom, haze or a light that glows | The ThorVG demos do it with blur, colour dodge and additive blends | Not in this look. Light is a soft disc that lifts the night (`world-vision.ts`), shadow a flat tone; see `references/thorvg-fx.md` for what fits. |
| Particles vanish in big fights | `lean: 0`, a low priority, or a low cap | Raise `priority` only if the effect carries game information. Otherwise accept it. The main mass must be the first shape or tone listed, because lean keeps the first particles. |
| Spiky or jagged shapes | A polygon without smoothing, or many sharp corners | Use `smoothLoop(points, sharpIndices, tension)` with one or two sharp indices. |
| Shake on ordinary blows | Adding trauma per hit | Only `traumaRules` cues shake (horde, slam, den, guardian's fall). The most is 6 px, scaled by trauma squared. |
| A "tree child died" effect that alerts | A big burst or a notice | Losses are `sprout-gone` (a tiny puff and specks, 0.35 to 0.4 s) and nothing more. |

## 5. Credits

The look grammar (main mass plus offset companion, small warm accents, negative space, breaking instead of fading,
holds on 2s and 3s), the timing tables and several of the classic-principle sources were taken from the logperch
branch's research and look guide. They are read-only, at
`/home/soon/orca/workspaces/GoldFantasy/logperch/docs/superpowers/research/2026-11-07-game-vfx-research.md` and
`docs/superpowers/specs/2026-11-08-aurum-fx-look.md`. Midgard's own rule book is stricter or looser in places. For
example, it allows stepped alpha for dust and smoke, which the logperch guide forbids. Where they differ,
`AGENTS.md` wins.

The cost measurements of ThorVG features and the technique table come from reading thorvg.demo.fx
(https://github.com/thorvg/thorvg.demo.fx, MIT licence, copyright 2026 ThorVG Project); no code was taken from it.
