# Plan: Midnight Movie Club on Babylon.js

Written 2026-12-15. Decision: move from three.js to Babylon.js (WebGPU, with WebGL2 fallback) and Havok physics, and fix the five known weaknesses as part of the move. There are no users yet, so the plan optimises for the best end result, not for keeping old code.

## Why

Measured on the target machine (GTX 1650 laptop, Brave):

- **CPU-bound frames.** 25 ms frames with only 4.7 ms of GPU work, 642 draw calls and 1.16M triangles on High. The hall drops to 40 fps facing the mirror, and to about 15 fps while a room loads.
- **Collision is a pile of patches.** That shows in four invisible-wall bugs and two stair-jump bugs in one week. The patches are: 2D boxes, separate tail and nose checks, `tailBoxes`, the `OPEN` gaps at the stair ends, and turned boxes.
- **No gameplay tests.** The 50 tests cover pure logic. Everything visual and every movement bug was caught by hand.
- **`src/main.ts` is 1,369 lines.** Agents can't work on it in parallel.
- **Networking leans on PeerJS's free public signalling server.** Nobody has tested reconnects.

What Babylon brings for these:

- **Snapshot rendering on WebGPU** records the static scene into render bundles once and replays them, which cuts per-draw CPU cost.
- **Havok** comes with a character controller that has a real `maxStepHeight`, for stairs.
- GUI, inspector, profiler and loaders all come from one team.

## Success criteria

For the whole project, measured on the GTX 1650 in Brave:

| Measure | Today | Target |
|---|---|---|
| Frame rate in the hall, facing the mirror | ~40 fps | steady 60 fps |
| Worst frame while a room loads | ~66 ms (15 fps, as you reported it; not measured by me) | under 33 ms |
| CPU time per frame in the cinema, full room of 9 | not measured yet: phase 0 measures it | under 8 ms |
| Invisible walls / stair jumps found by the sweep | unknown | 0, for every guest |
| First load to the street, fresh cache | not measured yet: phase 0 measures it | not worse than today |
| Two-browser room test | none | passes in CI on every push |

## Phase 0: the spike (gate, 1–2 days, one agent)

Nothing else is rewritten until this passes.

- **Build:** a bare Babylon page with the cinema's shell (walls, floor, rug, sofas, screen, lamps) and two guests (Fox and Rat). Use the WebGPU engine with snapshot rendering in fast mode, through `SnapshotRenderingHelper`, and Havok with one character controller and real stairs.
- **The guests reuse the existing builder.** `characters/sdf.ts`, `mesher.ts` and `builder.worker.ts` don't import three.js. The worker's vertex and index arrays go into a Babylon `Mesh` and `Skeleton`.
- **Measure, in the same spot as today's build:**
  - frame time, CPU time per frame and draw calls
  - the stairs walked up and down by the controller, for jumps
- **Check first:** does `brave://gpu` report WebGPU as hardware accelerated? If Brave has it off, measure on WebGL2 as well. That's what Brave players would get.
- **Pass:** at least 30% less CPU time per frame than three.js in the same scene, and the stairs walked with no hand-written code.
- **Fail:** stay on three.js. Switch to its WebGPU renderer, add Rapier for collision, and carry out phases 1–5 on three.js instead.

## Phase 1: groundwork (in parallel, before the port)

These two don't depend on the engine. Run them at the same time as the spike, or right after it.

### 1a. Gameplay tests (one agent)

Use Playwright with Chromium. The tests drive the game through the debug handle (`window.game`): positions, levels, `standAt`, `climb`, `enter`, `leave`. They never click pixels, so the same tests run against the three.js build now and the Babylon build later. That's how the port proves it changed nothing.

- **Walkability sweep:**
  - for every guest, walk a grid of routes on each floor at walking speed, reading the position every frame
  - fail on any jump over 0.1 m in one frame
  - fail on any stop where nothing visible is within the guest's radius plus 0.1 m: an invisible wall. For now, "visible" means the render meshes, ray-tested.
- **Stairs:** up and down, every guest, stepping off sideways at both ends.
- **Screenshot tests:** the street, the hall, the cinema, the pause screen (1, 4 and 9 people; wide and narrow window), every guest seated in every seat type. Use a 1% pixel tolerance, with the GPU-dependent post effects switched off for the test.
- **Two browsers in one room:** host and join by code; both see each other on the same floor; chat arrives; host hand-over; the leaver's guest disappears.
- **CI:** a GitHub Actions job running all of it on every push. Screenshots run on a fixed headless GPU setting; frame-rate figures are not asserted in CI.

