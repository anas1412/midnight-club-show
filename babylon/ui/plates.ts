// src/ui/plates.ts in Babylon GUI: the lettering on the hall's props (the guest book's two pages,
// the telephone's card), as GUI controls in an AdvancedDynamicTexture on one plane over the prop's face.
//
// What changed from src, and why:
// - src paints each plate into its own canvas on its own mesh. Here every plate is a GUI control in
//   one texture on one plane. Clicks and hovering come through the GUI's own pointer handling on that
//   mesh (AdvancedDynamicTexture.CreateForMeshTexture: scene picking, then the texture coordinates of
//   the hit), not a Raycaster.
// - src's only two styles, 'book' and 'card', letter in ink or type straight on the page: every look
//   they use is a bare one (no ground, no thickness). The brass, enamel and paper looks in src's table
//   are not reachable from either style and are not ported.
// - "Proud and glowing" for bare lettering is, in src, a 3% swell and a redraw in red with a mark in
//   the margin; both are drawn here by the GUI. The plane itself never changes, so in fast snapshot
//   mode nothing has to be recorded again when the step changes: the texture is redrawn in place.
// - The breathing of a plate that waits (src: emissive on the lettering) is drawn into the lettering's
//   colour, for the same reason: a material uniform does not update in fast snapshot mode.
// - Keys come through scene.onKeyboardObservable, and a pasted room code through the GUI's clipboard
//   observable, instead of listeners on the window.
import {
  KeyboardEventTypes, Material, Mesh, PBRMaterial, Scene, VertexData, ClipboardEventTypes,
  type KeyboardInfo, type Observer, type TransformNode, type ClipboardInfo,
} from '@babylonjs/core';
import { AdvancedDynamicTexture, Control, Line, Rectangle, TextBlock } from '@babylonjs/gui';
import { damp } from '../../src/core/math';
import type { Bindings } from '../../src/core/bindings';
import type { MenuActions, MenuStep } from '../../src/ui/menu';
import { textWidth } from './style';

/** Handwriting in ink straight on a page; type straight on a card. */
type Look = 'inkTitle' | 'ink' | 'inkSmall' | 'inkNote' | 'inkValue' | 'typeTitle' | 'type' | 'typeSmall' | 'typeNote' | 'typeValue' | 'typeTile';

/**
 * Each prop is lettered in its own way: the guest book is written in, by hand, on its two pages;
 * the telephone's card is typed.
 */
export type PlateStyle = 'book' | 'card';

/** What each part of a step is, so each style can make it its own way. */
type Role = 'title' | 'choice' | 'main' | 'small' | 'info' | 'value' | 'tile';

const STYLES: Record<PlateStyle, Record<Role, Look>> = {
  book: { title: 'inkTitle', choice: 'ink', main: 'ink', small: 'inkSmall', info: 'inkNote', value: 'inkValue', tile: 'inkValue' },
  card: { title: 'typeTitle', choice: 'type', main: 'type', small: 'typeSmall', info: 'typeNote', value: 'typeValue', tile: 'typeTile' },
};

