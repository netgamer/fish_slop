# Fishslop

A 3D underwater reef-keeping game that runs entirely in the browser. Pilot a bathyscaphe through a sunken ruin, feed the fish, bank the coins they drop, grow the reef, and ping sonar to catch the Veilfin, a pale fish nothing else can see.

It's an original take on the idea behind Theo's (t3.gg) one-shot "Fishslop" demo: sub, fish, feeding, sonar, 3D aquarium. The code, the reef, the sub, the resident fish, the textures and the audio are new and generated at runtime from code. The three big animals are CC0 models from Grab3D and Innerscene (see Credits).

**Play:** https://netgamer.github.io/fish_slop/

![Title](docs/screens/01-title.png)
![Residents](docs/screens/07-residents.png)

![The dock](docs/screens/05-shop.png)

## Credits

Whale, shark and manta are real CC0 models — smooth, sculpted and textured, because these are the animals you come down here to look at:

| Animal | File | Source | Licence | Triangles |
|---|---|---|---|---|
| Humpback whale | `public/models/whale.glb` | **Grab3D — "Humpback Whale"**, https://grab3d.com/models/animals/humpback-whale/ (simplified from the 220k-triangle original) | CC0 1.0 | ~99k |
| Great white shark | `public/models/shark.glb` | **Grab3D — "Great White Shark"**, https://grab3d.com/models/animals/great-white-shark/ (simplified from the 167k original) | CC0 1.0 | ~83k |
| Giant manta ray | `public/models/manta.glb` | **Innerscene — "Giant manta ray" (Mobula birostris)**, https://www.innerscene.com/tools/library/3d-parts/giant-manta-ray-006f87da | CC0 1.0 | ~53k |

All three are static meshes with no rig, so the swim is a vertex wave patched onto the material shader: the head holds still while the wave grows toward the tail (whale, shark) or out to the wingtips (manta), and its pace follows how fast the animal is actually travelling. A whale beats its flukes up and down — the way a real cetacean swims — while the shark sweeps side to side; each animal gets its own material clones, so two whales never swim in lockstep. They are solid, too: each carries an ellipsoid body — twenty metres of whale, the manta's whole span — and the sub that flies into one is shoved out to the hide and bounced off it, while the animal swims on without breaking stride. The downloads were run through glTF-Transform — simplified with meshoptimizer to the triangle counts above, textures resized to a 2K base colour with a 1K normal map — because the originals (11 MB and 9 MB, 4K maps) are far heavier than a browser scene needs. Everything else — geometry, textures, shading and audio — is generated in code.

## How to play

| Keys | Action |
|---|---|
| `W` `A` `S` `D` | Steer, relative to the camera |
| `E` / `Q` | Rise / dive |
| `Space` (hold) | Drop food from the hopper |
| `F` | Sonar ping |
| `Shift` | Boost |
| Drag, or arrow keys | Look around. Mouse wheel zooms |
| `B` | Open the dock (shop) |
| `M` | Mute |
| `Esc` | Pause |

On touch screens a floating stick sits under your left thumb and three keys sit under the right: **Feed** (hold), **Ping** and **Boost**. Drag open water to tilt the camera; pushing the stick forward then climbs or dives with your view, so there is no separate rise/dive button. There is no shallow water anywhere: the home reef is a terrace about 150 m down, a canyon cuts across it to 680 m, and the floor of the north-east basin lies 1,940 m below the surface — ten times the old sea. From the terrace the ground simply falls away into the dark, and the sub's lamp, its halo and the glowing crystals are the only light down there. Pushing the stick forward with the camera tipped down covers roughly 9 m/s, or 17 m/s on boost, so a dive to the bottom is a couple of minutes of black water rather than a chore.

**The loop:** hungry fish gather in front of the sub. Fed fish drop coins (bronze, silver, gold, pearl) that sink to the sand. Swim close and the magnet pulls them in. Every third meal, a fish grows, and bigger fish pay more. Starving fish go grey and stop paying, but they never die. Spend coins at the dock on new species and sub parts (propeller, food hopper, coin magnet, sonar array). Reef value unlocks tiers, from Tide pool up to Abyssal wonder, and each tier puts new species on sale. The goal is the legendary Slopfish.