### 1b. Networking resilience (one agent)

- **Own signalling server:** our own PeerJS server, deployed beside the site. Free public PeerJS stays as a fallback only if ours is unreachable.
- **Reconnects:** a guest whose connection drops rejoins the same room as the same guest. When the host drops, the next guest in line takes over, which exists today but is untested. A sleeping tab resumes.
- **Tests:** added to the two-browser test (1a). Kill a peer's connection with Playwright's offline mode and assert the rejoin.

Files: `src/net/*`, `api/`, a new `server/` for signalling. None of it touches the engine.

### Phase 1b results (2026-12-15)

#### What changed

- **Our own broker, `server/`:** a Cloudflare Worker with one SQLite-backed Durable Object (`worker.js`, `wrangler.jsonc`). It speaks the protocol of PeerJS's own server (`peer` 1.0.2, whose source it follows), so the PeerJS client is unchanged.
  - **Why Cloudflare:** every host that stays awake for free wants a card (Fly.io, Koyeb, Northflank, Cloud Run's billing account). Render's free tier takes about a minute to wake. Cloudflare's Workers Free plan includes SQLite-backed Durable Objects, hibernating WebSockets wake in milliseconds, and the account already exists for the TURN relay.
  - **Free limits:** 100,000 requests a day; incoming WebSocket messages count 20:1 ([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)). Heartbeats are answered by the runtime's auto-response and don't wake the object. The docs don't say whether those count as requests: at worst a connected player costs about 864 a day, so about 115 players connected around the clock.
  - **Origins:** WebSocket and HTTP requests are accepted only from origins in `ALLOWED_ORIGINS`.
  - **Silent names:** closed after 75 s without a heartbeat, checked by an alarm every 30 s while anyone is connected. A hidden tab with no WebRTC link can send its heartbeat as little as once a minute, so the limit must be longer than that.
  - **Two deliberate differences from `peer` 1.0.2:**
    - An offer to a name nobody holds is answered "unavailable" at once, not after 5 s, and nothing is queued for absent names.
    - A holder coming back with its own token while its old socket lingers is sent OPEN again.
  - **Local:** `npm --prefix server ci`, then `npm run signal` (`wrangler dev` on 127.0.0.1:9000). `npm --prefix server run check` checks the protocol against a running broker; add `-- --sweep` for the two-minute silent-name check.
- **Client broker choice, `src/net/broker.ts`:**
  - `VITE_PEER_SERVER` names our broker. The client checks it with `GET <server>/peerjs/id` (4 s timeout, answer kept for 20 s). If the variable is unset or the server doesn't answer, it uses PeerJS's public broker.
  - Anyone looking for a room checks every broker that answers, the room's own first. So a room opened on the public broker while ours was down is still found.
  - The page sends the first check while the house loads.
- **Reconnects, `src/net/session.ts` and new `src/net/rejoin.ts`:**
  - **Returning key.** Each tab gets a secret, sent with `pick` as `k`. A guest whose link drops knocks again and asks for its own guest with the same key. The host takes the new link in place of the old one, even before it notices the old one died.
  - **Same path for a lost link and a lost host.** Every guest knocks first. If nobody answers, the guests claim the room's name in line order, one 8 s turn apart. A guest's turn starts only after it has seen the name free, so the order holds when a crashed host's name expires late. The broker lets only one browser hold a name, so two claiming at once is harmless. The way back in gives up after 120 s.
  - **Broker line repaired in place.** If the line to the broker drops, links between browsers are left alone, and a 2 s watchdog calls `peer.reconnect()`. It also runs at once on `online`, `visibilitychange` and `resume`.
  - **Room moved while the host was away.** If the old host reconnects and finds its room name taken (someone took the room over while it was away), it walks back in as a guest.
  - **Two bugs fixed that threw guests out of the room:**
    - A blip on the line to the broker (`network` error).
    - A call to someone who had just left (`peer-unavailable`, which PeerJS reports on the whole peer).

    Both errors used to destroy the guest's peer.
- **Protocol:** `PROTOCOL` 12 → 13. `pick` now carries `k`. An older copy of the game is still told to refresh, as before.
- **Harness:** `tests/net-harness.html` runs the real `Session` with no 3D scene, exposed as `window.net` (`host`, `join`, `status`, `dropHostLink`). Open it on the dev server at `/tests/net-harness.html?want=<guest>`. It is not part of the build.

#### What was verified

- **Unit tests:** `npm test` gives 110 passing. Of those, 15 new `tests/session.test.ts` cases run real `Session` objects on an in-memory fake of PeerJS and the broker, modelled on the PeerJS 1.5.5 and `peer` 1.0.2 source. They cover:
  - a drop seen by one side
  - a drop seen by both sides
  - 20 s without network
  - a broker line drop
  - stray broker errors
  - the host closing the page
  - the host crashing: the takeover lands between 75 and 90 s
  - `giveHost`
  - the old host coming back after the room moved
  - a tab asleep for 60 s and for 7 s
  - fallback to the public broker

  `tests/rejoin.test.ts` covers the line-order rules. Breaking the returning key or the error handling on purpose makes the matching tests fail.
- **Worker broker, `server/check.mjs` against `wrangler dev`:**
  - All 11 protocol checks pass: health, id, OPEN, ID-TAKEN, offer and answer passed on with the sender filled in, EXPIRE for an absent name, heartbeat, holder returning with its token, name freed on close, and another site's origin refused (tested with an origin list set).
  - `--sweep`: a silent socket was let go after 90.4 s, which is 75 s plus up to one 30 s sweep, and a heartbeating one was kept.
  - A first sweep run failed, because I had started a second local instance on the same local database ("database is locked"). The clean rerun passed.
- **Real browsers, against the Worker:** three and then four tabs of the built-in browser (Chromium) on the harness, Vite dev with `VITE_PEER_SERVER=http://127.0.0.1:9000/`, `wrangler dev` on :9000.
  - **Guest drop:** back as the same guest (1) 1.8 s after its WebRTC link was closed, hearing both others.
  - **Host tab closed:** the guests noticed the silence, guest 1 held the room's name 389 ms later, and guest 2 was back as itself 1.2 s after that.
  - **Broker killed hard and replaced** with an empty one (processes stopped, local state deleted): the room carried on with no interruption, re-registered its names on the new broker, and a new tab joined it.
  - Real PeerJS clients stayed registered past the 75 s limit, so the heartbeat auto-response keeps them alive.
- **Real browsers, against the first Node version** (`peer` 1.0.2, since replaced; the client code is the same): four tabs, same setup.
  - **Guest drop:** the guest's WebRTC link was closed with `RTCPeerConnection.close()`. The guest was back as the same guest (1) 46 ms later, on a new peer id, hearing the others' positions again. The host saw it leave for 44 ms.
  - **Broker killed mid-room:** positions kept flowing and the host's line read `lost`. After a restart the host had its room name back within 515 ms, and a fourth tab joined.
  - **Host tab closed:**
    - The pane sent no goodbye, so this tested the crash path.
    - About 10 s after the close, the guests' silence detection fired. The first in line (1) held the room's name 385 ms after that, and guests 2 and 3 were back as themselves within 150 ms.
    - The broker log shows the name leaving and being claimed again.
  - **Fallback:** with our server stopped, a new room opened on the public broker in 1.5 s and a guest found it there.
- **Not verified:**
  - Two separate machines, mobile, and real sleep. "Sleep" was simulated in the unit tests by pausing a browser's timers and cutting its network.
  - The public broker's own name-expiry time.
  - The Worker running on Cloudflare: nothing was deployed, so everything above ran on local `wrangler dev`.
  - Whether the Workers Free plan asks for a card. No Cloudflare page I read says either way: the [Workers pricing page](https://developers.cloudflare.com/workers/platform/pricing/) says only "By default, users have access to the Workers Free plan", and the sign-up page wasn't read. That SQLite-backed Durable Objects are on the free plan *is* stated: "Workers Free plan: Only Durable Objects with SQLite storage backend are available" ([Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/); [changelog, 2025-04-07](https://developers.cloudflare.com/changelog/2025-04-07-durable-objects-free-tier/)).
  - Fallback against the Worker version: not rerun, since the client's fallback code is unchanged since it passed against the Node version.

#### What you must do

Nothing has been logged into, created or deployed. From the repository root, in PowerShell:

1. **Install and sign in** (opens a Cloudflare sign-in page; use the account that holds the TURN key):
   ```powershell
   npm --prefix server ci
   ```
   ```powershell
   cd server; npx wrangler login
   ```
2. **Deploy** (still in `server/`). It prints the Worker's address, `https://midnight-movie-club-signal.<your-subdomain>.workers.dev`. If Cloudflare asks for a workers.dev subdomain first, pick one.
   ```powershell
   npx wrangler deploy
   ```
3. **Check it** (replace `<address>`): `{"ok":true}` from the first, and all 11 checks passing from the second.
   ```powershell
   curl.exe https://<address>/health
   ```
   ```powershell
   node check.mjs https://<address> --origin=https://midnight-movie-club.vercel.app
   ```
4. **Origins:** if the game is served from anywhere other than https://midnight-movie-club.vercel.app, add those origins to `ALLOWED_ORIGINS` in `server/wrangler.jsonc` and deploy again. Vercel preview URLs are not listed, so previews fall back to the public broker.
5. **Point the game at it** (from the repository root; it asks for the value, `https://<address>/`). Vite builds the value in at build time, so it takes effect on the next deploy of `main`:
   ```powershell
   vercel env add VITE_PEER_SERVER production
   ```
6. After that deploy, play a room on the site and check `game.session.brokerName` in the console: it should be `'own'`.

#### For the two-browser tests (1a)

Cases to add in `e2e/`:

- Join, then `net.dropHostLink()` (harness) or the same through `game.session` in the game. Assert the same guest number within 5 s and fresh positions on every side.
- Close the host's page with `page.close({ runBeforeUnload: true })`, and also kill its context. Assert the next guest in line hosts within 15 s and everyone keeps their guest number.
- Kill and restart the local broker process mid-room. Assert positions keep flowing, then a new page can join.
- Start with no broker running. Assert `brokerName === 'public'` and that a second page joins. Needs internet; mark it optional in CI.

Unverified: whether Playwright's `context.setOffline(true)` cuts WebRTC data channels. Check it before relying on it. `dropHostLink()` and killing the broker are known to work.

## Phase 2: the new structure (one agent, after the spike passes)

A fresh `src/` laid out for agents working in parallel. Each folder is owned by one workstream in phase 3.

```
src/
  app/        boot, state machine, frame loop, settings  (was main.ts top and bottom)
  engine/     Babylon engine and scene creation, quality levels, snapshot control, profiler
  world/      layout, floors and levels, props, lights, exterior   (layout.ts and colliders math kept)
  physics/    Havok setup, character controller, prop and stair colliders
  characters/ SDF builder (kept), Babylon mesh and skeleton, animator, fur, clothes
  player/     local and remote players, camera, seats, walks (doorway, stairs, leave)
  show/       screen, projector, TV, YouTube tube, screen share
  net/        session, protocol, voice, relay  (kept)
  ui/         HUD, plates, chat, people, talkers, icons  (kept, DOM)
```

- **Rule:** no file over 400 lines, and the frame loop only calls `update(dt)` on each system.
- **The 39 files with no three.js import move over as they are:** net, input, settings, keyboard layout, the SDF builder and worker, procedural textures, layout, collider math, seats, channels, share, chat, people, icons and menu.

## Phase 3: the port (four agents in parallel, after phase 2)

Each workstream runs in its own git worktree and branch, owns its folders, and is done only when the phase 1 tests pass against it.

### 3a. World and rendering: `engine/`, `world/`

- **The buildings:** street, house front, hall, stairs and cinema, built from the same dimensions in `layout.ts`. Use Babylon PBR materials with the existing procedural textures; they're plain pixel arrays.
- **Lights and shadows:** at most one shadow-casting light per floor.
- **Per-floor drawing:** only the floor you're on is drawn. The other floor and the street go to a disabled node, which fixes the hall's frame rate.
- **Fewer draw calls:** instances for repeated parts (balusters, books, chair legs, lamp parts). Merge static meshes per floor.
- **Mirror:** a mirror texture at half resolution, refreshed every second frame, and only while it's in view.
- **Snapshot rendering:** on for each floor's static scene, refreshed when a floor changes.

### 3b. Physics and movement: `physics/`, `player/`

- **Floors and stairs:** Havok static bodies for floors, walls and stairs, with real step geometry.
- **Props:** each prop's collider comes from its own geometry. Boxes and capsules built from the prop's parts, never the room's square around them.
- **Guests:** each guest gets a character controller. It's a capsule sized from the built body, with `maxStepHeight` set to one stair riser. Tails and snouts are separate small shapes that push the guest, as today.
- **Removed:** `crossStairs`, `stairHeight`, `tailLiftAt`, `tailBoxes`, the `OPEN` gaps, the scripted stair walk (`climb`) and the turned-box code. Leaving the house still uses the scripted walk out of the front door.
- **Known risk:** forum reports say the controller loses ground contact for a frame on the way down stairs. Smooth the "on ground" state over 3 frames before using it for animation.

### 3c. Characters: `characters/`

- **Skinned meshes:** the SDF builder's output becomes Babylon skinned meshes with the same rig, animator, springs and IK.
- **Fur shells, clothes creases and the face:** ported from three.js shader patches to Babylon material plugins. These are the only custom shaders on the characters.
- **Done when:** every guest matches its three.js screenshot from 1a within tolerance: standing, walking and seated.

### 3d. Show and post: `show/`, `engine/post`

- **Screen and projector:** the cinema screen, the projector beam and screen share, using Babylon video textures.
- **TV:** the CRT shader and its channel change, as a node material or a shader material.
- **YouTube tube:** the CSS-placed iframe stays HTML and is placed from Babylon's camera matrices.
- **Post effects:** bloom, grade and output in Babylon's default rendering pipeline, matched to the current look. Occlusion moves to Babylon's SSAO2, or is dropped if it costs more than 1 ms on the GTX 1650; today it costs 4.5 ms.

## Phase 4: join, measure, tune (one agent)

- **Merge** 3a–3d in that order, running the full phase 1 test suite after each merge.
- **Measure the success criteria table** on the GTX 1650 in Brave and write the numbers into this file.
- **Tune** until every target is met. Each fix is its own commit with its measurement.

## Phase 5: ship

- **Delete three.js:** remove the dependency and every leftover import.
- **Deploy** to a Vercel preview URL first, then play a real session there with two people on two machines.
- Promote to production only after that session.

## Order and agents

| When | Agents | Work |
|---|---|---|
| Day 1–2 | 3 | Phase 0 spike · 1a tests · 1b networking |
| After the spike passes | 1 | Phase 2 structure (1a and 1b keep going) |
| After phase 2 | 4 | 3a · 3b · 3c · 3d |
| After the port | 1 | Phase 4, then phase 5 |

## Rules for every agent

- **One worktree and one branch per workstream** (`port/world`, `port/physics`, …). Touch only your own folders.
- **Done** means the phase 1 tests pass, not "it compiles". Report measured numbers, never guesses.
- **Commits:** no Claude attribution in commits. Never commit `.claude/` or `.env.local`.
- **Nothing reaches `main`** without the full test suite passing. Nothing is deployed to production outside phase 5.
- **Keep the house's look** (`docs/ART_DIRECTION.md`) and the fixes in `docs/GLITCH_CHECKLIST.md`.

## Open questions, unverified

- **Brave and WebGPU:** whether Brave on Windows has WebGPU on by default. Phase 0 checks it in `brave://gpu`.
- **Snapshot mode and video:** fast snapshot mode has had bugs with video textures and instanced-mesh visibility. Forum reports say they're fixed in recent versions, but the spike must confirm it with the cinema screen playing.
- **Babylon's latest version:** 9.29.0 (October 2026) is the newest release found. A later one may exist; pin whatever is current when phase 0 starts.

## Sources

- [Announcing Babylon.js 9.0 (Microsoft, 2026-03-26)](https://blogs.windows.com/windowsdeveloper/2026/03/26/announcing-babylon-js-9-0)
- [Babylon.js 9.29.0 released (gamedev.net)](https://gamedev.net/news/5796-babylonjs-9270-released/)
- [`PhysicsCharacterController` type definitions, `maxStepHeight` (@babylonjs/core 9.18.0)](https://app.unpkg.com/@babylonjs/core@9.18.0/files/Physics/v2/characterController.d.ts)
- [Forum: character controller loses ground contact on stairs](https://forum.babylonjs.com/t/physics-character-controller-step-height/61069)
- [WebGPU snapshot rendering docs](https://documentation-epx38z8s4-babylonjs.vercel.app/setup/support/webGPU/webGPUOptimization/webGPUSnapshotRendering)
- [Forum: VideoTexture support for snapshot rendering](https://forum.babylonjs.com/t/videotexture-support-for-snapshot-rendering/63634)
- [Forum: instanced mesh visibility under fast snapshot rendering](https://forum.babylonjs.com/t/visibility-of-instancedmesh-is-not-reflected-under-fast-snapshot-rendering/63251)
- [WebGPU supported in major browsers (web.dev)](https://web.dev/blog/webgpu-supported-major-browsers)
- [Brave's GPU fingerprinting protections (Windows Report)](https://windowsreport.com/brave-browser-makes-gpu-fingerprinting-harder-with-new-privacy-protections/)