const HAND = '"Segoe Script", "Snell Roundhand", "Apple Chancery", "Brush Script MT", cursive';
const TYPE = '"Courier New", Courier, "Nimbus Mono PS", monospace';
/** src's GROUNDS, bare looks only: ink colour and font. `spacing` is src's letter spacing, which GUI text cannot draw (see report). */
const LOOKS: Record<Look, { ink: string; style: string; weight: string; family: string; caps: boolean; spacing: number }> = {
  inkTitle: { ink: '#3a2414', style: 'italic', weight: '700', family: HAND, caps: false, spacing: 0 },
  ink: { ink: '#1c2238', style: 'italic', weight: '400', family: HAND, caps: false, spacing: 0 },
  inkSmall: { ink: '#4a3a2c', style: 'italic', weight: '400', family: HAND, caps: false, spacing: 0 },
  inkNote: { ink: '#5a4632', style: 'italic', weight: '400', family: 'Georgia, serif', caps: false, spacing: 0 },
  inkValue: { ink: '#6a1c14', style: 'normal', weight: '700', family: 'Georgia, serif', caps: true, spacing: 0.2 },
  typeTitle: { ink: '#1a1a1a', style: 'normal', weight: '700', family: TYPE, caps: true, spacing: 0.12 },
  type: { ink: '#202020', style: 'normal', weight: '700', family: TYPE, caps: true, spacing: 0.06 },
  typeSmall: { ink: '#444', style: 'normal', weight: '400', family: TYPE, caps: true, spacing: 0.06 },
  typeNote: { ink: '#5a4632', style: 'normal', weight: '400', family: TYPE, caps: false, spacing: 0 },
  typeValue: { ink: '#8a1c14', style: 'normal', weight: '700', family: TYPE, caps: true, spacing: 0.2 },
  typeTile: { ink: '#202020', style: 'normal', weight: '700', family: TYPE, caps: true, spacing: 0 },
};
const font = (l: Look, size: number): string => `${LOOKS[l].style} ${LOOKS[l].weight} ${size}px ${LOOKS[l].family}`;

interface PlateSpec {
  look: Look;
  text: string;
  w: number;
  h: number;
  /** What choosing it does; a plate without one is only read. */
  run?: () => void;
  /** Breathes while something is under way. */
  waiting?: boolean;
}

interface Plate {
  spec: PlateSpec;
  /** The plate's place on the face, and what is drawn in it. */
  box: Rectangle;
  /** 0 at rest, 1 chosen by mouse or keys: it swells a touch. */
  lit: number;
  /** Drawn as the chosen one, in red with a mark in the margin. */
  marked: boolean;
  /** The lettering, kept to breathe its colour. */
  words: TextBlock | null;
}

/** Pixels painted per metre of plate: sharp from a couple of metres away. */
const DENSITY = 1100;
/** Where the middle of each of the book's pages is, either side of the spine, in the face's own units. */
const PAGE = 0.34;
/** The book's left margin, as a share of a line's width: where every line to sign starts. */
const MARGIN = 0.13;
/**
 * The plane the lettering is drawn on, in the face's units: wide enough for both pages of the book
 * (src's plates reach x = ±(PAGE + 0.28)) or the card's column (±0.31), and tall enough for the tallest
 * step with its note under it.
 */
const PLANE: Record<PlateStyle, { w: number; h: number }> = { book: { w: 1.3, h: 1.0 }, card: { w: 0.8, h: 1.0 } };

/**
 * A plane in three.js's convention (PlaneGeometry: facing +Z, counter-clockwise, v up), so it sits on
 * the face as src's plates do. Its winding is marked counter-clockwise, as the Phase 0 conversion notes (docs/BABYLON_PLAN.md) marks every
 * mesh converted from three.js in this right-handed scene.
 */
function plane(name: string, w: number, h: number, scene: Scene): Mesh {
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = [-w / 2, h / 2, 0, w / 2, h / 2, 0, -w / 2, -h / 2, 0, w / 2, -h / 2, 0];
  data.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
  data.uvs = [0, 1, 1, 1, 0, 0, 1, 0];
  data.indices = [0, 2, 1, 2, 3, 1];
  data.applyToMesh(mesh);
  mesh.sideOrientation = Material.CounterClockWiseSideOrientation;
  return mesh;
}

/**
 * The lettering on one of the hall's props, centred on its face, in that prop's own style. While the
 * player is at the prop, point at a line and click, or pick with the arrow keys and Enter; Escape
 * steps away. A note under them says what went wrong. It only shows the choices and reports them; the
 * game decides.
 */
