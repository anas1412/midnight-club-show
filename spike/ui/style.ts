// The look of src/ui/hud.css, as values for Babylon GUI. Every colour and size here is read from
// that file; the CSS selector each comes from is named beside it.
import type { AbstractEngine } from '@babylonjs/core';
import { Control, Image, Rectangle, TextBlock } from '@babylonjs/gui';
import armchair from 'lucide-static/icons/armchair.svg?raw';
import fullscreen from 'lucide-static/icons/maximize.svg?raw';
import eye from 'lucide-static/icons/eye.svg?raw';
import reel from 'lucide-static/icons/film.svg?raw';
import mouse from 'lucide-static/icons/mouse.svg?raw';
import pause from 'lucide-static/icons/pause.svg?raw';
import share from 'lucide-static/icons/screen-share.svg?raw';
import sound from 'lucide-static/icons/volume-2.svg?raw';
import lock from 'lucide-static/icons/lock-keyhole.svg?raw';
import muted from 'lucide-static/icons/volume-x.svg?raw';
import chat from 'lucide-static/icons/message-circle.svg?raw';
import mic from 'lucide-static/icons/mic.svg?raw';
import walk from 'lucide-static/icons/footprints.svg?raw';

/** :root */
export const PAPER = '#ede0c4', BRASS = '#c9a24b', SOOT = '#1b1410', AMBER = '#ffb868';
/** .legend-item.live */
export const LIVE = '#ff6a55';
/** .readout, .fps */
export const GREEN = '#cfe8cf';
/** .hud, and every Georgia in the CSS. */
export const SERIF = 'Georgia, "Times New Roman", serif';
/** .readout, .fps */
export const MONO = 'Consolas, "Courier New", monospace';

/**
 * The game's CSS names no webfonts: every face it uses is a system font (Georgia, Consolas, Courier
 * New, and the handwriting faces the plates use). document.fonts.load() asks the browser to have each
 * one resolved before the GUI first measures and draws text, so the first frame is not drawn in a
 * fallback face and then redrawn.
 */
export async function fontsReady(): Promise<void> {
  const specs = [
    `400 16px ${SERIF}`, `700 16px ${SERIF}`, `italic 400 16px ${SERIF}`,
    `400 16px ${MONO}`, `700 16px ${MONO}`,
    'italic 400 16px "Segoe Script", "Snell Roundhand", "Apple Chancery", "Brush Script MT", cursive',
    'italic 700 16px "Segoe Script", "Snell Roundhand", "Apple Chancery", "Brush Script MT", cursive',
    '400 16px "Courier New", Courier, "Nimbus Mono PS", monospace', '700 16px "Courier New", Courier, "Nimbus Mono PS", monospace',
  ];
  await Promise.all(specs.map((s) => document.fonts.load(s).catch(() => [])));
}

/**
 * CSS lengths in the fullscreen GUI's pixels. The fullscreen texture is the size of the render
 * buffer (AdvancedDynamicTexture sizes itself from engine.getRenderWidth/Height when made with no
 * adaptive scaling), which is the canvas's CSS size divided by the engine's hardware scaling level:
 * one CSS pixel is 1 / hardwareScalingLevel texture pixels.
 */
export class Metrics {
  /** Texture pixels per CSS pixel. */
  u = 1;
  /** The texture's size in its own pixels. */
  w = 1;
  h = 1;
  constructor(private engine: AbstractEngine) { this.measure(); }
  measure(): void {
    this.u = 1 / this.engine.getHardwareScalingLevel();
    this.w = this.engine.getRenderWidth();
    this.h = this.engine.getRenderHeight();
  }
  /** CSS pixels. */
  px(css: number): number { return css * this.u; }
  vw(n: number): number { return (this.w * n) / 100; }
  vh(n: number): number { return (this.h * n) / 100; }
  /** CSS clamp(min, value, max), min and max in CSS pixels, value already in texture pixels. */
  clamp(min: number, value: number, max: number): number { return Math.min(this.px(max), Math.max(this.px(min), value)); }
  /** The CSS width breakpoint `(max-width: N px)`. */
  narrower(css: number): boolean { return this.w / this.u <= css; }
  shorter(css: number): boolean { return this.h / this.u <= css; }
}

/** Lucide icons (ISC), the same files src/ui/icons.ts inlines. */
const ICONS = { armchair, fullscreen, eye, reel, mouse, pause, walk, share, sound, muted, lock, chat, mic };
export type IconName = keyof typeof ICONS;
const urls = new Map<string, string>();

