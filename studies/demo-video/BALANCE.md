# Capture balance log

## Day 1 ranged attrition

All three losses came from fresh Map 2 runs using desktop input. Times below are simulation seconds after the first dawn. Rank attribution uses the nearest recorded enemy within 1.4 tiles of a hit's origin where the game does not attach an attacker ID. It identifies the rank and its available skill. Ordinary shots and the three shots of Triple Spit can share that origin.

| Seed and play | Fall | Army and resources at the fall | Damage and losses |
| --- | --- | --- | --- |
| 5, early construction and gathering | 34.0 s, 14 kills, 36 afield | Odin level 4, five workers in 11 places, 0 wood and 0 stone | Two workers lost at 30.6 and 32.6 s. Ranged or pattern hits accounted for 116 of 161 damage-display points against Odin. No fighters had been funded. |
| 42, an eight-fighter opening, guarded line and sidesteps | 44.6 s, 38 kills, 36 afield | Level 4, three workers in 14 places, 2 wood and 3 stone | Three workers, three warriors, three archers and two mages lost between 12.9 and 39.7 s. The nearest origin was a spitter for 103 of 120 points against Odin. |
| 42, a full-length first night, all three lines, replacement births and combat-card swaps | 128.2 s, at dusk, 112 kills, nine afield | Level 4, zero in 14 places, 38 wood and 2 stone | Losses began at 19.3 s. Seven warriors, four archers, three mages and 22 workers fell, the last at 127.2 s. Spitter origins accounted for 118 of 137 points against Odin. |

One intervening attempt on seed 5 held day 1 with 20 losses and failed on day 2. The existing engine-only campaign control also failed with zero births on seed 5. Its first choice of Worker or Fighter evaluates to Fighter with an empty band and empty stores.

Changed `siegeRaids.rangedFirst` in `packages/engine/src/raid-progression.ts` from 0.25 to 0.22, a 12% relative reduction. The horde still fills the field. Melee takes the unallocated share. The existing interpolation reaches the same 0.40 ranged share by campaign minute 24.

On seed 42 the same full-length opening subsequently held day 1 twice, with 129 enemies felled and 21 allies lost each time. The first of these runs also felled the Fragment of Ymir and reached the Rime giant on day 3. The new share continued to cost the player its fighting line.

`npx tsc --noEmit -p .` passed. All 1,342 tests in the 176 regression files passed. No test changed. The stock engine study with `--user --map=2` still produced zero births from fresh seeds 5 and 42. Using the same earned seed-42 pre-dawn settlement as its input, the stock player improved from 97 kills and 17 losses at the old value to 127 kills and 16 losses at the new one. It fell eight seconds later. The real desktop-input player supplies the independent confirmation that the day can be held.

The stock engine study also held day 1 from seed 1861's earned dawn checkpoint. It took 107 seconds, cost 18 children and left Odin at or above 98% health on that day. The real-input player held the same day with 23 losses. The study command was `node studies/foe-families/run.mjs campaign 1861 --user --map=2 --load=/tmp/claude-1000/demo-video/take-rSbQwX/day-1.save --minutes=6 --live`. It reached the day-2 boss.

## Day 2 boss and continuing reinforcements

Each of these real-input runs reached the Fragment of Ymir from a new game. The main boss keeps the flow running past dusk. Both runs that measured its remaining health had dealt at least 94.9% of its 1,000 health when Odin fell. The seeds also show the importance of supplies and positioning.

| Seed and play | Seconds into day 2 and field at the fall | Losses during that day | Stores, room and damage |
| --- | --- | --- | --- |
| 5, eight fighters at the opening and a retreat from the advancing line | 698.2 s, 44 afield, 102 campaign kills. Odin first stood alone at 62.1 s. Boss health was not sampled. | 10 workers, three warriors, two archers and five mages fell from 15.7 to 382.9 s. | Level 4, 0 of 8 standing, 26 wood and 15 stone. Over the run 297 of 391 damage-display points to Odin had a spitter at their origin. |
| 42, guarded line, larger recruitment budget and attack orders | 198.9 s, 44 afield, 587 kills. The boss had 51 health left. | 26 workers, 18 warriors, 10 archers and 15 mages fell from 21.2 to 184.8 s. | Level 9, 0 of 23 standing, 27 wood and 33 stone. Of 300 points to Odin over the run, 157 originated near the Guardian and 100 near spitters. |
| 23, workers that defend themselves, extra births, a larger front and retreats into fresh groves | 291.9 s, 44 afield, 357 kills. The boss had 32 health left. | 94 workers, five warriors, eight archers and seven mages fell from 11.9 to 289.6 s. | Level 7, four of 23 standing, 3 wood and 13 stone. Wood ran short for fighter replacements. Of 349 points to Odin, 216 originated near spitters and 88 near the Guardian. |

