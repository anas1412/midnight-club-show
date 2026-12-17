// The pictures on the house's walls: painted stills from the club's own films, none of them real.
// Each frame holds one: a scene from a picture the club might show, its sitter a mouse of the
// house's kind, lit hard from one side as a studio still was, then painted over in short oil
// strokes and varnished warm. Its title and year are engraved on a brass plate set into the mount,
// in the house's Georgia, so a guest walking past reads what the house is about before the show.
//
// - Drawn once, on a 2D canvas, into a Babylon DynamicTexture: no shader to compile, nothing per
//   frame. The plate is part of the picture, so a frame stays one mesh and one material.
// - Deterministic: each still's strokes come from its own seeded stream.
// - Bright for a picture: the lamplit walls are dark (about 0.02 linear), and a still must read there.
import { DynamicTexture, Texture, type Scene } from '@babylonjs/core';

type G = CanvasRenderingContext2D;

/** The canvas, in pixels: the frame's opening, 0.46 x 0.58 m (fixtures.ts portrait()). */
const CW = 368, CH = 464;
/** The painted picture inside the mount; the plate sits below it. */
const P = { x: 20, y: 20, w: 328, h: 352 };

interface Film { title: string; year: string; paint(g: G, rnd: () => number): void }

/** A seeded stream of numbers in [0, 1) (mulberry32). */
function stream(seed: number): () => number {
  let a = seed * 0x9e3779b9 >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function vertical(g: G, y0: number, y1: number, stops: [number, string][]): CanvasGradient {
  const gr = g.createLinearGradient(0, y0, 0, y1);
  for (const [t, c] of stops) gr.addColorStop(t, c);
  return gr;
}

function ellipse(g: G, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, rot = 0): void {
  g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill();
}

/** A pool of light: a soft radial glow. */
function glow(g: G, x: number, y: number, r: number, color: string, alpha: number): void {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.save(); g.globalAlpha = alpha; g.globalCompositeOperation = 'lighter'; g.fillStyle = gr;
  g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
}

interface Sitter {
  x: number; y: number; s: number;
  /** Which side the key light is on: 1 right, -1 left. */
  key: 1 | -1;
  /** Which way the snout points: 1 right, -1 left, 0 at us. */
  look: 1 | 0 | -1;
  fur: string; furLit: string; coat: string; coatLit: string; rim: string;
  /** Something worn on the head. */
  hat?: 'cap' | 'top' | 'bow';
  /** Seen from behind in the dark: ears, head and shoulders only, lit at the rim. */
  silhouette?: boolean;
}

/** A mouse, head and shoulders, lit from one side with a rim of light on the other. */
function mouse(g: G, m: Sitter): void {
  const { x, y, s, key } = m;
  // Shoulders and coat.
  const body = g.createLinearGradient(x - 80 * s * key, 0, x + 80 * s * key, 0);
  body.addColorStop(0, m.coat); body.addColorStop(1, m.coatLit);
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(x - 72 * s, y + 160 * s);
  g.bezierCurveTo(x - 70 * s, y + 76 * s, x - 34 * s, y + 40 * s, x, y + 40 * s);
  g.bezierCurveTo(x + 34 * s, y + 40 * s, x + 70 * s, y + 76 * s, x + 72 * s, y + 160 * s);
  g.closePath(); g.fill();
  // A collar: two lapels meeting under the chin.
  g.fillStyle = m.coatLit; g.globalAlpha = 0.5;
  g.beginPath(); g.moveTo(x - 30 * s, y + 42 * s); g.lineTo(x, y + 100 * s); g.lineTo(x - 8 * s, y + 46 * s); g.fill();
  g.beginPath(); g.moveTo(x + 30 * s, y + 42 * s); g.lineTo(x, y + 100 * s); g.lineTo(x + 8 * s, y + 46 * s); g.fill();
  g.globalAlpha = 1;
  // Ears, the lit one brighter, pink inside.
  for (const side of [-1, 1]) {
    const ex = x + side * 34 * s, ey = y - 34 * s;
    ellipse(g, ex, ey, 24 * s, 26 * s, side === key ? m.furLit : m.fur);
    if (!m.silhouette) ellipse(g, ex + side * 2 * s, ey + 2 * s, 14 * s, 16 * s, side === key ? '#d9908a' : '#6e3f3c');
  }
  // Head: lit from the key side.
  const head = g.createRadialGradient(x + key * 22 * s, y - 14 * s, 4 * s, x, y, 46 * s);
  head.addColorStop(0, m.furLit); head.addColorStop(1, m.fur);
  ellipse(g, x, y, 38 * s, 34 * s, head);
  if (m.silhouette) {
    g.strokeStyle = m.rim; g.lineWidth = 4 * s; g.globalAlpha = 0.9;
    g.beginPath(); g.ellipse(x, y, 38 * s, 34 * s, 0, -Math.PI * 0.9, -Math.PI * 0.1); g.stroke();
    g.globalAlpha = 1;
    return;
  }
  // Snout: toward where it looks, with a dark nose.
  const sx = x + m.look * 30 * s, sy = y + 12 * s;
  ellipse(g, sx, sy, (m.look ? 26 : 18) * s, 15 * s, head, m.look * 0.15);
  ellipse(g, x + m.look * 54 * s, sy - 2 * s, 6 * s, 5 * s, '#1a0f0c');
  ellipse(g, x + m.look * 54 * s + 2 * s, sy - 4 * s, 1.8 * s, 1.4 * s, 'rgba(255,240,220,0.8)');
  // Eyes, each with a catchlight from the key.
  for (const side of m.look ? [m.look * 0.2 - 0.5, m.look * 0.2 + 0.5] : [-0.5, 0.5]) {
    const ex = x + side * 34 * s + m.look * 10 * s, ey = y - 6 * s;
    ellipse(g, ex, ey, 5.5 * s, 7 * s, '#120a08');
    ellipse(g, ex + key * 2 * s, ey - 2.5 * s, 1.8 * s, 1.8 * s, 'rgba(255,245,225,0.9)');
  }
  // Whiskers.
  g.strokeStyle = 'rgba(240,225,200,0.55)'; g.lineWidth = 1.2 * s;
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
    g.beginPath(); g.moveTo(sx + side * 6 * s, sy + 2 * s);
    g.quadraticCurveTo(sx + side * 30 * s, sy - 4 * s + i * 6 * s, sx + side * 52 * s, sy - 8 * s + i * 10 * s); g.stroke();
  }
  // The rim: light round the dark side of head and shoulders.
  g.strokeStyle = m.rim; g.lineWidth = 3 * s; g.globalAlpha = 0.8;
  g.beginPath(); g.ellipse(x, y, 38 * s, 34 * s, 0, key > 0 ? Math.PI * 0.6 : -Math.PI * 0.4, key > 0 ? Math.PI * 1.35 : Math.PI * 0.35); g.stroke();
  g.beginPath(); g.moveTo(x - key * 71 * s, y + 150 * s); g.bezierCurveTo(x - key * 69 * s, y + 78 * s, x - key * 38 * s, y + 44 * s, x - key * 12 * s, y + 42 * s); g.stroke();
  g.globalAlpha = 1;
  // Headwear.
  if (m.hat === 'cap') {
    ellipse(g, x, y - 34 * s, 40 * s, 14 * s, m.coat);
    ellipse(g, x + m.look * 30 * s, y - 28 * s, 24 * s, 6 * s, m.coat);
    ellipse(g, x + key * 10 * s, y - 40 * s, 22 * s, 6 * s, m.coatLit);
  } else if (m.hat === 'top') {
    g.fillStyle = '#100c0b'; g.fillRect(x - 26 * s, y - 104 * s, 52 * s, 66 * s);
    ellipse(g, x, y - 38 * s, 48 * s, 9 * s, '#100c0b');
    g.fillStyle = m.rim; g.globalAlpha = 0.6; g.fillRect(x - key * 26 * s - (key > 0 ? 0 : 3 * s), y - 104 * s, 3 * s, 66 * s); g.globalAlpha = 1;
    g.fillStyle = '#5a1a1a'; g.fillRect(x - 26 * s, y - 52 * s, 52 * s, 9 * s);
  } else if (m.hat === 'bow') {
    for (const side of [-1, 1]) {
      g.fillStyle = '#b8323a'; g.beginPath(); g.moveTo(x + 18 * s, y - 50 * s);
      g.lineTo(x + 18 * s + side * 22 * s, y - 62 * s); g.lineTo(x + 18 * s + side * 22 * s, y - 38 * s); g.fill();
    }
    ellipse(g, x + 18 * s, y - 50 * s, 6 * s, 6 * s, '#e0545c');
  }
}

