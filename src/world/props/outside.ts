import { CanvasTexture, Color, MeshBasicNodeMaterial, MirroredRepeatWrapping, SRGBColorSpace } from 'three/webgpu';
import { cameraPosition, clamp, color, dot, Fn, max, min, mix, normalize, positionWorld, smoothstep, step, texture, uv, vec2, vec3, vec4 } from 'three/tsl';

/** A small repeatable random source, so the night looks the same on every visit and in every browser. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The far layer: sky, stars, the moon in its haze, thin cloud. */
export function paintSky(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d')!, r = seeded(7);
  const sky = g.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, '#050814'); sky.addColorStop(0.55, '#0e1a33'); sky.addColorStop(0.85, '#23314f'); sky.addColorStop(1, '#3a4258');
  g.fillStyle = sky; g.fillRect(0, 0, 1024, 512);
  // Stars thin out toward the horizon, where the air is thick.
  for (let i = 0; i < 900; i++) {
    const y = r() * r() * 470, size = r() < 0.06 ? 1.6 : r() < 0.3 ? 1.1 : 0.7;
    g.fillStyle = `rgba(${220 + r() * 35},${225 + r() * 30},255,${(0.25 + r() * 0.75) * (1 - y / 520)})`;
    g.beginPath(); g.arc(r() * 1024, y, size, 0, 7); g.fill();
  }
  // The moon: a wide haze, a tight glow, then the disc with its grey seas.
  const mx = 610, my = 150, mr = 26;
  for (const [radius, alpha] of [[230, 0.1], [110, 0.16], [52, 0.3]] as const) {
    const halo = g.createRadialGradient(mx, my, mr * 0.8, mx, my, radius);
    halo.addColorStop(0, `rgba(190,205,240,${alpha})`); halo.addColorStop(1, 'rgba(190,205,240,0)');
    g.fillStyle = halo; g.fillRect(mx - radius, my - radius, radius * 2, radius * 2);
  }
  g.fillStyle = '#f3f1e6'; g.beginPath(); g.arc(mx, my, mr, 0, 7); g.fill();
  g.save(); g.beginPath(); g.arc(mx, my, mr, 0, 7); g.clip();
  for (const [x, y, s] of [[-8, -6, 9], [6, -9, 6], [3, 7, 10], [-11, 9, 5], [12, 3, 4]]) {
    g.fillStyle = 'rgba(150,152,160,.42)'; g.beginPath(); g.ellipse(mx + x, my + y, s, s * 0.8, 0.4, 0, 7); g.fill();
  }
  g.restore();
  // Cloud: long soft streaks, lit silver where they pass the moon.
  g.filter = 'blur(14px)';
  for (let i = 0; i < 26; i++) {
    const x = r() * 1024, y = 90 + r() * 300, near = Math.max(0, 1 - Math.hypot(x - mx, y - my) / 330);
    g.fillStyle = `rgba(${120 + near * 110},${132 + near * 100},${165 + near * 80},${0.05 + near * 0.16})`;
    g.beginPath(); g.ellipse(x, y, 70 + r() * 150, 7 + r() * 16, 0, 0, 7); g.fill();
  }
  g.filter = 'none';
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** The near layer: the garden wall, trees, a neighbour's house with lamps lit, a street lamp. Clear where the sky shows. */
function paintStreet(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d')!, r = seeded(31);
  const ground = 492, dark = '#05070d';
  // Far hills and rooftops, faint in the haze.
  g.fillStyle = '#141c2e';
  g.beginPath(); g.moveTo(0, ground);
  for (let x = 0; x <= 1024; x += 32) g.lineTo(x, ground - 60 - 26 * Math.sin(x * 0.011) - 14 * Math.sin(x * 0.037 + 2));
  g.lineTo(1024, ground); g.fill();
  const house = (x: number, w: number, h: number, lit: number[]): void => {
    g.fillStyle = '#0a0e18';
    g.fillRect(x, ground - h, w, h);
    g.beginPath(); g.moveTo(x - 10, ground - h); g.lineTo(x + w / 2, ground - h - w * 0.36); g.lineTo(x + w + 10, ground - h); g.fill();
    g.fillRect(x + w * 0.68, ground - h - w * 0.36, w * 0.09, w * 0.24);
    const cols = Math.max(2, Math.floor(w / 46)), rows = Math.max(1, Math.floor(h / 62));
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const wx = x + (i + 0.5) * (w / cols) - 11, wy = ground - h + 20 + j * 60, on = lit.includes(j * cols + i);
      if (on) {
        const glow = g.createRadialGradient(wx + 11, wy + 15, 4, wx + 11, wy + 15, 54);
        glow.addColorStop(0, 'rgba(255,190,110,.32)'); glow.addColorStop(1, 'rgba(255,190,110,0)');
        g.fillStyle = glow; g.fillRect(wx - 44, wy - 40, 110, 110);
      }
      g.fillStyle = on ? '#ffcf86' : '#10172a';
      g.fillRect(wx, wy, 22, 30);
      g.fillStyle = '#0a0e18'; g.fillRect(wx + 10, wy, 2, 30); g.fillRect(wx, wy + 14, 22, 2);
    }
  };
  house(120, 190, 190, [1, 4]);
  house(640, 230, 230, [0, 6, 7]);
  // Trees: a trunk and a crown built from many overlapping clumps.
  const tree = (x: number, h: number, spread: number): void => {
    g.fillStyle = dark;
    g.fillRect(x - 5, ground - h * 0.55, 10, h * 0.55);
    for (let i = 0; i < 46; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * spread;
      g.beginPath(); g.arc(x + Math.cos(a) * d, ground - h * 0.72 + Math.sin(a) * d * 0.72, 10 + r() * 20, 0, 7); g.fill();
    }
  };
  tree(60, 300, 80); tree(430, 380, 105); tree(545, 250, 62); tree(960, 340, 92);
  // A street lamp, and the pool of light under it.
  const lx = 345, ly = ground - 205;
  const pool = g.createRadialGradient(lx, ly, 3, lx, ly, 120);
  pool.addColorStop(0, 'rgba(255,214,150,.6)'); pool.addColorStop(0.25, 'rgba(255,200,130,.2)'); pool.addColorStop(1, 'rgba(255,200,130,0)');
  g.fillStyle = pool; g.fillRect(lx - 120, ly - 120, 240, 240);
  g.fillStyle = dark; g.fillRect(lx - 3, ly + 8, 6, 200); g.fillRect(lx - 10, ly - 4, 20, 5);
  g.fillStyle = '#ffe7b8'; g.beginPath(); g.arc(lx, ly + 6, 7, 0, 7); g.fill();
  // The garden wall and the ground.
  g.fillStyle = dark; g.fillRect(0, ground - 42, 1024, 42 + 20);
  for (let x = 0; x < 1024; x += 64) g.fillRect(x, ground - 52, 20, 12);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** The sky straight up, as paintSky's gradient starts: no stars, no cloud. */
