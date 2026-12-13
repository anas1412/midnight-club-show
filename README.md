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
