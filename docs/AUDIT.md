# Audit of the prototype

Source audited: `legacy/prototype.html` (one file, 572 lines). Nothing from it is reused; it is kept for reference only.

## Code

- One HTML file. Functions are dense one-liners, state is global, there are no types and no tests.
- The prompt's HTML is rewritten every frame.
- Scene layout, collision boxes and seats are hard-coded numbers scattered through the file.

## Input

- Movement reads `event.key`, the *character* a key types. On an AZERTY keyboard the W and A characters sit in different places, so movement is broken there.
- No rebinding and no way to show the right key label for the player's keyboard.

## Characters

- Built from unconnected spheres, capsules and boxes. There is no skeleton.
- Limbs are separate cylinders that swing through the body. Feet are boxes.
- Tails pass through seat backs. Seated guests sink into cushions.
- No animation beyond swinging cylinders and a bobbing head.

## Props

- Boxes with razor edges and flat colours. No texture coordinates, no surface detail.
- Bookshelf contents are random on every load.

## Glitches

See `GLITCH_CHECKLIST.md` for the list and the fix for each.

## Lighting

- Three-step toon ramp, two point lights, one spot.
- No ambient occlusion, no reflected light, no reflections. Objects do not sit on the floor.

## Interface

- HTML rectangles over a canvas: bordered boxes and text chips. No icons, no portraits.
- Key hints are text in boxes and always show QWERTY letters.

## The show

- The built-in film is redrawn on the CPU every frame.
- Grain, colour fringing and vignette are applied on top of the film image.
- No fullscreen.

## Performance

- Never measured. Two point-light shadows (six passes each), two spot shadows, bloom and depth of field.
