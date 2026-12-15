// The street's painted canvases: plain Canvas2D, free of any engine. Both builds upload them as
// textures (src/world/exterior.ts, babylon/world/exterior.ts).
import { seeded } from '../core/math';

/** A window lit from inside with its curtains drawn: warm light through cloth, the sash bars dark against it. */
export function drawLitWindow(seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 192;
  const g = c.getContext('2d')!, r = seeded(seed);
  const light = g.createRadialGradient(64, 70, 10, 64, 90, 140);
  light.addColorStop(0, '#ffd9a0'); light.addColorStop(0.5, '#f0a55a'); light.addColorStop(1, '#8a4a22');
  g.fillStyle = light; g.fillRect(0, 0, 128, 192);
  // Two curtains drawn nearly shut, folds catching the lamp behind them; a brighter gap between.
  for (const side of [0, 1]) {
    const x0 = side ? 68 : 0, w = 60;
    for (let i = 0; i < 9; i++) {
      const x = x0 + (i / 9) * w, shade = 0.55 + r() * 0.3;
      g.fillStyle = `rgba(90,30,18,${shade * 0.55})`;
      g.fillRect(x, 0, w / 18, 192);
    }
  }
  g.fillStyle = 'rgba(255,236,190,.55)'; g.fillRect(60, 0, 8, 192);
  return c;
}

/** The house name on enamel: what the club is called, and when to come. */
export function drawNamePlate(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 768; c.height = 512;
  const g = c.getContext('2d')!;
  const enamel = g.createLinearGradient(0, 0, 0, 512);
  enamel.addColorStop(0, '#173a2c'); enamel.addColorStop(1, '#0c2219');
  g.fillStyle = '#b8923f'; g.fillRect(0, 0, 768, 512);
  g.fillStyle = enamel; g.fillRect(14, 14, 740, 484);
  g.strokeStyle = '#d9b25a'; g.lineWidth = 4; g.strokeRect(34, 34, 700, 444);
  g.lineWidth = 1.5; g.strokeRect(46, 46, 676, 420);
  for (const [x, y] of [[30, 30], [738, 30], [30, 482], [738, 482]]) {
    g.fillStyle = '#e6c878'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill();
    g.strokeStyle = '#6b5220'; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.stroke();
  }
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const letters = (text: string, y: number, font: string, spacing: string): void => {
    g.font = font;
    (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = spacing;
    g.fillStyle = '#05100b'; g.fillText(text, 384 + 2, y + 3);
    g.fillStyle = '#e2bd62'; g.fillText(text, 384, y);
  };
  letters('MIDNIGHT', 190, '700 100px Georgia, serif', '8px');
  letters('MOVIE CLUB', 306, '700 80px Georgia, serif', '6px');
  g.strokeStyle = '#d9b25a'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(200, 352); g.lineTo(568, 352); g.stroke();
  g.fillStyle = '#d9b25a'; g.beginPath(); g.moveTo(384, 344); g.lineTo(392, 352); g.lineTo(384, 360); g.lineTo(376, 352); g.fill();
  letters('Doors open at midnight', 416, 'italic 400 40px Georgia, serif', '1px');
  return c;
}
