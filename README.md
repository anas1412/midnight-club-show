# Midnight Movie Club

A place to watch things together: an old house with a big screen, built with three.js.

Play it at https://midnight-movie-club.vercel.app.

## Run

```
npm install
npm run dev
```

Then open http://127.0.0.1:5173.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build into `dist/` |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests |

## Television channels

The set in the corner plays YouTube live streams. The list is in [`src/show/channels.json`](src/show/channels.json): one entry per channel, a `name` and a `link` (any YouTube link to the video, or its id). Change it, push, and the next build has the new list.

In the game, walk up to the set and press the interact key; left and right turn the knobs. Everyone in a shared room sees the same channel. A channel that has gone off the air is skipped.

## Visitors

When someone enters or leaves a room, the page tells [`api/visit.mjs`](api/visit.mjs), which writes one line to Vercel's runtime log: an id, the room code, join or leave. The id is a keyed hash of IP address + User-Agent (the address itself is never logged), so it names a browser on a network, not a person; the same person on another network or browser is someone new. Needs a `VISITOR_SALT` environment variable on Vercel (any long random string; changing it resets everyone's ids).

Nothing is stored on the server and nothing is served. The list is built on your own computer:

```
npx vercel login && npx vercel link   # once
npm run visitors                      # fetch the last hour, update data/, print who is back
npm run visitors -- --watch           # the same every 10 minutes
npm run visitors -- --report          # just print what is already saved
```

**Vercel's free plan keeps runtime logs for one hour**, so run it at least that often (`--watch`, or cron every 30 minutes); visits in a gap are lost. It writes `data/visits.jsonl` (every event) and `data/visitors.json` (first and last seen, visits, minutes, rooms, who is inside now), both ignored by git. Being back after 30 minutes or more counts as a new visit. A leave is sent when the page closes and can be missed; someone with no leave is counted as gone after 30 minutes.

## Layout

| Folder | Contents |
|---|---|
| `src/core` | Engine loop, state machine, input, keyboard layout, settings, audio, fullscreen |
| `src/render` | Renderer, lighting, post-processing, generated textures and materials |
| `src/world` | The room, its props, layout and colliders |
| `src/characters` | Rig, generated body, fur, clothes, animation, and the cast |
| `src/player` | Movement, camera, seats |
| `src/show` | Screen, projector beam, built-in reel, theatre mode |
| `src/ui` | Interface |
| `docs` | Audit, art direction, glitch checklist |
| `legacy` | The single-file prototype, for reference |

All models and textures are generated in code. No downloaded assets.