export class Plates {
  readonly mesh: Mesh;
  readonly adt: AdvancedDynamicTexture;
  /** The plates' material: lit like the room they stand in (world/bounce.ts). */
  readonly material: PBRMaterial;
  private plates: Plate[] = [];
  private note: Plate | null = null;
  private noteText = '';
  private current: MenuStep = { step: 'rest', title: '', hint: '' };
  private focus = -1;
  /** Which plates can be chosen, in reading order. */
  private choices: Plate[] = [];
  private primary: (() => void) | null = null;
  private code = '';
  private noteX = 0;
  private noteAt = 0;
  private on = false;
  /**
   * When the prop was taken up. A key pressed before then is not for it: the press of E that
   * took it up reaches it too, and would otherwise sign its first line straight away.
   */
  private since = 0;
  private keys: Observer<KeyboardInfo>;
  private skipMoves = false;
  private paste: Observer<ClipboardInfo>;

  /** Whether the player is at this prop, and it takes clicks and keys. */
  get active(): boolean { return this.on; }
  set active(on: boolean) {
    if (on === this.on) return;
    if (on) this.since = performance.now();
    this.on = on;
    // Hovering a line needs the mesh under the mouse on pointer moves. babylon/main.ts sets
    // scene.skipPointerMovePicking, and with it a move reaches the GUI with an empty pick, which the
    // GUI takes as the pointer leaving its control (attachToMesh): hover would flicker and a click
    // straight after a move would be lost. While the player is at this prop, moves are picked (lazily:
    // only when the GUI reads the pick); the scene's own setting comes back when they step away.
    if (on) { this.skipMoves = this.scene.skipPointerMovePicking; this.scene.skipPointerMovePicking = false; }
    else this.scene.skipPointerMovePicking = this.skipMoves;
    this.mesh.isPickable = on;
    this.hitTest();
    this.clipboard();
  }

  constructor(face: TransformNode, private style: PlateStyle, private scene: Scene, private bindings: Bindings, private act: MenuActions) {
    const size = PLANE[style];
    this.mesh = plane(`plates:${style}`, size.w, size.h, scene);
    this.mesh.parent = face;
    this.mesh.position.z = 0.004;
    this.mesh.isPickable = false;
    this.adt = AdvancedDynamicTexture.CreateForMeshTexture(this.mesh, Math.round(size.w * DENSITY), Math.round(size.h * DENSITY), true);
    this.adt.anisotropicFilteringLevel = 8;
    // src: MeshStandardMaterial({ map, metalness 0, roughness .95, transparent, depthWrite false }); its envMapIntensity .2 is
    // replaced by the scene's in three (render/materials.ts note), so the environment comes in at 1 here.
    // made the way the Phase 0 conversion notes (docs/BABYLON_PLAN.md) makes three's standard materials.
    const m = new PBRMaterial(`plates:${style}`, scene);
    m.maxSimultaneousLights = 8;
    m.albedoTexture = this.adt;
    m.useAlphaFromAlbedoTexture = true;
    m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    m.metallic = 0;
    m.roughness = 0.95;
    m.environmentIntensity = 1;
    m.disableDepthWrite = true;
    this.material = m;
    this.mesh.material = m;
    this.keys = scene.onKeyboardObservable.add(this.onKey, KeyboardEventTypes.KEYDOWN);
    this.paste = this.adt.onClipboardObservable.add((info) => {
      if (info.type !== ClipboardEventTypes.PASTE || !this.typing) return;
      const text = info.event.clipboardData?.getData('text') ?? '';
      // A whole invite link pasted in gives its room; otherwise the first six letters and numbers.
      const found = /[?&]room=([A-Za-z0-9]{6})/.exec(text)?.[1] ?? text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      this.code = found.toUpperCase();
      this.show(this.current);
    });
  }

  /** True while the player is typing a room code: letters are letters then, not commands. */
  get typing(): boolean {
    return this.active && this.current.step === 'code';
  }

