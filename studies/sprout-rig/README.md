# Tree child rig study

All five tree child types use the production rig. The offline review includes the editable roster, game captures, the pilot's modular vector sheet, and the pilot motion comparison at 24 fps. The benchmark also measures a mixed crowd of 160 rigs. [Character unit rig guide](../../doc/character-unit-rig/README.md)

```sh
node studies/sprout-rig/build.ts
node studies/sprout-rig/validate.mjs
node studies/sprout-rig/build.ts --docs
node studies/sprout-rig/firefox-review.mjs --docs
```

The study output is under `artifacts/sprout-rig`. The `--docs` build also saves a self-contained comparison that opens with **Axe and shield** in Idle. `roster.svg` uses the production paths, equipment catalog, and solved poses. `frame-check.json` records the pilot's pixel checks and `measurements.json` records the frame timings. The validation captures pause the simulation and clear foreground trees so the units can be inspected. [Handedness comparison](../../docs/character-left-hand/index.html)
