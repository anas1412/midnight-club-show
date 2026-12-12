# Glitch checklist

Each glitch seen in the prototype, its cause, and how the rebuild removes it. A box is ticked only after it has been checked in the running game.

| # | Glitch | Cause | Fix in the rebuild | Checked |
|---|---|---|---|---|
| 1 | Outlines crack and poke out of shapes | Back-face hulls scaled per axis | No ink outlines; form comes from light and material | [x] stills |
| 2 | Dark blotches on faces and backs | Shadow bias, 512 px shadow maps | One shadow per light at 1024 to 2048 px with normal bias | [x] stills |
| 3 | Flicker where surfaces overlap (rug, trim, door, frames) | Coplanar planes fighting for depth | Real thickness on every part; nothing coplanar | [ ] |
| 4 | Name tags visible through walls | Depth test switched off | Name tags are depth tested | [ ] |
| 5 | Projector beam is a hard flat shape | Four flat polygons | Round cone that fades at its edges | [x] stills, side and behind |
| 6 | Blur smears tags and the beam | Depth-of-field pass ignores them | Depth of field removed from play | [x] |
| 7 | Camera passes through furniture and hats | Camera only tested against walls | Camera arm is cast against every collider | [ ] |
| 8 | Rear wall pops in and out | Wall hidden when the camera leaves the room | Camera stays inside the room | [ ] |
| 9 | Seated guests sink into cushions | Seat height guessed per prop | Seat height comes from the prop that owns the seat | [x] futon, wingback, armchair |
| 10 | Limbs pass through the body | No skeleton, parts are unconnected | One skinned body per guest | [x] Fox, Rat, Crow |
| 11 | Clothes and fur intersect | Separate shapes placed by hand | Clothes are an offset of the body surface | [x] stills; not yet in motion |
| 12 | Bookshelf changes on reload | Unseeded random numbers | Seeded generator | [ ] |
| 13 | Movement broken on AZERTY | Reads typed characters | Reads physical key positions | [x] unit tests and layout detection; not typed on AZERTY hardware |

Unticked rows are not claimed: 3, 7 and 8 need the game in motion in a visible window, 4 has no name tags to test yet, 12 has not been compared load against load.