  /** Only the plates of the prop in use take the mouse. */
  private hitTest(): void {
    for (const p of this.plates) {
      const takes = this.on && !!p.spec.run;
      p.box.isHitTestVisible = takes;
      p.box.hoverCursor = takes ? 'pointer' : '';
    }
  }

  /** The page's paste goes to the telephone's dial only while a code is being typed: the GUI's clipboard listener takes every paste. */
  private clipboard(): void {
    if (this.typing) this.adt.registerClipboardEvents();
    else this.adt.unRegisterClipboardEvents();
  }

  private onKey = (info: KeyboardInfo): void => {
    const e = info.event as KeyboardEvent;
    if (!this.active || e.timeStamp <= this.since || e.target instanceof HTMLInputElement) return;
    const step = this.current.step, action = this.bindings.actionFor(e.code);
    if (step === 'code') {
      if (/^Key[A-Z]$|^Digit[0-9]$|^Numpad[0-9]$/.test(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (this.code.length < 6) { this.code += e.code.slice(-1); this.show(this.current); }
        e.preventDefault();
        return;
      }
      if (e.code === 'Backspace') { this.code = this.code.slice(0, -1); this.show(this.current); e.preventDefault(); return; }
    }
    // In the code step the letter keys type, so only the arrows move between plates there.
    const arrows = step === 'code' ? (e.code === 'ArrowUp' ? 'forward' : e.code === 'ArrowDown' ? 'back' : e.code === 'ArrowLeft' ? 'left' : e.code === 'ArrowRight' ? 'right' : undefined) : action;
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space' || (step !== 'code' && action === 'interact')) {
      const chosen = this.choices[this.focus]?.spec.run ?? this.primary;
      chosen?.();
      e.preventDefault();
    } else if (e.code === 'Escape') {
      this.act.back();
      e.preventDefault();
    } else if (step === 'pick' && (arrows === 'left' || arrows === 'right')) {
      this.act.turn(arrows === 'left' ? -1 : 1);
    } else if (arrows === 'forward' || arrows === 'back') {
      const n = this.choices.length;
      if (!n) return;
      this.focus = this.focus < 0 ? (arrows === 'back' ? 0 : n - 1) : (this.focus + (arrows === 'back' ? 1 : -1) + n) % n;
      e.preventDefault();
    }
  };

  /** A line on the card under the plates: what went wrong, or what just happened. Empty takes it down. */
  say(text: string): void {
    this.noteText = text;
    this.layNote();
  }

