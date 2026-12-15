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
