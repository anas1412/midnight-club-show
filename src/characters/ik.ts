import { Matrix4, Quaternion, Vector3 } from 'three';

const x = new Vector3(), y = new Vector3(), z = new Vector3(), m = new Matrix4();
const dir = new Vector3(), ortho = new Vector3(), knee = new Vector3();

/** The rotation that points a bone's bind direction (straight down) along `down`, with its front toward `forward`. */
export function aim(down: Vector3, forward: Vector3, out: Quaternion): Quaternion {
  y.copy(down).negate().normalize();
  z.copy(forward).addScaledVector(y, -forward.dot(y));
  if (z.lengthSq() < 1e-8) z.set(0, 0, 1).addScaledVector(y, -y.z);
  z.normalize();
  x.crossVectors(y, z);
  return out.setFromRotationMatrix(m.makeBasis(x, y, z));
}

/**
 * Two-bone leg: given the hip and where the ankle should be, finds the
 * rotations of the upper and lower bone. `pole` is the way the knee bends.
 * All in the character's own space.
 */
export function solveLeg(hip: Vector3, ankle: Vector3, pole: Vector3, upper: number, lower: number, outUpper: Quaternion, outLower: Quaternion): void {
  dir.subVectors(ankle, hip);
  const reach = Math.min(Math.max(dir.length(), 1e-4), upper + lower - 1e-3);
  dir.normalize();
  const cosA = Math.max(-1, Math.min(1, (upper * upper + reach * reach - lower * lower) / (2 * upper * reach)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  ortho.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (ortho.lengthSq() < 1e-8) ortho.set(0, 0, 1);
  ortho.normalize();
  knee.copy(dir).multiplyScalar(cosA * upper).addScaledVector(ortho, sinA * upper);
  aim(knee, ortho, outUpper);
  // From the knee to where the ankle actually lands.
  knee.multiplyScalar(-1).addScaledVector(dir, reach);
  aim(knee, ortho, outLower);
}
