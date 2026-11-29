# Reference games and principles for Midgard's effects

Midgard is a crowd fight seen from far above: up to 160 tree children (about 16 px tall at the usual zoom)
against 150 to 250 monsters, drawn in flat two-tone vector shapes. The references below were chosen because they
deal with **small units in large numbers**, a **flat or stylised look**, or the **feel of a hit** without realism.

How to read this file:

- **Sourced** means the claim is in the linked page, which was fetched on 2026-11-30 unless it says otherwise.
- **(search summary)** means the page itself could not be opened, and only a search result's summary was seen.
- **Inference** marks my own reading of the game (from general knowledge of how it plays), not a published
  statement.
- **Take** is what Midgard should adopt, with the place in the code where it applies or already applies.

---

## Bad North (Plausible Concept, 2018): the user's reference for units

**Sourced:**

- "The core value behind the art of Bad North is readability." Because the combat is a hidden simulation,
  "everything that happens in the combat needs to be visible and understandable." Players "can hear every clash
  of swords and arrow impact", and you can "see and hear when arrows strike a shield." The sound is "more quirky
  than realistic", treating the battle as a diorama. (Nintendo UK interview, 2018.)
- "Every kill colours the soil red with blood", and after a battle "you'll be able to see the devastation the
  attack had on your island, even if you survive." (Gamereactor preview, 2017.)
- The team's aim was "making good 'gamefeel' in simplified strategy games." (Game Developer, video interview;
  the text does not detail techniques.)

**Inference:** the units are tiny and almost featureless, so every hit and death is told by a short, high-contrast
mark plus a sound rather than by detailed animation. The island is a small diorama, so effects stay inside it and
never cover the view.

**Take:**

1. Readability first. Every blow is a mark that says it landed (`crowd-chip`, `hit-burst`), and every shield
   block reads differently. Combat-look blocks have their own chevron (`block()` in `combat-effects.ts`).
2. Permanence on the ground. Deaths leave a mark that stays (`death-mark`, 20 s, capped at 40, oldest out). This
   is Midgard's version of the stained soil, in ash and rime instead of blood.
