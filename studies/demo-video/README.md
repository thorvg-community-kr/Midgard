# Midgard gameplay capture

Run from the repository root with the project's existing npm dependencies, Playwright Chromium, ffmpeg and ffprobe available. Each invocation creates an isolated Chromium profile and a Vite server on an OS-assigned loopback port. Vite keeps its own `.vite-demo` cache in the take's scratch directory. The recorder closes both processes when the take finishes or throws.

```sh
node studies/demo-video/record.browser.mjs --seed 455 --out /home/soon/Videos/midgard-demo --fps 30 --highlight
```

This starts a fresh game on Map 2, clicks New Game and skips the opening saga with Escape. The recording begins as the saga backdrop dissolves onto the founding shore. A victory writes `full.mp4`, its event timeline in `full.json`, the highlight and five stills. Output is 1920 × 1080, constant frame rate, H.264, with the browser muted and no audio stream. The default is 30 fps. A hardware WebGL machine can try `--fps 60`. The encoding clock advances one frame at a time, so a slow machine takes longer to record.

```sh
node studies/demo-video/record.browser.mjs --seed 455 --rehearse --fps 30
node studies/demo-video/record.browser.mjs --seed 455 --probe --fps 30
node studies/demo-video/record.browser.mjs --seed 455 --out /home/soon/Videos/midgard-demo --fps 30 --live-highlight
node studies/demo-video/review.mjs --only highlight --out /home/soon/Videos/midgard-demo
node studies/demo-video/record.browser.mjs --seed 77 --from-day 9 --out /tmp/claude-1000/demo-video/day-preview --fps 30 --highlight
node studies/demo-video/highlight.mjs --out /home/soon/Videos/midgard-demo
node studies/demo-video/review.mjs --out /home/soon/Videos/midgard-demo
```

Rehearsal runs the app's simulation and interface at the selected frame interval and presents the WebGL scene periodically and for hit testing. It writes telemetry, earned diagnostic saves, battle stills and the outcome to a unique scratch directory printed on startup. The probe times 90 fully rendered and encoded frames. An explicit `--from-day` above 1 uses the game's day preview and writes a separately named take. A nine-day campaign recording starts from day 1.

On software WebGL, `--live-highlight` plays the entire campaign and photographs selected intervals as they happen. The first birth and tent, pointer gestures, daytime fighting, cards, bosses and end sequence each trigger an interval. The scratch directory keeps their frame indices, the H.264 source and the ffmpeg edit. This mode produces the highlight and stills from one continuous playthrough. `--rest-at-fire` selects a preparation strategy that rests wounded Odin at his fire, helps build staked homes and budgets for training before upgrading housing.

Each finished take records its browser inputs and frame numbers in `inputs.json`. A fresh recorded victory also saves the input tape and campaign timeline under `campaign-replay/` in the output directory. The commands below check the tape, photograph its highlight and encode the full movie, respectively. Each starts a new game and plays all the way through. The replay compares the simulation clock, day, kills and level at minute intervals, then checks the final population, room and outcome before publishing. A rehearsal's printed scratch directory can also be used as `TAKE`.

```sh
TAKE=/home/soon/Videos/midgard-demo/campaign-replay
node studies/demo-video/replay.browser.mjs --take "$TAKE" --check
node studies/demo-video/replay.browser.mjs --take "$TAKE" --out /home/soon/Videos/midgard-demo
node studies/demo-video/replay.browser.mjs --take "$TAKE" --edit "$TAKE/highlight-edit.json" --out /home/soon/Videos/midgard-demo
node studies/demo-video/replay.browser.mjs --take "$TAKE" --full --out /home/soon/Videos/midgard-demo
node studies/demo-video/replay.browser.mjs --take "$DAY_NINE_TAKE" --day-nine-preview --verify-outcome --out /home/soon/Videos/midgard-demo
node studies/demo-video/review.mjs --only day-9-preview --out /home/soon/Videos/midgard-demo
```

The edit file keeps the published clips and stills in the original campaign's frame coordinates. After rendering the full movie, `node studies/demo-video/highlight.mjs --out /home/soon/Videos/midgard-demo --edit "$TAKE/highlight-edit.json"` cuts the same selection directly with ffmpeg.

## Player and footage

- `player.mjs` controls Playwright's keyboard and mouse. It mashes Shift, changes birth choice with 1 and 2, walks with WASD, places buildings and roads with B, opens building windows, draws lines and calls merges with F, dodges attack marks, targets enemies and chooses cards. It uses the in-game speed control during preparation and checks for normal speed before dawn.
- `observe.mjs` reads the live town, hit targets, legal plots, camera projection, resources, enemy positions, telegraphs and interface controls to select those inputs. It records kills, losses, damage and shot markers. The player begins with the supplies, units and abilities that New Game supplies.
- `session.mjs` exposes the normal UI through the game's test-access query and stops the automatic host loop. It gives new captures a fixed clock origin and drives card deals, notices and first-use effects from the same clock as the rendered frames.
- `frames.mjs` composites the native WebGL picture and HUD with a white, dark-edged arrow at the browser's actual pointer coordinates. The cursor compresses and changes colour while the primary button is down. WebCodecs encodes the frames with explicit timestamps. ffmpeg remuxes the stream into MP4.
- `highlight.mjs` uses video-time markers for births, construction, cards, battles, bosses and the ending. It takes its pictures and clips directly from the encoded source. `shots.mjs` maps original frame numbers to the photographed source in live-highlight mode.
- `review.mjs` checks the media streams and creates timestamped contact sheets under `/tmp/claude-1000/demo-video/review`, sampling the full run every minute and the highlight every ten seconds, including the last frame of each.

The separately named day-nine preview can also replay the day-select take's inputs with `--verify-outcome`. This follows the actual presentation of Surtr, the line and the Victory sheet during the new playback and records their times. Its scratch `witness.json` includes the days seen. Ordinary tape verification requires the recorded kills, level and final population to match.

The full replay writes each two-second group of native frames to a take-specific scratch directory as soon as the encoder finishes it. If the browser or command is interrupted, rerun the same `replay.browser.mjs --full` command. The player replays the original inputs from New Game, checks the intervening simulation and continues photographing at the first missing frame. The final MP4 is published after the Victory sheet and the exact frame count have been verified.

To reuse footage from a completed live highlight in the full render, append `--reuse-photographs "$LIVE_TAKE"`, pointing to its scratch directory. The recorder verifies every input and campaign sample before it reuses complete keyframe groups. It renders the intervening frames at their original times.

For an edit that needs additional dawns, `node studies/demo-video/replay.browser.mjs --take "$TAKE" --day-cards 2,3,5,6,8` photographs those days' native HUD transitions from the same verified input tape. The printed scratch directory contains the footage and its original frame ranges.

See [the balance log](BALANCE.md) for the losses, adjustments and controlled campaign results.