**The Veilfin:** every minute or so, something invisible circles the basin. A sonar ping reveals it for a few seconds. Drop food in its path while it's revealed and it leaves a pearl worth 250.

Progress saves to `localStorage` every 5 seconds, on every purchase, and when you pause or leave.

## Run locally

Requires Node 20.19+ and a WebGL2 browser.

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # typecheck + production build into dist/
npm run preview      # serve dist/ on http://localhost:4173
```

URL options: `?quality=low` turns off shadows and post-processing. `?scale=0.5` caps render resolution.

## Architecture

```
src/
  core/      renderer-free game logic (runs in Node for tests)
    config.ts     every tunable number: world, sub, food, fish, coins, sonar, prices, tiers
    species.ts    species catalogue (shape, palette, behaviour, economy)
    sim.ts        Sim: fixed-step simulation, events, shop, save/load
    spatial.ts    uniform-grid spatial hash for flocking
    terrain.ts    seabed height field (precomputed grid, O(1) bilinear lookup)
    layout.ts     deterministic placement of rocks, corals, kelp, ruins + colliders
    economy.ts    prices, tiers, coin values
    save.ts       untrusted-JSON save parsing with clamping, guarded storage
  render/    Three.js only; reads Sim, never mutates it
    world.ts      renderer, adaptive resolution, orchestration
    environment.ts sky, sea surface (Snell's window), light shafts, marine snow, terrain
    reef.ts       procedural rocks, corals, kelp, seagrass, ruins, crystals (instanced)
    fishGeometry.ts / fishRenderer.ts  procedural fish + swim/pattern shader, one draw call per species
    submarine.ts  the bathyscaphe
    effects.ts    pellets, coins, sonar shells, bubbles, jellyfish
    post.ts       bloom + underwater lens pass
    shared.ts     global uniforms, caustics + sway shader patching
  audio/     WebAudio synthesis (ambience, motor, sfx)
  input/     keyboard, mouse, touch → SimInput
  ui/        HUD + sonar scope, dock, touch controls
  main.ts    game loop, modes (title / playing / paused), persistence
```

- **Simulation:** fixed 60 Hz steps with a frame-time clamp, so behaviour doesn't depend on frame rate. The `Sim` emits typed events (`coin`, `grow`, `sonar`, `veilfin-fed`…). Audio and UI consume those events and never poke at the simulation.
- **Complexity:** flocking uses a spatial hash, so neighbour queries are about O(N) rather than O(N²). Each fish rescans for food every 6th step, staggered. Terrain height lookups are O(1).
- **Rendering:** about 40 draw calls for the whole reef thanks to instancing. Caustics, plant sway and fish swimming all run in shaders patched onto Three's standard materials, so lighting, shadows and fog still work. Resolution adapts to hold frame rate.
- **Errors:** failures log a stable code (`E_SAVE_READ`, `E_AUDIO_INIT`, `E_WEBGL_UNAVAILABLE`, …) and never dump payloads. Missing WebGL shows a readable fix-it message.
- **Caching:** no runtime cache. Vite emits content-hashed assets, so a new deploy busts browser caches. The only persisted state is the save and settings in `localStorage`, and `parseSave` validates and clamps both on every load.

Design tokens and rules are in [DESIGN.md](DESIGN.md).

## Testing

```bash
npm test             # 36 Vitest unit tests: sim, economy, saves, terrain, layout, spatial hash
npm run test:e2e     # 8 Playwright end-to-end tests against the production build
```

The unit tests drive the renderer-free `Sim` directly. They cover movement and bounds, colliders, feeding and growth, coin drops, the magnet, starvation, shop rules, upgrades, tier progression, sonar, the Veilfin, and save round-trips, including hostile save data.

The e2e tests build the app, serve it, and play it in Chromium with real keyboard and pointer input. They cover the title render, steering, feeding, sonar, buying fish and parts, pause and resume, persistence across reloads, starting a new reef, the Veilfin reveal, and touch controls on a mobile viewport. They run at `?quality=low&scale=0.35`, so software GL in CI stays fast.

CI (`.github/workflows/deploy.yml`) runs typecheck, unit and e2e tests on every push and PR. On `main`, it then deploys `dist/` to GitHub Pages.