/** Rain: thin slanted streaks. */
function rain(g: G, rnd: () => number, n: number, color: string): void {
  g.strokeStyle = color; g.lineWidth = 1;
  for (let i = 0; i < n; i++) {
    const x = P.x + rnd() * P.w, y = P.y + rnd() * P.h, l = 8 + rnd() * 14;
    g.globalAlpha = 0.25 + rnd() * 0.35; g.beginPath(); g.moveTo(x, y); g.lineTo(x - l * 0.25, y + l); g.stroke();
  }
  g.globalAlpha = 1;
}

/** The club's films. Index = the portrait's seed (fixtures.ts, room.ts, hall.ts). */
const FILMS: Film[] = [
  { title: 'The Last Lamplighter', year: '1938', paint(g, rnd) {
    g.fillStyle = vertical(g, P.y, P.y + P.h, [[0, '#0d1424'], [0.7, '#1c2333'], [1, '#2a2218']]); g.fillRect(P.x, P.y, P.w, P.h);
    // Wet cobbles and a row of house fronts in fog.
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(40,48,66,${0.5 - i * 0.06})`; g.fillRect(P.x + i * 58, P.y + 60 + (i % 2) * 24, 50, 200); }
    for (let i = 0; i < 9; i++) { g.fillStyle = 'rgba(255,196,110,0.5)'; g.fillRect(P.x + 12 + i * 36, P.y + 92 + (i % 3) * 30, 9, 13); }
    mouse(g, { x: 168, y: 220, s: 1.05, key: 1, look: 1, fur: '#4a3a33', furLit: '#e8b88a', coat: '#1d1a22', coatLit: '#8a6a4a', rim: '#9fb4d8', hat: 'cap' });
    // The lamp he holds up: the still's key light.
    g.fillStyle = '#2a2018'; g.fillRect(262, 184, 4, 40);
    ellipse(g, 264, 176, 14, 18, '#ffd28a'); glow(g, 264, 176, 120, '#ffb060', 0.85);
    rain(g, rnd, 160, '#b9c6e0');
  } },
  { title: 'Moon over Harbour Lane', year: '1946', paint(g, rnd) {
    g.fillStyle = vertical(g, P.y, P.y + P.h, [[0, '#121a33'], [0.55, '#2c3a5c'], [0.56, '#0e1424'], [1, '#05080f']]); g.fillRect(P.x, P.y, P.w, P.h);
    ellipse(g, 250, 96, 38, 38, '#f2ead2'); glow(g, 250, 96, 110, '#c7d3f0', 0.55);
    // The moon's road on the water.
    for (let i = 0; i < 40; i++) { const y = 220 + i * 4; g.fillStyle = `rgba(230,225,200,${0.5 - i * 0.011})`; g.fillRect(250 - 30 + rnd() * 20 - i, y, 30 + i * 1.2, 1.6); }
    // Pier posts.
    g.fillStyle = '#05070c'; for (let i = 0; i < 5; i++) g.fillRect(P.x + 8 + i * 22, 200 - i * 3, 7, 200);
    mouse(g, { x: 126, y: 214, s: 0.95, key: 1, look: 1, fur: '#1d1c24', furLit: '#9aa6c8', coat: '#0f1420', coatLit: '#3e4c6e', rim: '#dfe6ff', hat: 'top' });
  } },
  { title: 'The Velvet Projectionist', year: '1951', paint(g) {
    g.fillStyle = '#0b0807'; g.fillRect(P.x, P.y, P.w, P.h);
    // The beam from the booth's port, dust lit in it.
    const beam = g.createLinearGradient(P.x, 0, P.x + P.w, 0);
    beam.addColorStop(0, 'rgba(255,236,190,0.0)'); beam.addColorStop(0.3, 'rgba(255,236,190,0.45)'); beam.addColorStop(1, 'rgba(255,236,190,0.05)');
    g.fillStyle = beam; g.beginPath(); g.moveTo(P.x, 110); g.lineTo(P.x + P.w, 40); g.lineTo(P.x + P.w, 230); g.lineTo(P.x, 150); g.fill();
    // The projector's reels.
    for (const [rx, ry] of [[80, 92], [140, 70]]) { g.strokeStyle = '#3a3230'; g.lineWidth = 5; g.beginPath(); g.arc(rx, ry, 28, 0, 7); g.stroke(); }
    mouse(g, { x: 206, y: 250, s: 1, key: -1, look: -1, fur: '#3a2a24', furLit: '#f0c89a', coat: '#4a1418', coatLit: '#b8424a', rim: '#ffe0a8', hat: 'bow' });
  } },
  { title: 'Night Train to Gorgonzola', year: '1949', paint(g, rnd) {
    g.fillStyle = '#1a140f'; g.fillRect(P.x, P.y, P.w, P.h);
    // The compartment window, the night outside streaked with passing lights.
    g.fillStyle = '#0a1020'; g.fillRect(40, 50, 288, 170);
    for (let i = 0; i < 14; i++) { const y = 60 + rnd() * 150; g.fillStyle = i % 3 ? 'rgba(255,190,110,0.7)' : 'rgba(170,200,255,0.7)'; g.fillRect(40 + rnd() * 120, y, 80 + rnd() * 120, 2); }
    g.strokeStyle = '#5a3c26'; g.lineWidth = 10; g.strokeRect(40, 50, 288, 170);
    mouse(g, { x: 180, y: 236, s: 1.05, key: -1, look: -1, fur: '#5a4a40', furLit: '#f2d0a8', coat: '#2a2c36', coatLit: '#7a7c8c', rim: '#a8c4ff' });
    glow(g, 70, 236, 140, '#ffb060', 0.35);
  } },
  { title: 'A Cheese Too Far', year: '1955', paint(g, rnd) {
    g.fillStyle = '#060606'; g.fillRect(P.x, P.y, P.w, P.h);
    // The vault: a spotlight's circle on the floor, the prize in it.
    glow(g, 184, 300, 150, '#fff2cc', 0.7);
    ellipse(g, 184, 330, 120, 28, 'rgba(255,242,204,0.25)');
    g.fillStyle = '#f0c040'; g.beginPath(); g.moveTo(220, 336); g.lineTo(290, 336); g.lineTo(290, 306); g.closePath(); g.fill();
    for (let i = 0; i < 4; i++) ellipse(g, 250 + rnd() * 30, 326 - rnd() * 12, 3, 2.5, '#b88a20');
    // Laser-thin alarm wires.
    g.strokeStyle = 'rgba(255,60,60,0.8)'; g.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(P.x, 120 + i * 40); g.lineTo(P.x + P.w, 90 + i * 52); g.stroke(); }
    mouse(g, { x: 150, y: 190, s: 0.9, key: 1, look: 1, fur: '#2a2420', furLit: '#e0c8a0', coat: '#0c0c0e', coatLit: '#40404a', rim: '#ff8a7a' });
  } },
  { title: 'Whiskers in the Rain', year: '1953', paint(g, rnd) {
    g.fillStyle = vertical(g, P.y, P.y + P.h, [[0, '#2a1830'], [0.6, '#5a2a3a'], [1, '#1a0c12']]); g.fillRect(P.x, P.y, P.w, P.h);
    // A cinema's marquee behind, its bulbs blurred by rain.
    for (let i = 0; i < 12; i++) for (const y of [72, 132]) ellipse(g, P.x + 14 + i * 27, y, 4, 4, '#ffd890');
    g.fillStyle = 'rgba(255,216,144,0.2)'; g.fillRect(P.x, 78, P.w, 48);
    glow(g, 184, 100, 200, '#ff9a60', 0.4);
    // The umbrella.
    g.fillStyle = '#16121c'; g.beginPath(); g.arc(170, 168, 96, Math.PI, 0); g.fill();
    g.strokeStyle = '#ff9a60'; g.lineWidth = 2; g.beginPath(); g.arc(170, 168, 96, Math.PI * 1.05, Math.PI * 1.6); g.stroke();
    mouse(g, { x: 170, y: 236, s: 0.95, key: 1, look: 1, fur: '#3a2c2a', furLit: '#f5c6a0', coat: '#6a1a2a', coatLit: '#d0506a', rim: '#ffcc90', hat: 'bow' });
    rain(g, rnd, 220, '#ffd8b0');
  } },
  // Not hung: seed 6 is skipped (hall.ts starts at 7).
  { title: 'Intermission', year: '1950', paint(g) { g.fillStyle = '#20140c'; g.fillRect(P.x, P.y, P.w, P.h); } },
  { title: 'Starlight Ballroom', year: '1940', paint(g, rnd) {
    g.fillStyle = vertical(g, P.y, P.y + P.h, [[0, '#1a1020'], [1, '#3a2418']]); g.fillRect(P.x, P.y, P.w, P.h);
    // Chandelier glints and a crowd of dancers in silhouette.
    for (let i = 0; i < 40; i++) { const x = P.x + rnd() * P.w, y = P.y + rnd() * 120; ellipse(g, x, y, 1.6, 1.6, '#fff0c8'); glow(g, x, y, 10, '#ffd890', 0.5); }
    for (let i = 0; i < 7; i++) ellipse(g, P.x + 20 + i * 48, 300, 20, 70, 'rgba(10,6,8,0.8)');
    glow(g, 184, 200, 170, '#ffcf8a', 0.45);
    mouse(g, { x: 184, y: 206, s: 1, key: 1, look: 0, fur: '#d8c8b8', furLit: '#fff4e4', coat: '#8a2030', coatLit: '#e46a7a', rim: '#ffe6b0', hat: 'bow' });
  } },
  { title: "The Clockmaker's Daughter", year: '1944', paint(g) {
    g.fillStyle = '#1c140c'; g.fillRect(P.x, P.y, P.w, P.h);
    // The great clock face behind her, lit from below.
    ellipse(g, 184, 150, 130, 130, '#d8c49a'); ellipse(g, 184, 150, 118, 118, '#efe0bc');
    g.fillStyle = '#3a2a1a'; g.font = '700 22px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['XII', 'III', 'VI', 'IX'].forEach((n, i) => { const a = i * Math.PI / 2 - Math.PI / 2; g.fillText(n, 184 + Math.cos(a) * 96, 150 + Math.sin(a) * 96); });
    g.strokeStyle = '#2a1e14'; g.lineWidth = 6; g.beginPath(); g.moveTo(184, 150); g.lineTo(184, 70); g.stroke();
    g.lineWidth = 8; g.beginPath(); g.moveTo(184, 150); g.lineTo(240, 166); g.stroke();
    g.fillStyle = 'rgba(20,12,6,0.45)'; g.fillRect(P.x, P.y, P.w, P.h);
    mouse(g, { x: 184, y: 262, s: 0.95, key: -1, look: 0, fur: '#5a4030', furLit: '#f4cfa4', coat: '#2a3a2a', coatLit: '#6a8a5a', rim: '#ffd8a0' });
  } },
  { title: 'Midnight Matinee', year: '1957', paint(g) {
    g.fillStyle = '#07060a'; g.fillRect(P.x, P.y, P.w, P.h);
    // The club itself: the screen's glow on rows of ears, watching.
    g.fillStyle = '#e8eef8'; g.fillRect(P.x + 30, P.y + 24, P.w - 60, 130); glow(g, 184, 100, 220, '#c8d8ff', 0.5);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 6 - row; i++) {
      const x = P.x + 36 + row * 26 + i * 52, y = 230 + row * 50, s = 0.32 + row * 0.08;
      mouse(g, { x, y, s, key: 1, look: 0, fur: '#141218', furLit: '#3a3850', coat: '#0c0b10', coatLit: '#26243a', rim: '#dfe8ff', silhouette: true });
    }
  } },
];

/** Oil over the composition: short strokes in the picture's own colours, following a gentle flow. */
function oil(g: G, rnd: () => number): void {
  const img = g.getImageData(P.x, P.y, P.w, P.h).data;
  g.save(); g.lineCap = 'round';
  for (let i = 0; i < 3200; i++) {
    const x = rnd() * P.w, y = rnd() * P.h, k = ((y | 0) * P.w + (x | 0)) * 4;
    const a = Math.sin(x * 0.03) * 0.6 + Math.cos(y * 0.025) * 0.6 + (rnd() - 0.5) * 0.5, l = 2 + rnd() * 3.5;
    g.strokeStyle = `rgba(${img[k]},${img[k + 1]},${img[k + 2]},0.4)`; g.lineWidth = 1.5 + rnd() * 2;
    g.beginPath(); g.moveTo(P.x + x - Math.cos(a) * l, P.y + y - Math.sin(a) * l); g.lineTo(P.x + x + Math.cos(a) * l, P.y + y + Math.sin(a) * l); g.stroke();
  }
  g.restore();
}

/** Varnish and age: a warm wash, a dark edge, a little grain. */
function varnish(g: G, rnd: () => number): void {
  g.save();
  g.globalCompositeOperation = 'multiply'; g.fillStyle = 'rgba(255,226,170,0.9)'; g.fillRect(P.x, P.y, P.w, P.h);
  g.globalCompositeOperation = 'source-over';
  const v = g.createRadialGradient(P.x + P.w / 2, P.y + P.h / 2, P.h * 0.3, P.x + P.w / 2, P.y + P.h / 2, P.h * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(10,5,0,0.6)');
  g.fillStyle = v; g.fillRect(P.x, P.y, P.w, P.h);
  for (let i = 0; i < 1500; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,240,210,0.08)'; g.fillRect(P.x + rnd() * P.w, P.y + rnd() * P.h, 1, 1); }
  g.restore();
}

/** The mount round the picture, and the brass plate with the film's title and year. */
function mount(g: G, film: Film): void {
  g.fillStyle = '#140e0a'; g.fillRect(0, 0, CW, CH);
  g.strokeStyle = '#3a2a1a'; g.lineWidth = 2; g.strokeRect(P.x - 4, P.y - 4, P.w + 8, P.h + 8);
  const px = 64, py = P.y + P.h + 12, pw = CW - 128, ph = 64;
  const brass = g.createLinearGradient(0, py, 0, py + ph);
  brass.addColorStop(0, '#e6c878'); brass.addColorStop(0.5, '#b8923f'); brass.addColorStop(1, '#8a6a2a');
  g.fillStyle = brass; g.fillRect(px, py, pw, ph);
  g.strokeStyle = '#6b5220'; g.lineWidth = 1.5; g.strokeRect(px + 5, py + 5, pw - 10, ph - 10);
  for (const x of [px + 10, px + pw - 10]) { ellipse(g, x, py + ph / 2, 3.5, 3.5, '#6b5220'); ellipse(g, x - 0.8, py + ph / 2 - 0.8, 2, 2, '#f0d890'); }
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const engrave = (text: string, y: number, font: string): void => {
    g.font = font;
    let size = parseFloat(font.match(/(\d+)px/)![1]);
    while (g.measureText(text).width > pw - 36 && size > 10) { size -= 1; g.font = font.replace(/\d+px/, `${size}px`); }
    g.fillStyle = 'rgba(255,240,190,0.55)'; g.fillText(text, CW / 2 + 0.8, y + 1);
    g.fillStyle = '#3a2a10'; g.fillText(text, CW / 2, y);
  };
  engrave(film.title, py + 30, 'italic 700 21px Georgia, serif');
  engrave(film.year, py + 52, '700 14px Georgia, serif');
}

/** The still for a portrait's seed, as a texture: painted once. */
export function filmStill(scene: Scene, seed: number): DynamicTexture {
  const film = FILMS[seed % FILMS.length];
  const c = document.createElement('canvas');
  c.width = CW; c.height = CH;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const rnd = stream(seed + 1);
  mount(g, film);
  g.save(); g.beginPath(); g.rect(P.x, P.y, P.w, P.h); g.clip();
  film.paint(g, rnd);
  oil(g, rnd);
  varnish(g, rnd);
  g.restore();
  const t = new DynamicTexture(`still${seed}`, c, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 8;
  t.update(true);
  return t;
}
