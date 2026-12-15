/** A place to sit. `y` is the height of the cushion top. */
export interface Seat {
  id: number;
  x: number; y: number; z: number;
  /** Direction the sitter faces. */
  yaw: number;
  /** Which way a sitter's tail curls, and how tightly. */
  tail: number;
  /** Half the clear width a sitter has here. */
  width: number;
  occupant: string | null;
}

/** How near a seat a guest must stand to sit on it, metres. */
export const SEAT_REACH = 1.5;

/** The closest empty seat within `maxDist` of a point on the floor, if any. */
export function nearestFreeSeat(seats: readonly Seat[], x: number, z: number, maxDist = SEAT_REACH): Seat | null {
  let best: Seat | null = null, bestDist = maxDist;
  for (const s of seats) {
    if (s.occupant) continue;
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bestDist) { bestDist = d; best = s; }
  }
  return best;
}

/** Where to stand after getting up: just in front of the seat. */
export function standPoint(seat: Seat, clearance = 0.95): { x: number; z: number } {
  return { x: seat.x + Math.sin(seat.yaw) * clearance, z: seat.z + Math.cos(seat.yaw) * clearance };
}