const ZENITH = new Color('#050814');

/**
 * The night seen through a window. The pane is flat, but each pixel looks along
 * its own line of sight to a sky far away and a street some metres off, so the
 * view shifts as you walk past, the way a real one does.
 * `width` and `height` are the pane's size; `yaw` is the way the window faces into the room.
 */
export function nightView(width: number, height: number, yaw: number): MeshBasicNodeMaterial {
  const skyMap = paintSky(), streetMap = paintStreet();
  // Looking far along the wall, the sky goes on mirrored rather than smearing its edge pixels sideways.
  skyMap.wrapS = MirroredRepeatWrapping;
  const size = vec2(width, height);
  const right = vec3(Math.cos(yaw), 0, -Math.sin(yaw)), inward = vec3(Math.sin(yaw), 0, Math.cos(yaw));
  const m = new MeshBasicNodeMaterial();
  m.outputNode = Fn(() => {
    const ray = normalize(positionWorld.sub(cameraPosition));
    // The ray in the window's own frame: x along the pane, y up, z out into the night.
    const local = vec3(dot(ray, right), ray.y, max(0.02, dot(ray, inward).negate()));
    const pane = uv().sub(0.5).mul(size);
    const far = pane.add(local.xy.div(local.z).mul(260)).div(vec2(420, 210)).add(vec2(0.5, 0.36)).toVar();
    // Above the painting there is only the dark of the sky straight up, faded into, not its top row
    // of stars smeared upward.
    const sky = texture(skyMap, vec2(far.x, min(far.y, 1))).rgb.mul(1.25);
    const colour = mix(sky, color(ZENITH), smoothstep(0.93, 1.0, far.y)).toVar();
    const near = pane.add(local.xy.div(local.z).mul(22)).div(vec2(44, 22)).add(vec2(0.5, 0.12)).toVar();
    const s = texture(streetMap, clamp(near, 0, 1));
    // Past the painted street's edges there is only dark ground below and sky above.
    const inside = step(0, near.x).mul(step(near.x, 1)).mul(step(near.y, 1));
    colour.assign(mix(colour, s.rgb.mul(1.2), s.a.mul(inside)));
    colour.assign(mix(colour, vec3(0.004, 0.006, 0.012), step(near.y, 0)));
    return vec4(colour, 1);
  })();
  return m;
}