/**
 * An icon as an image URL, its strokes in `color`. In the DOM the strokes take the text colour
 * (currentColor); a GUI Image has no tint, so the colour is written into the SVG. It is declared at
 * 96 px rather than 24 so the browser rasterises it sharp at the sizes the HUD draws it.
 */
export function iconUrl(name: IconName, color: string): string {
  const key = `${name}|${color}`;
  let url = urls.get(key);
  if (!url) {
    const svg = ICONS[name].replace(/<!--[\s\S]*?-->/, '').replace(/currentColor/g, color).replace('width="24"', 'width="96"').replace('height="24"', 'height="96"');
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    urls.set(key, url);
  }
  return url;
}

export function icon(name: IconName, color: string): Image {
  const img = new Image(`icon-${name}`, iconUrl(name, color));
  img.stretch = Image.STRETCH_UNIFORM;
  return img;
}

/** A TextBlock that takes the size of its text, as an inline element does. */
export function text(value = '', color = PAPER): TextBlock {
  const t = new TextBlock(undefined, value);
  t.resizeToFit = true;
  t.color = color;
  t.fontFamily = SERIF;
  return t;
}

/** A Rectangle used only to group and place: no border, no fill. */
export function box(name?: string): Rectangle {
  const r = new Rectangle(name);
  r.thickness = 0;
  r.clipChildren = false;
  return r;
}

const measurer = document.createElement('canvas').getContext('2d')!;
/**
 * The width of `value` in `font`, as the GUI's own TextBlock measures it (CanvasRenderingContext2D
 * measureText). Used where the CSS sizes something by its text: a keycap's min-width, and the
 * plates' lettering, which shrinks until it fits.
 */
export function textWidth(font: string, value: string): number {
  measurer.font = font;
  return Math.max(0, ...value.split('\n').map((l) => measurer.measureText(l).width));
}

/** A pressed-brass key with a lit top face: `.key`. */
export interface Keycap { root: Rectangle; face: Rectangle; shine: Rectangle; label: TextBlock }

export function keycap(): Keycap {
  // .key: background linear-gradient(#f6e7c4, #d8bf88 58%, #b99455); inset 0 -.16em 0 #8a6a34 (the
  // lip along the bottom), inset 0 1px 0 #fff8e4 (a lit top edge), 0 .14em 0 #4a3418 (its shadow).
  // GUI gradients are placed in the texture's own coordinates, not the control's, so a keycap that
  // moves with the layout takes the gradient's middle stop as a flat colour.
  const root = new Rectangle('key');
  root.thickness = 0;
  root.background = '#8a6a34';
  root.shadowColor = '#4a3418';
  root.shadowBlur = 0;
  const face = new Rectangle('key-face');
  face.thickness = 0;
  face.background = '#d8bf88';
  face.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  const shine = new Rectangle('key-shine');
  shine.thickness = 0;
  shine.background = '#fff8e4';
  shine.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
  const label = new TextBlock('key-label');
  label.color = '#2a1c10';
  label.fontFamily = SERIF;
  label.fontWeight = '700';
  face.addControl(shine);
  face.addControl(label);
  root.addControl(face);
  return { root, face, shine, label };
}

/** Sizes a keycap for a font size `f` (texture pixels) and its label. `.key`, `.key-wide`. */
export function sizeKeycap(k: Keycap, f: number, u: number): void {
  const wide = k.label.text.length > 1;
  const size = wide ? f * 0.78 : f;
  const height = wide ? size * 2.44 : f * 1.9;
  k.label.fontSize = size;
  k.label.text = wide ? k.label.text.toUpperCase() : k.label.text;
  const inner = textWidth(`700 ${size}px ${SERIF}`, k.label.text) + 2 * 0.35 * f;
  const width = Math.max(wide ? size * 2.9 : f * 1.9, inner);
  const radius = f * 0.34, lip = f * 0.16;
  k.root.widthInPixels = width; k.root.heightInPixels = height;
  k.root.cornerRadius = radius;
  k.root.shadowOffsetY = f * 0.14;
  k.face.widthInPixels = width; k.face.heightInPixels = height - lip;
  k.face.cornerRadius = radius;
  k.shine.widthInPixels = width - 2 * radius; k.shine.heightInPixels = Math.max(1, u);
}
