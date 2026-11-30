# Character unit rig

Every tree child in the game uses the same left-hand WebCanvas rig. A portrait supplies the head, a role supplies the cut of the clothes, the birth tree supplies the dye, and the inventory supplies the held and worn equipment. The renderer draws the same setup in a new game, in a loaded world, on an editor map, and in the Combat Simulator.

## Cast and loadouts

| Type | Garment | Starting equipment shown in the rig |
| --- | --- | --- |
| Worker | Straight tunic | Wooden axe, pick, mallet, and shovel as used |
| Warrior | Slightly broader hem | Spear, axe, or sword |
| Archer | Straight tunic and an open shoulder line | Bow, string, arrow, and quiver |
| Mage | Flared robe | Staff with a crowned head and a casting pose |
| Breaker | Broadest hem | Club with a heavier stroke |

The renderer reads the saved calling, the tree species in `Person.loot`, and the inventory slots. Equipment make follows the item tier. The worker draws the tool used for the current job. Shield training equips warriors and breakers with round shields. A raised shield remains in the free hand beside their weapon. When both hands work a pick or shovel, the shield sits on the back. [Unit types](../../packages/engine/src/unit-types.ts) · [Birth gear](../../packages/engine/src/sprout-gear.ts)

Every role uses warm white cloth (`folkOat`) across the skirt and sleeves. Green fir gives a moss-green accent, russet fir a muted red, snow tree a slate blue, and dead snag a warm grey-brown. The dye covers the small bodice, shoulder cape and hem trim. The shield face blends the dye with shaded linen, and its rim follows the shield's material.

The plain tunic ends just above the feet. A shaded lining follows the split and covers the upper leg. The rounded leading edge of each foot is part of the leg contour, so it reads as a small toe beneath the cloth.

The plain tunic ends just above the feet. A shaded lining follows the split and covers the upper leg. The rounded leading edge of each foot is part of the leg contour, so it reads as a small toe beneath the cloth.

The first upgrade for a role adds a short shoulder cape in its birth tree dye. Busy Workers, the role's strength choices, and melee or mage training all give the cape to the units they affect. Existing units put it on immediately and new units are born wearing it. Saved upgrades restore it when loading. [Level choices](../../packages/engine/src/odin-perks.ts)

The world seed and person ID select one of the same twelve portrait indices. Six male and six female portraits include swept hair, curly crop, side part, bun, tied hair, low knot, plait, hood, and headscarf. The facial hair includes a full grey beard, a shorter flaxen beard, and an elder's moustache. The portrait chooses the body proportions independently of the role and tree dye. Appearance is derived from the existing save fields. [Portrait catalog](../../packages/native-renderer/src/sprout-modular-portrait.ts)

The male figures use the original proportions. The supplied cloak and skirt reference guides the female figure. Its bodice, belt and shoulder cape are 24% narrower, and the upper body is shorter above the belt. The fitted neckline brings the head down with it. The skirt opens toward the hem for a rounded triangular silhouette. The head contours, gear grips and foot placement use their existing art and action keys.

## From reference to asset

1. Use the Midgard lineup to establish the profile, the head-to-body ratio, and the costume silhouettes at game scale. The pilot's ImageGen reference and prompt are in the sibling Build checkout under `src/Vector/characters/goldfantasy_tree_child`.
2. Draw the body, arms, legs, and clothing as closed cubic paths. Use large, rounded shapes and keep the collar, shoulder, cuff, hip, and ground registrations in view while drawing. The ankle and toe belong to one leg outline. The long skirt hides the upper leg, with the tip of the foot visible under it.
3. Trace the pilot's head in Aurum and reduce the hidden handles by hand. The trace used three colors on the original `270×197+899+17` crop, detail `0.44`, and smoothness `0.76`. The final head uses three fills and 23 anchors. Five anchors were removed under the face with 99.99% silhouette agreement at crop size. The face and ear share a single outline, the hair fills the back of the head, and a separate neck seats the head above the bodice. The other heads reuse the Midgard head contours registered to this neck and eye line.
4. Edit `tree-child.aurum` or import the source `tree-child.svg` with the Aurum importer in the Build checkout. Keep the ground point at authoring coordinate `(105, 190)`. The baker stores the cubic coordinates relative to that point. [Aurum baker](../../studies/sprout-rig/import-art.ts)
5. Inspect the stood figure at about 16 screen pixels and in an enlarged view. Keep the eye, hair mass, hem, and held-item silhouette readable in both views.

Keep an existing portrait's index when swapping its contours. Put the nape behind the torso and fit the visible face and ear to the common head registration. Set a role's hem flare in `wardrobes` and keep the shared waist anchors. Author each hand tool around its grip, then mount its art, carry bearing, and contact pose using the item's visual name.

## Skeleton and paint order