  show(next: MenuStep): void {
    if (next.step !== this.current.step) { this.focus = -1; if (next.step === 'code') this.code = next.code ?? ''; }
    this.current = next;
    for (const p of this.plates) this.drop(p);
    this.plates = [];
    this.choices = [];
    this.primary = null;
    const style = STYLES[this.style];
    // Each row is a list of parts; `left` rows go on the book's left page, the rest on its right.
    const rows: { specs: PlateSpec[]; left?: boolean }[] = [];
    const book = this.style === 'book';
    /** Widest a part may be: a page of the book, or the card. */
    const span = book ? 0.56 : 0.62;
    const part = (role: Role, text: string, run?: () => void, w = span, h?: number): PlateSpec => {
      const look = style[role];
      const tall = h ?? (role === 'title' ? (text.includes('\n') ? 0.16 : 0.1) : role === 'small' ? 0.08 : role === 'info' ? 0.07 : role === 'value' ? 0.11 : 0.105);
      return { look, text, w: Math.min(w, span), h: tall, run };
    };
    const title = (text: string, waiting = false): { specs: PlateSpec[]; left: boolean } => ({ specs: [{ ...part('title', text), waiting }], left: true });
    /** A note to read: wrapped to the page or card, a line at a time. */
    const info = (text: string): { specs: PlateSpec[]; left: boolean } => {
      const lines = wrap(text, book ? 26 : 30);
      return { specs: [part('info', lines.join('\n'), undefined, span, 0.02 + lines.length * 0.05)], left: true };
    };
    const choose = (text: string, run: () => void, role: Role = 'choice'): { specs: PlateSpec[] } => ({ specs: [part(role, text, run)] });
    const back = (text = 'Step away'): { specs: PlateSpec[] } => ({ specs: [part('small', text, () => this.act.back(), book ? span : 0.4)] });
    if (next.step === 'rest') {
      rows.push(title(next.title), info(next.hint));
    } else if (next.step === 'host') {
      rows.push(title('Guests tonight'), info('Sign to open a room. Friends come in with its code, or the invite link.'));
      rows.push(choose('Open a room', () => this.act.host(), 'main'), back());
      this.primary = () => this.act.host();
    } else if (next.step === 'code') {
      const go = (): void => this.act.join(this.code);
      rows.push(title('Ring a room'), info('Type the six letters of its code'));
      rows.push({ specs: Array.from({ length: 6 }, (_, i) => part('tile', this.code[i] ?? '', undefined, 0.085, 0.11)) });
      rows.push(choose('Ring', go, 'main'), back('Hang up'));
      this.primary = go;
    } else if (next.step === 'inside') {
      rows.push(title("You're in"), { specs: [part('value', next.code, undefined, 0.5)], left: true }, info('The others are upstairs in the cinema: take the stairs in the corner.'));
      rows.push(back(this.style === 'card' ? 'Put it down' : 'Step away'));
    } else if (next.step === 'busy') {
      rows.push(title(next.text, true), back('Hang up'));
    } else if (next.step === 'pick') {
      const go = (): void => this.act.confirm();
      rows.push(title('Choose your guest'));
      rows.push({ specs: [part('choice', '‹', () => this.act.turn(-1), 0.1), part('value', next.name, undefined, 0.36), part('choice', '›', () => this.act.turn(1), 0.1)] });
      rows.push(choose(next.go, go, 'main'), back());
      this.primary = go;
    } else {
      const go = (): void => this.act.copyLink();
      rows.push(title('Your room is open'), { specs: [part('value', next.code, undefined, 0.5)], left: true }, info('Friends ring this code from the telephone, or follow your invite link. The cinema is up the stairs.'));
      rows.push(choose('Copy invite link', go, 'main'), back());
      this.primary = go;
    }
    // In the book, the left page holds what is read and the right page what is chosen; on the card
    // all of it is one column. Each column is centred across its page and up and down it.
    const columns: { rows: PlateSpec[][]; x: number }[] = book
      ? [{ rows: rows.filter((r) => r.left).map((r) => r.specs), x: -PAGE }, { rows: rows.filter((r) => !r.left).map((r) => r.specs), x: PAGE }]
      : [{ rows: rows.map((r) => r.specs), x: 0 }];
    const gapY = 0.02;
    let lowest = 0;
    columns.forEach((column, c) => {
      const tall = column.rows.reduce((n, row) => n + Math.max(...row.map((s) => s.h)), 0) + gapY * (column.rows.length - 1);
      let y = tall / 2;
      column.rows.forEach((row) => {
        const h = Math.max(...row.map((s) => s.h)), gap = 0.016;
        const width = row.reduce((n, s) => n + s.w, 0) + gap * (row.length - 1);
        let x = column.x - width / 2;
        y -= h / 2;
        for (const spec of row) {
          const p = this.make(spec, x + spec.w / 2, y);
          x += spec.w + gap;
          this.plates.push(p);
          if (spec.run) this.choices.push(p);
        }
        y -= h / 2 + gapY;
      });
      // The note of what went wrong goes under the choices: on the right page in the book.
      if (c === columns.length - 1) lowest = y;
    });
    this.noteAt = lowest - 0.01;
    this.noteX = book ? PAGE : 0;
    if (this.focus >= this.choices.length) this.focus = -1;
    this.layNote();
    this.hitTest();
    this.clipboard();
  }

