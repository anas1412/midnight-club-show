import { AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, FrontSide, Matrix3, Mesh, Points, ShaderMaterial, Vector3 } from 'three';
import { seeded } from '../core/math';

export interface Beam {
  object: Mesh;
  dust: Points;
  update(time: number, level: number): void;
}

/**
 * The projector's light in the air: a soft-edged cone from the lens to the
 * screen, with dust drifting through it.
 */
export function createBeam(lens: Vector3, centre: Vector3, width: number, height: number): Beam {
  // The beam is a cone of lit air. Its shape is described by three vectors:
  // any point in it is lens + z * axis + x * u + y * v with x*x + y*y <= z*z.
  // The mesh below is only its outer skin; the shader works out how much of
  // the cone each line of sight passes through, which is what makes it glow.
  const axis = centre.clone().sub(lens);
  const u = new Vector3(width * 0.56, 0, 0), v = new Vector3(0, height * 0.6, 0);
  const basis = new Matrix3().set(u.x, v.x, axis.x, u.y, v.y, axis.y, u.z, v.z, axis.z);
  const SEG = 48;
  const pos: number[] = [lens.x, lens.y, lens.z, centre.x, centre.y, centre.z], idx: number[] = [];
  for (let i = 0; i < SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    pos.push(centre.x + Math.cos(a) * u.x, centre.y + Math.sin(a) * v.y, centre.z);
    const p = 2 + i, q = 2 + ((i + 1) % SEG);
    idx.push(0, q, p, 1, p, q);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setIndex(idx);
  const mat = new ShaderMaterial({
    uniforms: { level: { value: 0 }, time: { value: 0 }, uLens: { value: lens.clone() }, uInverse: { value: basis.clone().invert() } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    // Draw only the far skin, so each line of sight is counted once, even from inside the beam.
    side: basis.determinant() < 0 ? FrontSide : BackSide,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float level, time; uniform vec3 uLens; uniform mat3 uInverse; varying vec3 vWorld;
      float overlap(float a0, float a1, float b0, float b1) { return max(0.0, min(a1, b1) - max(a0, b0)); }
      void main() {
        vec3 dir = normalize(vWorld - cameraPosition);
        vec3 o = uInverse * (cameraPosition - uLens), d = uInverse * dir;
        // Where the ray is between the lens and the screen.
        float t0 = (0.03 - o.z) / d.z, t1 = (1.0 - o.z) / d.z;
        float lo = max(0.0, min(t0, t1)), hi = max(t0, t1);
        // Where it is inside the cone: a quadratic in the distance along the ray.
        float a = d.x * d.x + d.y * d.y - d.z * d.z;
        float b = 2.0 * (o.x * d.x + o.y * d.y - o.z * d.z);
        float c = o.x * o.x + o.y * o.y - o.z * o.z;
        float disc = b * b - 4.0 * a * c;
        float len = 0.0, mid = 0.5;
        if (disc > 0.0 && abs(a) > 1e-6) {
          float s = sqrt(disc), r0 = (-b - s) / (2.0 * a), r1 = (-b + s) / (2.0 * a);
          float n = min(r0, r1), f = max(r0, r1);
          if (a > 0.0) { len = overlap(lo, hi, n, f); mid = (max(lo, n) + min(hi, f)) * 0.5; }
          else {
            float before = overlap(lo, hi, -1e6, n), after = overlap(lo, hi, f, 1e6);
            len = before + after;
            mid = before > after ? (lo + min(hi, n)) * 0.5 : (max(lo, f) + hi) * 0.5;
          }
        }
        float z = clamp(o.z + d.z * mid, 0.03, 1.0);
        float flicker = 0.93 + 0.07 * sin(time * 53.0) * sin(time * 17.0);
        // More air crossed means more glow, levelling off so it never whites out.
        // The light is densest on the axis and thins to nothing at the rim, so the beam has no hard edge.
        vec3 p = o + d * mid;
        float rim = clamp(dot(p.xy, p.xy) / max(p.z * p.z, 1e-4), 0.0, 1.0);
        float core = (1.0 - rim) * (1.0 - rim);
        float glow = 0.5 * (1.0 - exp(-len * 0.45)) * core * (0.55 / (0.25 + z));
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.84) * glow * flicker * level, 1.0);
      }`,
  });
  const object = new Mesh(geo, mat);
  object.userData.noAO = true;
  object.frustumCulled = false;

  const rnd = seeded(77), COUNT = 260;
  const dustPos = new Float32Array(COUNT * 3), seeds = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const t = 0.12 + rnd() * 0.85, x = (rnd() - 0.5) * width * t, y = (rnd() - 0.5) * height * t;
    dustPos[i * 3] = lens.x + (centre.x - lens.x) * t + x;
    dustPos[i * 3 + 1] = lens.y + (centre.y - lens.y) * t + y;
    dustPos[i * 3 + 2] = lens.z + (centre.z - lens.z) * t;
    seeds[i] = rnd();
  }
  const dustGeo = new BufferGeometry();
  dustGeo.setAttribute('position', new BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('seed', new BufferAttribute(seeds, 1));
  const dustMat = new ShaderMaterial({
    uniforms: { level: { value: 0 }, time: { value: 0 }, scale: { value: 1 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float seed; uniform float time, scale; varying float vTwinkle;
      void main() {
        vec3 p = position;
        p.y += sin(time * 0.3 + seed * 40.0) * 0.05; p.x += cos(time * 0.23 + seed * 70.0) * 0.05;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vTwinkle = 0.5 + 0.5 * sin(time * (0.6 + seed) + seed * 90.0);
        gl_PointSize = scale * (0.006 + 0.008 * seed) / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float level; varying float vTwinkle;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.85) * smoothstep(0.5, 0.1, d) * vTwinkle * 0.5 * level, 1.0);
      }`,
  });
  const dust = new Points(dustGeo, dustMat);
  dust.frustumCulled = false;

  return {
    object, dust,
    update(time, level) {
      mat.uniforms.level.value = level; mat.uniforms.time.value = time;
      dustMat.uniforms.level.value = level; dustMat.uniforms.time.value = time;
      object.visible = dust.visible = level > 0.002;
    },
  };
}