3. Sound carries as much as the picture. Blows sound on the contact frame, by weapon (rule book, "Sound of a
   fight").

Sources: [Nintendo UK interview](https://www.nintendo.com/en-gb/News/2018/April/Interview-Taking-on-hordes-of-invading-Vikings-in-Bad-North-1368315.html),
[Gamereactor preview](https://www.gamereactor.eu/?p=42425),
[Game Developer: Richard Meredith on gamefeel](https://www.gamedeveloper.com/design/-i-bad-north-s-i-richard-meredith-talks-about-making-good-gamefeel-).
A Medium interview with Stålberg and Meredith
([link](https://medium.com/subpixelfilms-com/a-minimal-brand-of-madness-oskar-st%C3%A5lberg-and-richard-meredith-on-the-development-of-bad-north-514d5cf1a7a1))
returned HTTP 403. From its search summary only, it links the look to the minimalism of Revenge of the Titans.

## Kingdom Two Crowns (Raw Fury, Noio, Coatsink, 2018)

**Sourced:** "each coin is one coin in the bag, and not a number on your screen." The money pouch is "a result of
a '1:1' design methodology." Pixel art was chosen for its "'impressionist' feel": the player fills in the details.
(Game Developer, 2019.)

**Inference:** coins are physical objects that arc, drop and are picked up in the world, so wealth is felt rather
than read. Effects are minimal: a coin's glint and its arc do the work of a counter.

**Take:**

1. Resources you gain are things you see move (`resource-magnet.ts`: the resource's own icon lifts, hangs and is
   pulled into Odin). Keep it close to one to one, but capped: at most 3 pieces per move (`magnetRules.pieces`),
   since a crowd moves many at once.
2. Prefer an impression to detail. A chip of a few pixels in the right two tones reads better than a detailed
   particle at 16 px units.

Source: [Game Developer: Kingdom Two Crowns and the practical intersection of pixel art and roguelike design](https://gamedeveloper.com/design/-i-kingdom-two-crowns-i-and-the-practical-intersection-of-pixel-art-and-roguelike-design).

## They Are Billions (Numantian Games, 2017)

**Sourced:** Unity "was impossible to move smoothly" with "as little as 400 units", so the studio built its own
engine. The count grew "First it was 2,000, then 5,000, 10,000, 20,000", and later "up to 30,000"; later stages
are described as having "tens of thousands" on screen. (GamesBeat.) The studio's announcement and the GOG page
give 20,000 (search summary).

**Inference:** the horde reads as a mass and texture, not as individuals. Per-unit effects must be close to free,
and an individual death is a small mark rather than a show.

**Take:**

1. Budget per crowd, not per unit. Midgard has a fixed pool of 2048 particles, per-recipe caps, `lean` counts over
   half load and lower priority for crowd effects (`particle-budget.ts`). Odin's effects are kept first.
2. Batch by tone. Midgard draws one outline per tone per depth per row (`particle-draw.ts`), not one node per
   particle.
3. Never ask everyone about everyone. The same rule is in the rule book for the simulation (`nearby-units.ts`).

Sources: [GamesBeat: The making of early access hit They Are Billions](https://gamesbeat.com/the-making-of-early-access-hit-they-are-billions/),
[Numantian announcement (search summary)](https://numantiangames.com/News/2017-05-31-new-game-they-are-billions/).

## Vampire Survivors (poncle, 2022)

**Sourced, but from players and patch notes rather than the developer:**

- The game has an option to hide damage numbers, and a later patch made it also hide recovery numbers (patch
  0.9.105, search summary).
- It has a "Flashing VFX" option, and patch 1.7.0 "removed various flashes when Flashing VFX is disabled"
  (search summary of patch notes).
- In a Steam thread on eye strain, players advise turning off "flashes in the settings" and damage numbers. One
  writes that the screen "is a 60 FPS strobe light."
- Players report that turning damage numbers off reduces late-game slowdown. This is anecdotal.

**Inference:** with hundreds of enemies dying per second, the screen becomes noise unless the number of flashes
and numbers per second is controlled. Making them optional shows they were found to be too much for some players.

**Take:**

1. Ration flashes and numbers by default instead of offering them as options. Midgard already does this:
   `flashGap` 0.33 s per target, an impact frame on one blow in three in a crowd view, and numbers only for Odin's
   own blows and the blows he takes.
2. Keep reduced motion strict. No ambient or work particles, no flash, no shake.

Sources: [Steam discussion "Blurry vision problems"](https://steamcommunity.com/app/1794680/discussions/0/3194745173775130766),
[Vampire Survivors 1.7.0 patch notes (search summary; page returned 403)](https://primagames.com/tips/vampire-survivors-1-7-0-patch-notes),
[Family Gaming Database accessibility page (search summary; page returned 403)](https://www.familygamingdatabase.com/accessibility/Vampire+Survivors).

## Pikmin (Nintendo, 2001 to 2023)

**Sourced:**

- Leaves were put on the creatures' heads "to help the small creatures visually stand out", and "color ended up
  being the big differentiator" between kinds. (Digital Trends, on the original designs.)
- For Pikmin 4: "We wanted to emphasize how small Pikmin were by showing how the world looks to them." The sound
  team used "sounds that remind players of the smallness of Pikmin." (Nintendo, Ask the Developer, Part 3.)

**Inference:** a lost Pikmin is shown by a small ghost rising, in the colour of its kind, and a small sad sound.
The loss is clear but brief, and the crowd keeps moving.

**Take:**

1. Identity comes from silhouette and colour, not from effects. Effects must not cover the tree children's heads.
   Keep dust low (`squash`, small `rise`).
2. A small unit's loss is a small, quick mark: `sprout-gone` and `sprout-gone-speck`, 0.35 to 0.4 s, with no
   alert. That is the rule book's requirement too.
3. Smallness is part of the charm. Scale effects to the 11.4 px child, not to Odin.

Sources: [Digital Trends: Pikmin almost looked way different](https://www.digitaltrends.com/?p=3392163),
[Nintendo: Ask the Developer Vol. 10, Pikmin 4, Part 3](https://www.nintendo.com/us/whatsnew/ask-the-developer-vol-10-pikmin-4-part-3/).

## Dead Cells (Motion Twin, 2018)

**Sourced:**

- Critical hits "freeze the game for 1 frame," followed by a brief slowdown, a blood spray and a specific impact
  sound. The team uses "a lot of particles, stop frames, slow downs" borrowed from fighting games, naming
  "Street Fighter 4, Blue Blaze or Mark of the Wolves". (80.lv interview.)
- The attack animations are essentially poses, and "we use VFX to give them a sense of movement, force and
  power." Animation starts from as few keyframes as possible, and in-betweens are added only after it reads.
  (Thomas Vasseur's pipeline article, Russian translation on Habr; the English original is on Game Developer.)

**Take:**

1. Pose to pose, with effects carrying the motion. Midgard's tree children play authored keys, with the contact
   key on the engine's contact. The smear (`smear-*`) supplies the motion between poses.
2. Contact hold. Midgard holds the striker on its contact pose for 0.055 s (0.09 s for a heavy blow) through
   `afterContact`, without stopping the world. A global hit-stop is prepared but off (`feelRules.hitStop = 0`).
   In a 160-unit crowd, a freeze per blow would stop the game constantly. If it is ever used, use it only for
   Odin's crits.
3. Heavy blows get extras. Crush and crit are bigger (`hit-response.ts` `heavy`, the crush ground set).

Sources: [80.lv: Interview with the developers of Dead Cells](https://80.lv/articles/interview-with-the-developers-of-dead-cells),
[Habr translation of Vasseur's 3D-to-2D pipeline article](https://habr.com/post/416589).

## Vlambeer: "The art of screenshake" (Jan Willem Nijman, 2013)

**Sourced:** the talk's steps, as listed in a University of Bayreuth course slide:

> Basic Animation and Sound; Lower Enemy HP; More Shooting / Enemies; Bigger Bullets; Muzzle Flash (First Frame
> is a Circle); Faster Bullets; Less Accuracy; Impact Effect; Hit Animation; Enemy Knockback; Permanence
> (Corpses); Camera Lerp; Camera Position; Screen Shake; Player Knockback; Sleep (Pause Game on Hit); Gun Delay;
> Strafe; More Permanence (Bullet Shells); More Bass to SFX; Super Machinegun; Random Explosions; Faster Enemies;
> More Enemies; Even higher rate of fire; Camera Kick (Opposite Direction of Shoot); Bigger Explosions; Even More
> Permanence (Smoke); Meaning (Game Over Screen).

Game Developer quotes two of them: shaking the screen "slightly in the opposite direction of the player's
gunfire" and "a 33% chance of enemies exploding harmlessly on death."

**Take (and what not to take):**

1. Take:
   - **Impact effect:** the spark triple.
   - **Hit animation and knockback:** `hitReaction`, a recoil of 2.9 or 4.6 px over 0.22 s.
   - **Permanence:** death marks, clods and pieces that settle as marks, all capped.
   - **Muzzle flash, first frame:** a shot's first drawing is its full shape. The flash is the single pale
     drawing of `hit-flash`.
2. Do not take:
   - **Screen shake on every hit.** In Midgard the view shakes only for big moments (`traumaRules`, at most 6 px)
     and never with reduced motion. Nijman's game is one hero against few. Midgard's crowd would shake all the
     time.
   - **Sleep per hit.** Same reason. See Dead Cells above.

Sources: [Bayreuth course slides, "GxD 10 Game Feel" (PDF)](https://medienwissenschaft.uni-bayreuth.de/wp-content/uploads/GxD-10-Game-Feel.pdf),
[talk video](https://www.youtube.com/watch?v=AJdEqssNZ-U),
[Game Developer summary](https://gamedeveloper.com/design/vlambeer-co-founder-shares-advice-on-building-better-action-games).

## Disney's twelve principles, applied to effects

**Sourced:** the principles are from Johnston and Thomas, *The Illusion of Life* (1981), as summarised on
Wikipedia.

| Principle | In Midgard's effects |
|---|---|
| Squash and stretch | `sizeCurve: 'pop'` overshoots to 1.18. `thin` flattens a streak. `hitReaction.squash` acts on the struck figure. |
| Anticipation | `travel: 'pull'` pulls back 6 % before the burst. The magnet lifts and hangs before the pull. Smears start 3 frames before contact. A guardian rises before it strikes. |
| Staging | Tiers and layers (ground under units, accents on top). Only Odin's blows are large. A flash is rationed so the important one reads. |
| Straight ahead and pose to pose | Held drawings (`held` 2 to 4). Trails are posed per drawing (`trailPose`). |
| Follow through and overlapping action | Pieces fly on after the hit. The light puff trails the dark by 0.04 s. Trails break and drift. Clods bounce once. |
| Slow in and slow out | Ease-out travel. Swell. `magnetTravel` accelerates (slow in). The shock ring grows by `outExpo`. |
| Arcs | Shots bow (arc 0.08 to 0.22 of the way). The magnet's pull curves (0.28). Smears are arcs about the shoulder. |
| Secondary action | Rime off the brow (`crowd-rime`), motes after a death, gold leaves drifting down. |
| Timing | Flash 2 frames, burst 4, wedges 12. Chips 0.25 s, deaths 1.4 to 1.8 s, smoke 3.8 s. |
| Exaggeration | `least`: a hit never shrinks below a few screen pixels at a wide zoom. |
| Solid drawing | Two-layer facets (lit face, shaded underside). |
| Appeal | Flat two-tone, smooth cubic shapes, no glow. |

Source: [Wikipedia: Twelve basic principles of animation](https://en.wikipedia.org/wiki/Twelve_basic_principles_of_animation).

## Classic VFX craft (gathered by the logperch research, not re-fetched here)

The logperch branch's survey (`docs/superpowers/research/2026-11-07-game-vfx-research.md`, sections 2.1 to 2.5)
gathered these sources. I took the claims from it and did not re-open the pages, so treat them at the confidence
that document gives.

- Riot's VFX guide, summarised by VFX Apprentice:
  - one primary element gets the highest contrast;
  - avoid 0 % and 100 % value;
  - peak within the first quarter of the life;
  - "if it feels long, it is too long";
  - the leading tip is the brightest.
  - Link: [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips).
  - Midgard follows this: the `pop` curve peaks by 0.32 of the life, chips last 0.25 s, the arrow's head is
    sharper than its streak.
- A stylised explosion breakdown: the instant flash is 2 to 3 frames, and layer starts are offset by 2 to 3
  frames. Link: [realtimevfx](https://realtimevfx.com/t/stylized-frag-launcher-explosion-overwatch-inspiration-breakdown-posted/1894?page=2).
  Midgard's spark has flash, burst and wedges 2 frames apart.
- Eiserloh's trauma model, where shake is trauma squared. Link:
  [GDC 2016](https://gdcvault.com/play/1023146/Math-for-Game-Programmers-Juicing). Bevy's reference shake is linked
  from logperch at [bevy.org](https://bevy.org/examples/camera/2d-screen-shake/). Midgard's `worldShake` uses
  trauma squared times 6 px, decaying 1.5 per second.
- Sakurai on hit-stop: the attacker and the victim freeze together, scaled by damage and capped. Link:
  [Source Gaming](https://sourcegaming.info/2015/11/11/thoughts-on-hitstop-sakurais-famitsu-column-vol-490-1/).
  This is the reference if `feelRules.hitStop` is ever turned on.
- WCAG 2.3.1: no more than three flashes a second. Link:
  [W3C](https://www.w3.org/WAI/WCAG21/Understanding/three-flashes-or-below-threshold.html). Midgard's `flashGap`
  of 0.33 s per target keeps each target at or under three.
- Trails are filled ribbons that taper and age out, rather than cutting off on impact (logperch R14, after Unity's
  TrailRenderer). Midgard's `trail-ribbon.ts` builds them as one closed outline with sharp tips.

The logperch look guide (`docs/superpowers/specs/2026-11-08-aurum-fx-look.md`) is also the source of Midgard's
grammar:

- a main mass plus an offset companion;
- three to seven small warm accent shards per burst;
- negative space and broken rings;
- calligraphic shapes with sharp tips;
- masses held on 2s and 3s;
- breaking instead of fading.

## Considered but not used

- **Northgard (Shiro Games).** The only lead was an interview with Shiro Games on Tom's Hardware Italia
  ([link](https://www.tomshw.it/videogioco/intervista-a-shiro-games)), which returned 403. Its search summary says
  visibility matters most in an RTS and that assets not central to play should be kept discreet. That fits
  Midgard, but I could not read the page, so no claims about Northgard's effects are made here.
- **Hades (Supergiant).** The 80.lv piece on its effects
  ([link](https://80.lv/articles/a-behind-the-scenes-look-at-the-effects-in-hades)) contained only an introduction
  naming the VFX and UI artist Josh Barnett. No developer statement about technique or readability could be read,
  so nothing is claimed.
