# Powder Rush

Arcade multiplayer downhill snowboard racing in the browser. Up to 8 riders race over WebRTC, with bots filling empty slots.
The design spec lives in the "Powder Rush — Game Spec" doc; this repo is the first playable build of it.

## Run

```bash
npm install
npm start            # http://localhost:8100
```

Open the URL in two browser windows to race yourself online. `?room=ABC123` joins a private room directly.
`?autopilot` lets a bot drive your rider (handy for testing and attract mode).

## What's in this build

- **Modes:** Quick Play (public matchmaking, 20 s lobby timer, bots fill to 6), Private Room (6-letter code or link, host picks track, time, weather, bots), Practice vs bots, Trick Run, Time Trial (ghost of your best run), Free Ride.
- **Tracks:** the 5 spec tracks, generated from seeds: spline centreline, banked berms from curvature, kickers (S/M/L, side-by-side line choices), rollers, step-down drops, rails, boost-pad ice chutes, ice patches, 7 checkpoint gates, a finale kicker into the finish arena.
- **Riding:** fixed 120 Hz arcade physics: edge-grip carving, skids, tuck, powder/ice/groomed surfaces, charged ollie and perfect pop, crest takeoffs, spins and flips with auto-finish, 4 grabs plus tweaks, boardslides, landing windows, stomps, wipeouts and respawns, trees and rocks, bumps, drafting.
- **Tricks and boost:** combo multiplier (max x5), points fill boost, Super Boost on a full meter, signature tricks (LB+RB at full boost).
- **Riders and boards:** 8 riders and 6 boards with spec stats; procedural characters with IK legs and arms.
- **World:** chunked heightfield terrain with 3 LODs, snow material (corduroy, wind ripples, ice gloss, sun glints), persistent board tracks, carve spray, powder plumes and boost particles, snowfall, instanced forests, rocks, chalets with lit windows, gondola, crowd, distant ridged peaks.
- **Sky:** time-of-day keyframes (6 presets plus a 20-minute live cycle), sun and moon lighting with shadows, stars, Milky Way, cloud layer, ray-marched aurora, fog, weather.
- **Input:** Gamepad API standard mapping (Xbox, PlayStation and more) with rumble, keyboard with eased steering, full menu navigation by pad.
- **Netcode:** WebSocket matchmaking and signalling (`server.js`), host-star WebRTC DataChannels (`u` unreliable for state, `r` reliable for events), server relay fallback, clock sync, interpolation of rivals, host validation (speed cap, displacement, respawn position, score rate), host migration.

## Where it differs from the spec

| Spec | This build |
| --- | --- |
| WebGPU renderer with SSR, SSGI, volumetric clouds | Three.js WebGL2 with shadows, bloom, ACES tone mapping and a 2D cloud layer |
| Deformable snow heightmap with parallax depth | Persistent ribbon tracks laid on the snow |
| ~60k-triangle riders, spring bones, 120 animation clips | Procedural primitive riders posed by IK |
| Client prediction with rewind and replay on the host | Each client simulates its own rider; the host validates and corrects, and owns race state |
| Best-scored peer hosts; regional queues | First player in the room hosts; one global queue |
| Managed TURN relay | Falls back to relaying game messages through the WebSocket server |
| Half-pipe, hips, wall rides, branching shortcuts, moguls | Not built yet; side-by-side kicker lines give the line choice |
| Photo finish, replays, photo mode, emotes, split-screen, outfits and unlocks | Not built yet |

## Layout

- `server.js`: static files, quick play and private rooms, signalling, relay fallback
- `src/main.js`: renderer and post, menus, online flow, main loop
- `src/world/`: `track.js` (generator and heightfield), `terrain.js`, `sky.js`, `props.js`
- `src/rider/`: `physics.js`, `model.js`, `bot.js`
- `src/game/`: `race.js` (race rules and network roles), `camera.js`
- `src/net/net.js`, `src/fx/`, `src/ui/hud.js`, `src/input.js`, `src/audio.js`, `src/config.js`