The hips parent the two legs, the torso, and the skirt's hem joint. The torso parents the head, both sleeve joints, both wrist targets, the cape joint, and the equipment socket. The motion solver drives those joints from keyed poses and blends. The art resolver chooses the paths and paints them in order. [Motion solver](../../packages/native-renderer/src/sprout-modular-motion.ts) · [Art resolver](../../packages/native-renderer/src/sprout-modular-art.ts)

- Fit each cuff to its wrist target. Paint the far arm, the tool it holds, and the torso in that order. Paint the near sleeve above the bodice and the mantle over the near sleeve. Paint long hair and nape shapes behind the shoulder. Keep the neck in the torso and the face in front of the back of the head.
- Copy the exact left and right waist cubics into the bodice, belt, and skirt. The anchors and handles around the belt are stationary in torso space. Blend only the points below it toward the hem joint. Widen the skirt and its trim with the same rest-space map.
- Author the cape's shoulder seam as the first two cubics of `shoulder-cape`. The baker stores the remaining fold from `cape-tail`; the game builds the tail using the shared shoulder cubics. Rock the loose section around the cape joint below that seam.
- For the female body, fit the sleeve and cape roots through the same rest-space map as the bodice and fixed cape seam. Aim each slim sleeve at its keyed wrist, taper the hidden upper legs under the fitted waist, and retain the same number of cubics.
- Bind a tool to the working wrist. The other hand follows the same haft on two-handed poses. The bow uses the left hand for its stave and the right hand for its nock. Place the bow and string behind the head in the paint order to keep the face readable. Shape the short axe so its cutting edge leads into the target. Keep the hand, handle, and cutting edge clear of the head and the free hand through the large swing.

## Motion and contacts

`world-sprouts.ts` selects one skeletal action from the simulation. Walking and running cycle through both steps with a common endpoint. A birth uses the compress, lift, and settle of the hop. Lift the front hem briefly during the hop while the cape and back cloth follow through. The front and back of the cape remain attached at the shoulder as it settles.

Work and combat use the simulation's contact clock. The pose time passes through `cueTo` so the axe meets the tree on the felling cue, the blade or hammer lands on the work or attack cue, and the bow and staff reach their release pose at contact. The shovel plants at ground height on its work cue. A large stroke rises on the target side, clears the face on the way down, and retains that clearance when changing actions. The cape lifts with the swing and settles with a delayed return. The renderer reads the simulation's attacks, work rates, and items to select and time these poses.

Each tool stroke records its target, tool, contact, and last frame. A construction stroke credits work at contact. The worker keeps their feet and aim through the recovery keys, then steps to the new road front or follows the next order. An axe or pick keeps its follow-through when it breaks a source or frees a load for pickup. [Tool strokes](../../packages/engine/src/work-stroke.ts)

Wounded allies within 2.5 tiles of a finished friendly campfire rest and recover 12.5% of maximum health each second. They return to their feet when healed, given a move, or approached by a hostile. The tree child lowers its hips, keeps both feet planted, and folds its hem over its lap. Odin folds his cloak below the shoulder seam and keeps Gungnir upright beside him. [Campfire recovery](../../packages/engine/src/campfire.ts)

Anticipation and follow-through use the LottieFiles motion design guidance. The shared anchors and depth draw on Rive's shape and constraint references. [LottieFiles motion design](https://github.com/LottieFiles/motion-design-skill) · [Rive shape binding](https://github.com/BowTiedSwan/rive-skills/blob/main/references/rive-manipulating-shapes.md) · [Rive constraints](https://github.com/BowTiedSwan/rive-skills/blob/main/references/rive-constraints.md)

## Weapon profiles and training

A wood bow or staff takes three direct hits to beat an opening scout with five health. A wooden sword takes two hits, with each blow tuned to about two thirds of the scout's health. Sword swings and their recovery run at 1.5 times the normal cadence. An axe has a 25% chance of a 1.5× critical hit. The spear reaches 1.5 times as far as the sword. A club pushes a surviving scout 0.75 tiles in the open. Brutes, guardians and giants resist half of the push. Gear tiers and unit strength choices scale damage up from these starting values. [Combat rules](../../packages/engine/src/sprout-rules.ts)

Odin can choose shield training or sweeping strikes after warriors or breakers open. Shield training halves damage on blows that get past the block. Sweeping strikes add 20% to melee reach and let blades sweep, spears pierce a lane, and clubs hit foes near the impact. Existing units learn these along with newly born ones. Older shields wait in the pack until training equips them.

After mages open, Forked bolts can jump to two separated enemies. The mage uses its ordinary burst when it catches more foes that way. Mending light lets the mage target a living ally below 70% health and restore up to 20% at the cast contact. The cast and its recovery occupy the mage for the next three seconds of attack time. The destination is checked again at contact. Training uses the existing saved level choices. [Level choices](../../packages/engine/src/odin-perks.ts) · [Healing cast](../../packages/engine/src/sprout-healing.ts)

## Left-hand rig

Tools and melee weapons mount on the left wrist, closer to the target. The bodice and tunic cover the inner haft where it passes behind them. The one-handed axe rises ahead of the head with the cutting edge facing the target throughout the lift and follow-through. The wrist lowers and the cutting edge points toward the ground during Idle and Walk.

