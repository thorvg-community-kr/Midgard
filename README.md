# Midgard

Midgard is an incremental game, a city builder and an auto battler in one, in which Odin defends the World Tree. It is written in TypeScript and drawn in the browser with [ThorVG WebCanvas](https://github.com/thorvg/thorvg.web).

## The game

You are always Odin, alone at first on the green starting shore. He gives a tree life with his spear and it becomes small tree children, who build, gather and fight by themselves; Give life costs mana, which comes back slowly from kills near him. Enemies come without end in small groups that grow over the hours of play, and where they walk they pollute the ground. Odin learns from every kill he and his tree children make, and every level he gains stops the game for a choice of three cards: a new kind of tree child (worker, warrior, archer, mage, breaker), stronger units or better gear, more tree children from each tree, a stronger Odin, or a set of buildings. Everything you build gives the tree children work and room. The run ends when Odin falls.

## How to play

There is no selection and no order by right click: you only steer Odin. Left alone he works what is within reach of where he stands, but he never takes a step by himself.

| Action | Mouse and keys | Touch |
| --- | --- | --- |
| Walk | `WASD` or the arrow keys; click open ground to walk there; hold the left button to lead him | A thumb on the left half of the screen places a joystick |
| Act on what is in front of him (strike, build, give life, fell, mine) | `E`; a click on a thing walks him to it and acts | The large Act button; a tap on a thing |
| Show or hide Odin's buttons | `Q` or right click | A long press on Odin, or **Menu** |
| Build menu | `B` | **Build** |
| Inventory | `I` | **Inventory** |
| Fewer or more tree children follow him | `Z` / `X`, or the slider | The slider |
| Call the band to him | `F` (twice quickly: everyone follows) | |
| Post the band where he stands | `G` (hold: nobody follows) | |
| Choose the kind a tree gives | `1` to `5` | The kind buttons |
| Put down a tool, close a window | `Esc` or right click | The window's close control |
| Zoom | Mouse wheel | Pinch |
| Pause / change speed | `Space` / `Tab` | The clock |
| Log | `F1` | **Settings → Log** |

A building is staked within seven tiles of Odin; the tree children bring the materials and build it. The invasion's pace and Odin's mana can be set under **Settings** (Invasion and Odin), kept in the browser and never in a save.

## Running it

Use **Node.js 24** and npm, matching the CI environment. The project uses npm workspaces; do not use pnpm.

```sh
npm ci
npm run dev        # Vite dev server, normally http://127.0.0.1:5173/
npm run typecheck  # tsc --noEmit
npm test           # the regression suite in tests/regression
npm run build      # typechecks, then writes the static site to dist/
npm run preview
```

Rendering is WebGL through [`@thorvg/webcanvas`](https://github.com/thorvg/thorvg.web) (pinned at 1.1.4). Saves, maps and custom assets are stored in IndexedDB.

## Repository layout

| Folder | Contents |
| --- | --- |
| `apps/web` | The browser application: scenes, input, HUD, Odin's controls, sound wiring |
| `packages/engine` | The deterministic simulation: world, tree children, enemies, building, saves |
| `packages/native-renderer` | The world drawn with ThorVG: terrain, figures, buildings, particles, light |
| `packages/native-ui` | The canvas interface toolkit and theme |
| `packages/native-audio` | The mixer, cues and synthesised voices |
| `packages/native-editors` | The map and building editors |
| `packages/content` | Authored building and character data and the palette |
| `packages/localization` | English to Korean translation at draw time |
| `tests/regression` | The regression suite (`*.test.ts`) and headless browser checks (`*.browser.mjs`) |
| `studies` | Measurements, bakes and captures behind particular decisions |
| `doc` | Notes for contributors on the unit rig and on effects |
| `scripts` | Asset preparation, the audio worklet build and media capture |
| `public` | Static assets, fonts, audio and licences |

## How the code is kept honest

- `npm test` runs `tests/regression/**/*.test.ts` with Vitest. It is the gate for any change: when a rule is deliberately changed, its test is updated with it.
- The browser checks in `tests/regression/*.browser.mjs` drive the real game in a hidden, muted, headless Chromium on their own temporary servers and close what they start. Several have npm scripts, for example `npm run test:loading`, `test:audio`, `test:mobile`, `test:picking` and `test:combat-loop`; run `npx playwright install chromium` once first.
- The simulation is deterministic: it uses the world's seed, never `Math.random`, and is independent of the DOM, renderer, audio and persistence.
- The save format stays compatible: new state is derived from saved fields where possible, and the reader still reads every older version.

## For contributors and agents

[`AGENTS.md`](AGENTS.md) is the rule book: what the game is now, the user's decisions in their own words, and the rules for validation. It wins over any other document. For particles, hits, trails and other effects, see [`doc/skills-effect-trail-particle/`](doc/skills-effect-trail-particle/).

The displayed name is Midgard; internal package names, namespaces, save paths and formats keep the GoldFantasy names.

## GitHub Pages

The [Pages workflow](.github/workflows/pages.yml) builds and deploys `dist/` when changes reach `main`. It can also be started manually from the Actions tab.

1. In the repository, open **Settings → Pages → Build and deployment**.
2. Set **Source** to **GitHub Actions**.
3. Push the changes to `main`, or run the **Deploy Midgard to GitHub Pages** workflow.

For the current repository, the site address after a successful deployment is:

**https://thorvg-community-kr.github.io/Midgard/**

For another static host, set the base path before building, for example:

```sh
VITE_BASE_PATH=/midgard/ npm run build
```

Serve `dist/` at that path with WebAssembly served as `application/wasm`.

## Technology and credits

| Technology / asset                                       | Used for                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------- |
| [ThorVG WebCanvas](https://github.com/thorvg/thorvg.web) | World rendering, vector characters and buildings, effects and canvas UI   |
| TypeScript                                               | Simulation, navigation, orders, economy, scenes, editors and audio mixing |
| Vite + npm workspaces                                    | Development, production builds and the TypeScript monorepo                |
| Web Audio + AudioWorklet                                 | Ambient sound, music, effects and voices                                  |
| IndexedDB                                                | Browser-local saves and creative documents                                |
| Alegreya Sans                                            | In-game text                                                              |
| Cinzel (figures from Alegreya)                           | Titles, title lettering and combat numbers                                |
| Noto Sans KR / Noto Serif KR                             | Korean in-game text and titles                                            |
| DejaVu Sans / DejaVu Sans Bold                           | Creative tools' labels and fallback characters                            |
| Loach-generated audio                                    | Procedural music, ambience, effects and the saga's narration; people's voices are synthesised in the game |

Midgard continues the GoldFantasy project and its original game artwork and rules.

## License

The project is distributed under **GNU GPL version 3**. See [LICENSE](LICENSE).

Third-party components keep their own licenses:

- **ThorVG WebCanvas:** [MIT license](public/licenses/ThorVG-WebCanvas-1.1.4.txt).
- **DejaVu fonts:** [Bitstream Vera license and DejaVu public-domain changes](public/assets/native-fonts/DejaVuSans.LICENSE).
- **Noto Sans KR:** [SIL Open Font License 1.1](public/assets/native-fonts/NotoSansKR.LICENSE).
- **Noto Serif KR:** [SIL Open Font License 1.1](public/licenses/NotoSerifKR-OFL.txt).
- **Alegreya Sans, Alegreya:** [SIL Open Font License 1.1](public/licenses/AlegreyaSans-OFL.txt) ([Alegreya](public/licenses/Alegreya-OFL.txt)).
- **Cinzel:** [SIL Open Font License 1.1](public/licenses/Cinzel-OFL.txt).
- **Audio:** [asset-specific provenance and notices](public/assets/audio/NOTICE.md).
- **Powered by ThorVG splash:** [supplied animation source and provenance](public/assets/branding/NOTICE.md).

See [all third-party notices](public/THIRD_PARTY_NOTICES.md) for additional bundled material.
