// Two-bone leg IK, in Babylon math (port of src/characters/ik.ts). The game's data is authored in
// three.js's right-handed space and the scene uses useRightHandedSystem, so vectors and
// quaternions carry over unchanged. Babylon's Matrix.FromXYZAxesToRef puts each axis where
// Quaternion.FromRotationMatrixToRef reads a column (checked in math.vector.pure.js), the same
// basis three's Matrix4.makeBasis builds; Quaternion.RotationQuaternionFromAxisToRef does both.
import { Quaternion, Vector3 } from '@babylonjs/core';

const x = new Vector3(), y = new Vector3(), z = new Vector3();
const dir = new Vector3(), ortho = new Vector3(), knee = new Vector3();

/** The rotation that points a bone's bind direction (straight down) along `down`, with its front toward `forward`. */
export function aim(down: Vector3, forward: Vector3, out: Quaternion): Quaternion {
  down.negateToRef(y).normalize();
  z.copyFrom(forward);
  y.scaleAndAddToRef(-Vector3.Dot(forward, y), z);
  if (z.lengthSquared() < 1e-8) z.set(-y.x * y.z, -y.y * y.z, 1 - y.z * y.z);
  z.normalize();
  Vector3.CrossToRef(y, z, x);
  return Quaternion.RotationQuaternionFromAxisToRef(x, y, z, out);
}

/**
 * Given the hip and where the ankle should be, finds the rotations of the upper and lower bone.
 * `pole` is the way the knee bends. All in the guest's own space.
 */
export function solveLeg(hip: Vector3, ankle: Vector3, pole: Vector3, upper: number, lower: number, outUpper: Quaternion, outLower: Quaternion): void {
  ankle.subtractToRef(hip, dir);
  const reach = Math.min(Math.max(dir.length(), 1e-4), upper + lower - 1e-3);
  dir.normalize();
  const cosA = Math.max(-1, Math.min(1, (upper * upper + reach * reach - lower * lower) / (2 * upper * reach)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  ortho.copyFrom(pole);
  dir.scaleAndAddToRef(-Vector3.Dot(pole, dir), ortho);
  if (ortho.lengthSquared() < 1e-8) ortho.set(0, 0, 1);
  ortho.normalize();
  dir.scaleToRef(cosA * upper, knee);
  ortho.scaleAndAddToRef(sinA * upper, knee);
  aim(knee, ortho, outUpper);
  // From the knee to where the ankle actually lands.
  knee.scaleInPlace(-1);
  dir.scaleAndAddToRef(reach, knee);
  aim(knee, ortho, outLower);
}