The shield mounts ahead of the torso on the right wrist, leaving part of the elbow visible behind the rim and below the cape. The shield covers the gripping hand while carried. The hand appears again when the shield is stowed for a two-handed tool. The bow, string, and arrow paint ahead of the torso and cape. The compact crowd cut keeps the same depth order.

The offline comparison opens in Idle with **Axe and shield** selected. The right-hand reference and the left-hand game rig share the torso, foot, tunic, and cape keys. Use Chop frames 9 and 18 to see the windup and the cut, or Run to inspect the carried tool through each step. Both views show the same frame at review size and at sixteen pixels. The seam overlay draws the joint and cape registrations in both views. [Handedness comparison](../../docs/character-left-hand/index.html)

## Renderer and cost

The game retains native cubics at close and normal detail. Most paths use transforms only. The skirt and cape tail are the two fitted outlines. The crowd cut folds local rings into up to seven paint slots and batches disjoint figures. Its cache keys include the role, portrait, tree dye, gear, cape, and pose. Each figure retains up to 64 packed idle and gait poses so a mixed crowd can reuse a stride even when its shared cache is full. Each figure keeps its own pick body.

Walk, Carry, and Run use the same alternating leg and cloth keys as the reviewed rig. At full playback rate a Walk or Carry cycle takes 23 frames at 24 fps, and a Run cycle takes 16. The child's displayed pace advances the playhead up to that rate. The crowd draws from those same exposures. A follower steers toward its moving place at its own pace, with room to hurry when it falls behind.

Walk, Carry, and Run use the same alternating leg and cloth keys as the reviewed rig. At full playback rate a Walk or Carry cycle takes 23 frames at 24 fps, and a Run cycle takes 16. The child's displayed pace advances the playhead up to that rate. The crowd draws from those same exposures. A follower steers toward its moving place at its own pace, with room to hurry when it falls behind.

The Firefox review includes the pilot rig alongside held **24 fps** Lottie samples of the same bones and fitted curves. Its benchmark times main-thread update and draw submission on WebGL. The comparison repeats the pilot for 1, 40, and 160 running units, then measures a separate 160-unit rig crowd with the full mix of roles, portraits, dyes, and gear. The 160-unit rig uses the game's crowd detail and batching. The Lottie comparison runs one animation for each unit. Each row reports an average and a 95th percentile from 100 frames after a 32-frame warmup at 1.4× zoom. Use **Run benchmark** for the current machine.

## Odin

Odin uses the tree children's broad fills and covered joints. His wide brim shades a rounded, straight-sided eye and a single pale beard shape. A woven band follows the crown. Two large cloak panels cover the torso and legs, with the spear hand and the tips of both feet exposed. A bronze ring fastens the cloak at its fixed shoulder while the hem follows the stride. The same sleeve spans the shoulder and grip in every pose. Gungnir follows the hand and the game sets its contact as before. The assembled rig has 16 fills and 22 paint nodes. [Odin art](../../studies/odin-kit/odin.svg) · [Gungnir art](../../studies/odin-kit/gungnir.svg) · [Pose solver](../../packages/native-renderer/src/odin-figure.ts)

Edit the closed curves in `studies/odin-kit/odin.svg` and run `python3 studies/odin-kit/bake.py --preview` to rebuild the renderer asset and preview Idle. The source uses the midpoint of the feet as its origin. Each foot and the spear hand have a local origin at their pivot. The sleeve starts at the grip and points along negative y toward the shoulder. The baker keeps the cubic commands for WebCanvas.

## Rebuild and check

Run these from the game checkout after editing the source paths.

```sh
node studies/sprout-rig/import-art.ts ../Build/src/Vector/characters/goldfantasy_tree_child/tree-child.aurum
node studies/sprout-rig/build.ts
node studies/sprout-rig/validate.mjs
node studies/sprout-rig/build.ts --docs
node studies/sprout-rig/firefox-review.mjs --docs
npm test
npm run build
```

Open `artifacts/sprout-rig/index.html#roster` in Firefox. The sheet uses production paths and poses for the five roles, both body proportions, the four tree dyes and the twelve heads. The In Midgard section captures all five kinds through the game renderer. **Show joints and cape seam** in the motion comparison displays the garment attachments. Advance the slider one frame at a time to inspect both the shoulder and the cuff. Inspect Run frames 1, 2, 3, 15, and 16 at the loop seam. Inspect the lifted hem at the jump apex, both feet on landing, the edge at axe contact, and the free hand throughout Chop.

The browser checks the 290 pilot frames in both outfits, including silhouette, hem and feet, paint order, and the connected Run cape. The regression tests exercise every role in the world renderer, wardrobe registration, equipped tools and shields, and wide strokes blended from running. They check spear, staff, and shovel clearance against all twelve heads through travel and action blends. The validation browser runs headless and muted. The on-screen Firefox preview uses the generated offline file.
