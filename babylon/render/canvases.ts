// The canvases that stay canvases, as Babylon DynamicTextures (Babylon's canvas-backed texture),
// with the game's own Canvas2D drawing (src/world/props/outside.ts, src/show/screen.ts):
// - the night sky and the street outside the window: hundreds of stars, cloud streaks and tree
//   clumps placed by one sequential random stream, and the clouds softened by a CSS blur(14px)
//   filter. A fragment shader would have to loop over every one of ~1,300 primitives per pixel and
//   still could not reproduce the canvas blur, so these are drawn once on a canvas and uploaded.
// - the cinema screen's test reel: a countdown numeral set in a system serif font (Georgia), which
//   a shader cannot draw; redrawn at 12 frames a second while the projector runs.
// Each is uploaded with invertY, so the canvas's top row is at v = 1, as three's CanvasTexture
// (flipY) puts it. Pixels are sRGB (gammaSpace).
import { DynamicTexture, Texture, type Scene } from '@babylonjs/core';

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

/** Where the moon is painted on the sky's 1024 x 512 canvas (paintSky()), pixels from its top left, and its radius: the street's moonlight comes from there (world/exterior.ts). */
export const MOON = { x: 610, y: 150, r: 26 };

/** The far layer: sky, stars, the moon in its haze, thin cloud. Also the street's sky (world/exterior.ts). */
export function paintSky(): HTMLCanvasElement {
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
  const mx = MOON.x, my = MOON.y, mr = MOON.r;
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
  return c;
}

/** The near layer: the garden wall, trees, a neighbour's house with lamps lit, a street lamp. Clear where the sky shows. */
function paintStreet(): HTMLCanvasElement {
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
  return c;
}

/** The night's two layers, the far sky and the near street, as textures. */
export function nightCanvases(scene: Scene): { sky: DynamicTexture; street: DynamicTexture } {
  const upload = (name: string, canvas: HTMLCanvasElement): DynamicTexture => {
    const t = new DynamicTexture(name, canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
    t.update(true);
    return t;
  };
  return { sky: upload('nightSky', paintSky()), street: upload('nightStreet', paintStreet()) };
}

/** The screen's test reel (screen.ts draw()): a 640 x 360 canvas, redrawn by frame number. */
export class Reel {
  readonly canvas: HTMLCanvasElement;
  readonly texture: DynamicTexture;
  private ctx: CanvasRenderingContext2D;
  private lastFrame = -1;
  constructor(scene: Scene) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 640; this.canvas.height = 360;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new DynamicTexture('reel', this.canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    this.texture.wrapU = this.texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.texture.update(true);
  }
  /** Draws the frame for `time` if it is a new one (12 a second). Returns whether it drew. */
  draw(time: number): boolean {
    const frame = Math.floor(time * 12);
    if (frame === this.lastFrame) return false;
    this.lastFrame = frame;
    const ctx = this.ctx;
    const count = 9 - (Math.floor(time) % 10);
    ctx.fillStyle = '#3d3a34'; ctx.fillRect(0, 0, 640, 360);
    ctx.strokeStyle = '#d9d2bf'; ctx.lineWidth = 3;
    for (const r of [150, 120]) { ctx.beginPath(); ctx.arc(320, 180, r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(0, 180); ctx.lineTo(640, 180); ctx.moveTo(320, 0); ctx.lineTo(320, 360); ctx.stroke();
    ctx.fillStyle = 'rgba(217,210,191,.16)';
    ctx.beginPath(); ctx.moveTo(320, 180); ctx.arc(320, 180, 150, -Math.PI / 2, -Math.PI / 2 + (time % 1) * Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8e0cc'; ctx.font = '700 190px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(count), 320, 192);
    ctx.fillStyle = 'rgba(240,235,220,.35)';
    for (let i = 0; i < 5; i++) ctx.fillRect(Math.random() * 640, 0, 1, 360 * Math.random());
    this.texture.update(true);
    return true;
  }
}
