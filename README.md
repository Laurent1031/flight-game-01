# Lantern Runway

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=flight-game-01)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/Laurent1031/flight-game-01/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=flight-game-01)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/Laurent1031/flight-game-01/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=flight-game-01)

A dawn flight game in the browser. You fly a little red-and-cream propeller
aeroplane in chase view over a harbour coast at first light: sea and fishing
boats to the west, a lighthouse and whitewashed village on the shore,
patchwork fields and a river inland, foothills rising in the east. Thread
six glowing lantern rings along the coast, then turn final and land
southbound on runway 18, its edge lanterns lit against the dawn.

The cockpit coaming along the bottom of the frame carries lit instruments —
airspeed, altimeter and heading gauges, a throttle quadrant, stall and gear
lamps — and the HUD adds a compass tape, speed and altitude tapes, a target
arrow, score, ring count and flight time. Dead-centre ring passes and a
soft, centred touchdown score more; a fast finish earns a time bonus and a
grade from C to S.

## Controls

- **← →** or **A / D** — bank and turn
- **↑ ↓** or **W / S** — climb and descend
- **Shift / Ctrl** — throttle up and down
- **Mouse** — steer by pointing (takes over while the pointer moves)
- **Enter / click** — start · **P** pause · **R** restart · **M** mute

Watch the speed: below about 58 knots the wing stalls and the nose drops.
The gear lowers by itself on final. Land gently, on the centreline, heading
south — anything else is a swim or a wreck.

## Running it

Static files, no build step, no network, no assets: everything is drawn and
synthesised from code (Canvas 2D and WebAudio). Serve the `game/` folder
with any static server, or:

```sh
node serve.ts          # then open http://127.0.0.1:8080
```

`main.ts` is the make.fun entry program: it copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` with the
vendored library in `vendor/`. Locally:
`mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

## Layout

- `game/index.html` — the page
- `game/src/world.js` — terrain heightfield, ring course, flight physics
- `game/src/render.js` — perspective renderer, aeroplane, panel, HUD, screens
- `game/src/audio.js` — synthesised engine, wind and chimes
- `game/src/main.js` — input, game states, screenshot scenes (`?shot=…`)
- `screenshots/` — real renders of the game (see `shots.json`)

## Licence

MIT — see `LICENSE`.
