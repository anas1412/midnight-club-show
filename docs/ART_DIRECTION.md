# Art direction

## The idea

A stop-motion puppet film set in an old house. The guests are felt-and-fur puppets with glass eyes and stitched clothes. The room is a miniature set lit by its own lamps. Everything in it was owned by someone before you.

All models are generated in code. That limit is the style: fur shells, felt, turned wood and brass are things code makes well.

## Quality bars

1. **Materials.** Every surface has colour, roughness and normal detail.
2. **Light.** Warm lamps with soft shadows, darkening in corners and under furniture, screen light that takes the film's colour, a visible projector beam.
3. **Form.** No razor edges: bevels, turned legs, soft cushions, folded curtains.
4. **Characters.** One continuous skinned body per guest, fur, clothes that cannot clip, blinking, head tracking, tail and ear motion, real walk, sit, idle and talk.
5. **Interface.** Reads as a game: icons, portraits, key glyphs, world-space elements.
6. **No glitches.** Every line of `GLITCH_CHECKLIST.md` ticked.
7. **Frame rate.** 60 fps at 1080p on a GTX 1650, with a quality setting that scales down.

## Palette

| Role | Colour |
|---|---|
| Soot (deepest shadow) | `#1B1410` |
| Walnut | `#4A2F1E` |
| Oak floor | `#7A5236` |
| Oxblood velvet | `#6E1423` |
| Bottle green | `#22553A` |
| Mustard | `#B98A2E` |
| Brass | `#C9A24B` |
| Lamp amber | `#FFB868` |
| Paper | `#EDE0C4` |

## Materials

Oak planks, walnut, damask wallpaper, plaster, velvet, woven rug, brass, felt, fur, straw, glass.

## Budgets (target hardware: GTX 1650, 4 GB)

| Item | Budget |
|---|---|
| Frame time | 16.6 ms at 1080p, medium quality |
| Draw calls | under 400 |
| Shadow-casting lights | 3 |
| Texture memory | under 256 MB |
| Triangles in view | under 600k |
