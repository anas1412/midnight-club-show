// What a character is doing this frame, free of any engine. Both builds' animators read it
// (src/characters/animator.ts, babylon/characters/animator.ts).

/** What the character is doing this frame. */
export interface Motion {
  /** Ground speed, metres a second. */
  speed: number;
  /** Turning rate, radians a second. */
  turn: number;
  seated: boolean;
  /** Height of the cushion top, when seated. */
  seatHeight: number;
  /** Which way the tail curls on the seat: positive to the right. */
  tailCurl: number;
  /** Half the clear width of the seat; arms tuck in front of the body when it is narrower than the guest. */
  seatWidth?: number;
  /** Where to look, relative to the body: yaw and pitch in radians. */
  gazeYaw: number;
  gazePitch: number;
  /** 0..1, how much the character is speaking. */
  talking: number;
  /** How much the ground behind rises, in radians: the tail is lifted by as much, to stay off the steps. */
  tailLift?: number;
}
