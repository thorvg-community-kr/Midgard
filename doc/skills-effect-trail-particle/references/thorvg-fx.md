# ThorVG FX demos (thorvg.demo.fx) and what Midgard takes from them

[thorvg.demo.fx](https://github.com/thorvg/thorvg.demo.fx) is the ThorVG project's collection of real-time effects
(MIT licence, copyright 2026 ThorVG Project; author Hermet Park). Each demo is a standalone C++ program on ThorVG and
ThorVG Toolkit, drawn by OpenGL by default. Read on 2026-11-30 at the repository's head, cloned into a scratch
folder and never built. The user asked, on 2026-11-30: "With this repository as reference, check whether lighting,
particles, effects and so on can be shown more efficiently: better effects, and above all lighting and shadows.
Analyse it and apply it as fits."

Credit the repository by its licence wherever a method or code is taken from it, as `fire-light.ts` credits its
source.

## 1. The binding Midgard has

- `@thorvg/webcanvas` **1.1.4** (`package.json`), the newest published version (npm, 2026-11-20). There is no
  newer binding to move to. `public/vendor/thorvg.wasm` is the package's own wasm, byte for byte.
- It exposes everything the demos draw with: `Scene.gaussianBlur`, `dropShadow`, `fillEffect`, `tint`, `tritone`,
  `motionBlur` (beta) and `resetEffects`; `Paint.mask` with every `MaskMethod` (alpha, inverse, luma, add,
  subtract, intersect, difference, lighten, darken); `Paint.clip`; `Paint.blend` with every `BlendMethod`
  (multiply, screen, overlay, colour dodge and burn, add and the rest); linear and radial gradients (with a focal
  point); raw `Picture` loads (`type: 'raw'`) and `duplicate`.
- It does **not** expose: an offscreen software canvas to rasterise into (`SwCanvas` in `deformation`; Midgard
  rasterises through a 2D canvas instead, as the monster cards do), reading a shape's path back (`Shape::path` in
  `vangogh`), inserting a paint before another (`Scene::add(paint, at)` in `light`; Midgard reorders by setting a
  scene's list), or a gradient's own transform (`Fill::transform` in `light`; Midgard places a gradient by its shape's
  matrix). Smart (partial) rendering is software only.

## 2. Two claims of the rule book, tested on this binding

Measured with `studies/thorvg-fx/bench.browser.mjs` (headless Chromium, `--use-angle=gl --enable-gpu
--ignore-gpu-blocklist`, 1920 by 1080, median of 120 frames, the better of two rounds; numbers in
`artifacts/refactor/opus-fxdemo/bench.json`).

1. **"ThorVG prepares every shape again whenever the view moves."** True. 400 outlines of 36 straight steps cost
   0 ms of `update` while still and 0.4 ms when their scene is panned or zoomed; the same 400 as 12-cubic loops cost
   1.4 ms (cubics about 3.5 times straight steps). Changing only an opacity costs nothing. A raw picture of 2048 by
   2048 texels costs nothing to pan or zoom. So: lay outlines that ride the view as straight steps where they read
   as round (the shadows do), and anything that only fades should fade by opacity.
2. **"ThorVG's blur dropped most of a layer that reached past the view."** Not on 1.1.4. A light rectangle reaching
   400 or 2000 px past every edge, blurred at sigma 4 or 12, panned or not, under the ground's isometric matrix or
   not, as a shape or as a picture: the whole view stays light (share 1.0 of the pixels). The blur is still not used,
   because the look forbids it (`AGENTS.md`, Look; `SKILL.md` rule 1), not because it fails.

Other costs from the same bench, a frame: a full-view dark veil masked by 16 gradient discs 0.7 ms while panning
(0.5 ms unmasked, 0.1 ms still); the same night as one multiply layer 0.6 ms; blur, drop shadow, fill, tint and
tritone on a panned scene of 400 outlines 0.5 ms (0.1 ms still: the effects themselves are cheap on the GPU at
this size); 1500 particles as 1500 moved shapes 1.7 ms, as one shape rebuilt each frame 1.2 ms, as 1500 duplicated
pictures moved 0.3 ms.

## 3. The demos, technique by technique

| Demo | Technique | ThorVG feature | Cost | In 1.1.4 | Used in Midgard? |
|---|---|---|---|---|---|
| `light` | Each face lit by a radial gradient fill computed from the lamp (inverse square and how much the face turns to it, 33 stops), placed by the gradient's matrix | Radial gradient, `Fill::transform` | One fill a face, re-filled when the lamp moves | Gradient yes, its transform no | No. Buildings are pictures and figures another session's drawings; there is no face to fill. Lights are soft discs placed by the shape's matrix (`softDisc`, `world-animation.ts`) |
| `light` | Shadow volumes from silhouette edges; every receiving face clipped by them (Sutherland-Hodgman) and the shadow drawn as the face's unlit colour, all turning one way so overlaps union | Shapes, nonzero fill | CPU geometry and a path a face whenever the lamp moves | Yes | Already, in the flat form: the sun's and the fires' shadows are hulls turning one way in one shape a row (`cast-shadows.ts`, `fire-light.ts`), so they never darken twice |
| `light` | Front walls near the lamp faded by an alpha mask of a radial gradient (x-ray) | `mask(Alpha)` | One offscreen pass a masked wall | Yes | No: nothing hides Odin that way; behind the World Tree the branch becomes a flat silhouette instead (`veilRules`) |
| `light` | Moving shadows clipped to the floor's outline; the world zoomed and panned by one scene matrix | `clip`, scene transform | A clip is a stencil | Yes | Already: the great branch's shadow is clipped to the sea (`standing-shadows.ts`); the world is one matrix |
| `fire` | Flame tongues as contours of an evolving heat field (they split and rejoin) | Shapes from marching squares | A field and its contours a frame | Yes | The method exists (`fieldRegion`, used for the sea around the branch); the hearth flame keeps its drawn shapes |
| `fire`, `lightning`, `neonsign`, `dust` | Glow, haze and bloom as blurred scenes (sigma 0.6 to 32) behind sharp cores | `GaussianBlur` | Cheap on the GPU here (above) | Yes | **No: the look.** No glow, blur or halo (`AGENTS.md`, Look; `SKILL.md` rule 1) |
| `dust` | A light shaft faded along its length by an alpha mask of a linear gradient; grains in two blurred depth layers | `mask(Alpha)`, linear gradient, blur | One offscreen pass | Yes | No: light lies in long streaks only where the look already draws them |
| `fireworks` | Sparks batched into a few reused paths by colour and a quantised brightness (7 levels, 3 layers), stroked with round caps; fixed physics steps with bounded catch-up | Strokes, batching | One path a colour a level | Yes | Already: one shape a tone a layer a row (`particle-draw.ts`), tones in steps, a fixed 60 Hz world clock |
| `explosion` | Smoke puffs as one scalloped closed outline, so lobes show no inner edges; crate patterns clipped | Shapes, `clip` | | Yes | Already: a puff is one uneven swell (`puff`), not a cluster of circles |
| `neonsign` | Light spilled on a wall and floor as a unit circle with a gradient, placed and scaled by a matrix, masked by the wall or floor; a reflection mirrored and faded by a gradient mask | Gradient, matrix, `mask(Alpha)` | The circle is never rebuilt, only placed | Yes | Already: a light's hole in the night and its warm tint are soft discs moved by their matrix as they flicker |
| `vangogh` | Lamps and moon lit by colour dodge; brush strokes advected along a flow field by reading paths back | `BlendMethod::ColorDodge`, `Shape::path` | A blend pass | Dodge yes, path read-back no | **No: the look.** Dodge is a glow |
| `hair`, `waterpot` | Verlet strands; a scalp faded by a gradient mask; eyes and steel clipped by a duplicated outline | `mask`, `clip`, `duplicate` | | Yes | Not needed |
| `deformation` | A vector logo rasterised once into tiles that fly apart as pictures; a motion blur on the moving debris, cleared and set again each frame | `SwCanvas`, raw `Picture`, `MotionBlur`, `SceneEffect::Clear` | Rasterising once, then free to move | Pictures yes, `SwCanvas` no | Already for monsters in a horde (`monster-cards.ts`, through a 2D canvas). Motion blur: no, the look |

## 4. What was tried in Midgard, measured, and why it was kept or left

All by `studies/perf/frame.browser.mjs --roots BEFORE,AFTER` (taken in turn, 240 driven frames, the desk view),
the variants as copies of the tree; the logs, JSON and tables are in `artifacts/refactor/opus-fxdemo/variants/`, the
pictures in `artifacts/refactor/opus-fxdemo/gallery.html`.

- **What the light and shadows cost at all.** Turning off every sun and fire shadow (`noshadow`) saved, as medians,
  0.6 to 0.9 ms of ThorVG's update and 0.2 to 0.5 ms of its render while Odin walks with 160 at the usual and the
  middle zoom, and 0.5 ms at dusk. That is the most any cheaper way of drawing them could save.
- **Every row's shadows in one shape, the darkness in its fill** (as `light` paints its shadows), so that the layer is
  not composited: no saving (render 3.3 against 2.9 ms walking, the same at dusk), and the great branch's silhouette
  would darken twice where a shore tree's shadow reaches it. Left.
- **The night as one multiply layer** (a near-white multiplier with the light discs painted into it), the demos'
  shading by a blend method, instead of the dark veil masked by the discs: the same picture to the eye, and no
  saving (rain 13.0 against 12.4 ms, dusk 10.8 against 11.4, render within 0.2 ms). Left: the mask stays.
- **Shadows cached as a picture** (free to pan, as above): the light's key changes about once a second of game time
  in daylight (143 steps over a 300 s day), and each change would rasterise and upload a picture larger than the
  view, a spike of several milliseconds every second to save at most the figure above. Left.
- **Fire light up the front of what stands behind a fire** (`light`'s facing, flattened: a second soft disc over the
  far half of the light, raised by the height it lights): costs nothing, but what it adds is mostly ground behind
  the fire lit up the screen, an egg-shaped pool instead of the round one on the ground. Left: worse, not better.
- **Particles as duplicated pictures** (instancing): not drawing particles at all saved nothing measurable in the
  staged fight of 160 against 320 (`noparticles`: 14.3 against 14.4 ms at the usual zoom, 22.7 against 22.2 at
  zoom 5), since held drawings are not sent again. A caveat: since the defence change the measure's fight is staged
  at a retired place's mouth and the horde meets the band only along its edge, so blows are fewer than in a full
  melee. Pictures would also soften at zoom 12 and need one per tone, size and night's paleness. Left.
- **Kept:** the night's veil is filled again only when the night deepens a step (`world-animation.ts`); before, its
  fill was sent every frame.

## 5. Take-aways for new work

- Moving view: every shape is prepared again, a picture and an opacity change are not. Prefer straight steps to
  cubics for outlines that are many and soft (about 3.5 times cheaper), and opacity to a rebuilt outline for a fade.
- Masks, blend methods and scene effects are cheap on this GPU at 1080p (a tenth of a millisecond to a millisecond);
  the cost that shows is the CPU preparing outlines. Measure before replacing a mask by a blend or the other way.
- The demos' strongest looks (bloom, haze, colour dodge, motion blur) are glow and blur, which Midgard's look rules
  out. Their structural ideas (union by one winding, a unit disc placed by its matrix, batching by quantised tone,
  rasterising once and moving pictures, contours of a field) are the ones that fit, and Midgard already uses them.
- `studies/thorvg-fx/bench.ts` holds the micro-measures; add a case there before trying a new ThorVG feature.
