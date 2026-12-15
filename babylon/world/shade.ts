// How light leaves a shaded bulb, for every fitting in the house (lamp.ts, sconce.ts).
//
// A bulb's candela is its light per direction. A shade blocks directions; it does not weaken the
// light in the ones it leaves open. So each opening is a spot at the bulb's full candela, as wide as
// the opening is seen from the bulb: what the shade blocks is simply not sent.

/** The full angle of a round opening of `radius`, `distance` from the bulb along its axis, radians (a SpotLight's angle). */
export function opening(radius: number, distance: number): number {
  return 2 * Math.atan2(radius, distance);
}
