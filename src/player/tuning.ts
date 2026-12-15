/**
 * How the player moves and sees: the numbers alone, with no engine behind them, so the game and
 * any other build of it read the same ones.
 */

/** Ground speeds, m/s. */
export const WALK = 1.15, RUN = 2.1;

/** The camera's lens: vertical field of view in degrees, and its near and far planes in metres. */
export const LENS = { fov: 52, near: 0.08, far: 120 };

/** The third-person camera on its spring arm (camera.ts). */
export const VIEW = {
  /** Radians turned per pixel of mouse movement. */
  yawPerPixel: 0.0026,
  pitchPerPixel: 0.0022,
  /** Pitch at the start and its limits, radians: positive looks down from above. */
  pitch: 0.22,
  pitchMin: -0.6,
  pitchMax: 1.1,
  /** Arm length at the start and its longest, metres; one wheel step changes it by `zoomStep`. */
  zoom: 2.6,
  zoomMax: 4.2,
  zoomStep: 0.55,
  /** Shorter than `firstPersonBelow` the arm snaps to first person when zooming in, or to `nearest` when zooming out. */
  firstPersonBelow: 0.9,
  nearest: 1.2,
  /** How far above the head bone the arm is fixed. */
  overHead: 0.17,
  /** How far the camera keeps from walls and furniture, metres. */
  armMargin: 0.22,
  /** How fast the arm shortens when something comes between, and lengthens again, 1/s. */
  armIn: 20,
  armOut: 5,
};

/** First steps are learnt by doing them: the hints go for good once the player has looked about this many pixels and walked this many metres. */
export const FIRST_STEPS = { look: 600, walk: 2.5 };