  private layNote(): void {
    if (this.note) { this.drop(this.note); this.note = null; }
    if (!this.noteText) return;
    const lines = wrap(this.noteText, 34);
    // In the book it is written in, in the margin; on the card it is typed.
    const look: Look = this.style === 'book' ? 'inkNote' : 'typeNote';
    const h = 0.02 + lines.length * 0.045;
    this.note = this.make({ look, text: lines.join('\n'), w: 0.56, h }, this.noteX + 0.02, this.noteAt - h / 2);
  }

  /** A plate: its place on the face (x, y: its middle, in the face's units), then its lettering. */
  private make(spec: PlateSpec, x: number, y: number): Plate {
    const box = new Rectangle(`plate:${spec.text}`);
    box.thickness = 0;
    box.clipChildren = false;
    box.widthInPixels = spec.w * DENSITY;
    box.heightInPixels = spec.h * DENSITY;
    box.leftInPixels = x * DENSITY;
    box.topInPixels = -y * DENSITY;
    box.isHitTestVisible = false;
    const plate: Plate = { spec, box, lit: 0, marked: false, words: null };
    if (spec.run) {
      const run = spec.run;
      box.onPointerClickObservable.add(() => { if (this.on) run(); });
      box.onPointerEnterObservable.add(() => { if (this.on) this.focus = this.choices.indexOf(plate); });
    }
    this.adt.addControl(box);
    this.paint(plate);
    return plate;
  }

  private drop(p: Plate): void {
    this.adt.removeControl(p.box);
    p.box.dispose();
  }

  /**
   * src's paintBare, as GUI controls: the lettering, fitted to the plate; a line to choose is
   * underlined, as a line to sign; a letter tile is a ruled box; the chosen line is written over in red.
   */
  private paint(p: Plate): void {
    const { box, spec } = p;
    for (const c of [...box.children]) c.dispose();
    box.clearControls();
    const look = LOOKS[spec.look], W = spec.w * DENSITY, H = spec.h * DENSITY;
    const ink = p.marked ? '#9a2412' : look.ink;
    const line = (x1: number, y1: number, x2: number, y2: number, width: number, alpha: number): void => {
      const l = new Line();
      l.x1 = x1; l.y1 = y1; l.x2 = x2; l.y2 = y2;
      l.lineWidth = width;
      l.color = ink;
      l.alpha = alpha;
      box.addControl(l);
    };
    if (spec.look === 'typeTile') line(W * 0.12, H * 0.86, W * 0.88, H * 0.86, Math.max(2, W * 0.04), 0.7);
    const text = look.caps ? spec.text.toUpperCase() : spec.text;
    const lines = text.split('\n');
    const hand = look.family === HAND;
    // Several lines share the height between them, with room between the lines.
    let size = spec.look === 'typeTile' ? H * 0.6 : lines.length > 1 ? H / (lines.length * 1.25) : H * (hand ? 0.56 : 0.5);
    // The book's lines to sign are written from one margin, as in a ledger, the same for every line
    // whatever its height, with room in it for the tick; everything else is centred.
    const left = spec.look.startsWith('ink') && !!spec.run;
    const x = left ? W * MARGIN : W / 2;
    const room = left ? W * (1 - MARGIN - 0.04) : W * 0.94;
    while (size > 10 && textWidth(font(spec.look, size), text) > room) size *= 0.92;
    const step = size * 1.2, first = H / 2 - ((lines.length - 1) * step) / 2;
    const words = new TextBlock(undefined, text);
    words.fontStyle = look.style;
    words.fontWeight = look.weight;
    words.fontFamily = look.family;
    words.fontSize = size;
    words.color = ink;
    words.textHorizontalAlignment = left ? Control.HORIZONTAL_ALIGNMENT_LEFT : Control.HORIZONTAL_ALIGNMENT_CENTER;
    words.paddingLeftInPixels = left ? x : 0;
    // Lines `step` apart, baseline to baseline, as src sets them: the GUI adds lineSpacing to the font's own height.
    words.lineSpacing = Math.max(0, step - fontHeight(font(spec.look, size)));
    words.isHitTestVisible = false;
    box.addControl(words);
    p.words = words;
    if (spec.run) {
      // The line to sign, or the typed rule under a choice: from the words to the far margin.
      const width = textWidth(font(spec.look, size), text);
      const y = H * 0.84, w = Math.max(2, H * (p.marked ? 0.055 : 0.03)), a = p.marked ? 0.95 : 0.55;
      if (left) line(x, y, W * 0.96, y, w, a); else line(W / 2 - width / 2, y, W / 2 + width / 2, y, w, a);
      if (p.marked && left) {
        // A pen tick in the margin, ending just short of the words.
        const t = Math.min(H * 0.5, W * MARGIN * 0.8), x0 = W * MARGIN - t * 1.15, y0 = H * 0.5, tw = Math.max(3, H * 0.07);
        line(x0, y0, x0 + t * 0.35, y0 + t * 0.4, tw, 1);
        line(x0 + t * 0.35, y0 + t * 0.4, x0 + t, y0 - t * 0.55, tw, 1);
      }
      if (p.marked && !left) {
        // On the card, a typed arrow either side of the chosen line.
        for (const [mark, dx] of [['>', -(width / 2 + size * 0.9)], ['<', width / 2 + size * 0.9]] as const) {
          const arrow = new TextBlock(undefined, mark);
          arrow.fontStyle = look.style; arrow.fontWeight = look.weight; arrow.fontFamily = look.family;
          arrow.fontSize = size;
          arrow.color = ink;
          arrow.resizeToFit = true;
          arrow.leftInPixels = dx;
          arrow.topInPixels = first - H / 2;
          arrow.isHitTestVisible = false;
          box.addControl(arrow);
        }
      }
    }
  }