Changed `stepRules.bossFirst` in `packages/engine/src/campaign-steps.ts` from 4 to 3.75. This reduces the first two bosses' health by 6.25%. Day 1 has no boss. Frost and Muspell use their own multiplier. A fresh day-2 boss now has 937.5 health, and the day-3 giant has 1,406.25 before any applicable hardening.

At the new value, the real desktop-input player on fresh seed 455 held day 2 with 21 children lost, 29 still standing and Odin reaching 54.4% health. It had already lost 21 children on day 1. The stock campaign player independently held day 2 from this run's earned dawn checkpoint, losing 42 children over 134 seconds with Odin reaching 84% health. Its alternative position at the neck of the field also held, taking 246 seconds and costing 52 children. Both study runs reached the day-3 giant. Reproduce the first with `node studies/foe-families/run.mjs campaign 455 --user --map=2 --load=/tmp/claude-1000/demo-video/take-XrVkjL/day-2.save --minutes=8 --live`.

The change leaves weak positions vulnerable. Stock campaigns starting from the same earned seed-23 and seed-1861 dawns fell at the same times under both values, with 34 and 16 losses respectively. Replaying the exact input of seed 23's 32-health near-miss at the new value still ended on day 2, with 338 total kills, 107 losses that day, five standing and 9 wood and 13 stone. A separate fresh seed-23 attempt that built training and additional housing fell with 11 children standing and 653 boss health remaining. Its losses to Odin included 131 damage-display points from spitter origins and 78 from Guardian origins. The subsequent seed-455 player shortened its movements during incoming volleys and resumed attacking when its line had support.

`npx tsc --noEmit -p .` passed. All 1,342 tests in 176 regression files passed. No test changed.

## Day 2 and the spitter volley

Three further fresh runs with the smaller Fragment fell on day 2. The comparison below uses damage received on that day alone. Each player changed its tactics. Separate well-funded runs on seed 455 already held this day, so the target was the projectile burst against a thin line.

| Seed and play | Seconds into day 2 | Children lost during day 2 | Final field and stores |
| --- | --- | --- | --- |
| 23, an advanced line, a training ground and three home upgrades | 113.6 s. Odin still had allies at the fall. | 14 workers, six warriors, eight archers and nine mages from 13.9 to 99.7 s. | Level 7, 11 of 35 standing, 43 foes, boss at 653, 57 wood and 60 stone. Spitter origins accounted for 131 damage to Odin and Guardian origins for 78. |
| 24, shorter dodges, campfire rests, Odin helping build and earlier training | 187.7 s. Odin stood alone at 79.4 s. | 11 workers, two warriors, four archers and three mages from 13.5 to 79.2 s. | Level 7, zero of eight standing, 44 foes, boss at 738, 2 wood and 7 stone. Spitter origins accounted for 151 damage to Odin, diving swarmers for 61 and the Guardian for 30. |
| 455, the wolf and raven skills, chain lightning and a line of all three kinds | 230.4 s. Odin stood alone at 133.6 s. | 23 workers, eight warriors, ten archers and 11 mages from 13.8 to 131.8 s. | Level 9, zero of eight standing, 44 foes, boss at 319, 1 wood and 18 stone. Spitter origins accounted for 360 damage to Odin, pouncing swarmers for 84 and the Guardian for 25. This opening had 17 children, 6 wood and no stone at dawn. |

Changed `foeSkillRules.spit.power` in `packages/engine/src/foe-skills.ts` from 0.70 to 0.64, an 8.6% reduction to each projectile of Triple Spit. Only Ymir's spitter uses this skill. The telemetry groups ordinary shots and special shots from the same source. The change targets the three-projectile attack specifically.

The stock campaign replayed seed 455's same two earned dawn checkpoints with the old and new values. From the stronger dawn it held day 2 in 100 seconds with 23 losses and a 90% minimum Odin health, compared with 134 seconds, 42 losses and an 84% minimum at the old value. The 17-child dawn still fell before the boss arrived. It survived 37 seconds and lost seven children, compared with 35 seconds and eight losses. Commands used `node studies/foe-families/run.mjs campaign 455 --user --map=2 --minutes=6 --live` with `--load=/tmp/claude-1000/demo-video/take-HmbNST/day-2.save` and `--load=/tmp/claude-1000/demo-video/take-By625r/day-2.save`.

A fresh desktop-input run at 0.64 held day 1 with 14 losses and Odin reaching 62.6% health. It held day 2 with 32 further losses, two children still standing at its last combat sample and a minimum Odin health of 45.6%. It rebuilt its band during the night and felled the Rime giant on day 3. `npx tsc --noEmit -p .` passed. All 1,342 tests in the 176 regression files passed. No test changed.

This seed-455 campaign went on to defeat Surtr and reach Victory in 38 minutes 35.6 seconds. It lost 14, 32, 6, 6, 1, 4, 0, 0 and 3 tree children across the nine days, respectively. Odin finished at level 60 with 5,261 enemies felled and 121 tree children standing. The campaign's input tape and event timeline are in `campaign-replay/` beside the exported media.