  /** Eases each plate toward how it should look: the chosen one swells and is written over in red; the waiting one breathes. */
  update(dt: number, time: number): void {
    const chosen = this.active ? this.choices[this.focus] : undefined;
    for (const p of this.plates) {
      const was = p.lit;
      p.lit += ((p === chosen ? 1 : 0) - p.lit) * damp(14, dt);
      if (Math.abs(p.lit - was) > 1e-4) p.box.scaleX = p.box.scaleY = 1 + p.lit * 0.03;
      const marked = p === chosen;
      if (marked !== p.marked) { p.marked = marked; this.paint(p); }
      if (p.spec.waiting && p.words) {
        // src: emissive white at up to 0.3 on the lettering, breathing; here the ink lightens as much.
        const breathe = (0.5 + 0.5 * Math.sin(time * 2.6)) * 0.3;
        p.words.color = mix(LOOKS[p.spec.look].ink, '#ffffff', breathe);
      }
    }
  }

  dispose(): void {
    this.scene.onKeyboardObservable.remove(this.keys);
    this.adt.onClipboardObservable.remove(this.paste);
    this.adt.unRegisterClipboardEvents();
    this.adt.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

const heights = new Map<string, number>();
const probe = document.createElement('canvas').getContext('2d')!;
/** A font's line height as the canvas reports it: the ascent and descent of its bounding box. */
function fontHeight(f: string): number {
  let h = heights.get(f);
  if (h === undefined) {
    probe.font = f;
    const m = probe.measureText('Hg');
    h = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
    heights.set(f, h);
  }
  return h;
}

/** `a` toward `b` by `t`, as #rrggbb (src's inks are #rgb or #rrggbb). */
function mix(a: string, b: string, t: number): string {
  const rgb = (c: string): number[] => {
    const h = c.slice(1);
    const full = h.length === 3 ? h.split('').map((d) => d + d).join('') : h;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  };
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Splits text into lines of at most about `width` characters, at spaces. */
function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) { out.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out.slice(0, 3);
}
