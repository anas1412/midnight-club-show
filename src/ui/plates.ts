import { BoxGeometry, CanvasTexture, Mesh, MeshStandardMaterial, PlaneGeometry, Raycaster, SRGBColorSpace, Vector2, type Camera, type Object3D } from 'three';
import { damp } from '../core/math';
import type { Bindings } from '../core/bindings';
import type { MenuActions, MenuStep } from './menu';

/**
 * How each plate is made. Brass engraved in black, black enamel lettered in gold, a pinned paper
 * slip, a brass letter tile; handwriting in ink straight on a page; type straight on a card.
 */
type Look = 'brass' | 'main' | 'enamel' | 'paper' | 'tile' | 'small'
  | 'inkTitle' | 'ink' | 'inkSmall' | 'inkNote' | 'inkValue'
  | 'typeTitle' | 'type' | 'typeSmall' | 'typeNote' | 'typeValue' | 'typeTile'
  | 'noteTitle' | 'note' | 'noteSmall';

/**
 * Each prop is lettered in its own way: the guest book is written in, by hand, on its two pages;
 * the telephone's card is typed; the notice board is paper notes pinned to the cork.
 */
export type PlateStyle = 'book' | 'card' | 'board';

/** What each part of a step is, so each style can make it its own way. */
type Role = 'title' | 'choice' | 'main' | 'small' | 'info' | 'value' | 'tile';

const STYLES: Record<PlateStyle, Record<Role, Look>> = {
  book: { title: 'inkTitle', choice: 'ink', main: 'ink', small: 'inkSmall', info: 'inkNote', value: 'inkValue', tile: 'inkValue' },
  card: { title: 'typeTitle', choice: 'type', main: 'type', small: 'typeSmall', info: 'typeNote', value: 'typeValue', tile: 'typeTile' },
  board: { title: 'noteTitle', choice: 'note', main: 'note', small: 'noteSmall', info: 'paper', value: 'noteTitle', tile: 'note' },
};

/** Looks with no ground of their own: the lettering lies straight on the page or card under it. */
const BARE = new Set<Look>(['inkTitle', 'ink', 'inkSmall', 'inkNote', 'inkValue', 'typeTitle', 'type', 'typeSmall', 'typeNote', 'typeValue', 'typeTile']);
/** Looks made of paper: a pinned slip or note. */
const PAPER = new Set<Look>(['paper', 'noteTitle', 'note', 'noteSmall']);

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
  mesh: Mesh;
  face: MeshStandardMaterial;
  canvas: HTMLCanvasElement;
  texture: CanvasTexture;
  /** 0 at rest, 1 chosen by mouse or keys: it stands proud and glows. */
  lit: number;
  /** Ink and type only: drawn as the chosen one, in red with a mark in the margin. */
  marked?: boolean;
}

/** Pixels painted per metre of plate: sharp from a couple of metres away. */
const DENSITY = 1100;
const AMBER = 0xffa64d;
/** Where the middle of each of the book's pages is, either side of the spine, in the face's own units. */
const PAGE = 0.34;
const EDGE = new MeshStandardMaterial({ color: 0xb8923f, metalness: 0.9, roughness: 0.35, envMapIntensity: 3 });
const PAPER_EDGE = new MeshStandardMaterial({ color: 0xd8ccb0, roughness: 0.95 });

const HAND = 'italic 400 %px "Segoe Script", "Snell Roundhand", "Apple Chancery", "Brush Script MT", cursive';
const TYPE = '400 %px "Courier New", Courier, "Nimbus Mono PS", monospace';
const GROUNDS: Record<Look, { top: string; bottom: string; ink: string; light: string; font: string; caps: boolean; spacing: number }> = {
  inkTitle: { top: '', bottom: '', ink: '#3a2414', light: '', font: HAND.replace('400', '700'), caps: false, spacing: 0 },
  ink: { top: '', bottom: '', ink: '#1c2238', light: '', font: HAND, caps: false, spacing: 0 },
  inkSmall: { top: '', bottom: '', ink: '#4a3a2c', light: '', font: HAND, caps: false, spacing: 0 },
  inkNote: { top: '', bottom: '', ink: '#5a4632', light: '', font: 'italic 400 %px Georgia, serif', caps: false, spacing: 0 },
  inkValue: { top: '', bottom: '', ink: '#6a1c14', light: '', font: '700 %px Georgia, serif', caps: true, spacing: 0.2 },
  typeTitle: { top: '', bottom: '', ink: '#1a1a1a', light: '', font: TYPE.replace('400', '700'), caps: true, spacing: 0.12 },
  type: { top: '', bottom: '', ink: '#202020', light: '', font: TYPE.replace('400', '700'), caps: true, spacing: 0.06 },
  typeSmall: { top: '', bottom: '', ink: '#444', light: '', font: TYPE, caps: true, spacing: 0.06 },
  typeNote: { top: '', bottom: '', ink: '#5a4632', light: '', font: TYPE, caps: false, spacing: 0 },
  typeValue: { top: '', bottom: '', ink: '#8a1c14', light: '', font: TYPE.replace('400', '700'), caps: true, spacing: 0.2 },
  typeTile: { top: '', bottom: '', ink: '#202020', light: '', font: TYPE.replace('400', '700'), caps: true, spacing: 0 },
  noteTitle: { top: '#f3ead2', bottom: '#e6d9b8', ink: '#2a1d10', light: '', font: '700 %px Georgia, serif', caps: true, spacing: 0.14 },
  note: { top: '#fbf5e4', bottom: '#efe4c8', ink: '#2a1d10', light: '', font: '400 %px Georgia, serif', caps: false, spacing: 0 },
  noteSmall: { top: '#e9dcbc', bottom: '#dccca6', ink: '#3b2a18', light: '', font: 'italic 400 %px Georgia, serif', caps: false, spacing: 0 },
  brass: { top: '#d8b25a', bottom: '#a98634', ink: '#2a1d0a', light: '#f2d998', font: '700 %px Georgia, serif', caps: true, spacing: 0.16 },
  main: { top: '#e2bd62', bottom: '#b08a36', ink: '#1e1405', light: '#fbe7ae', font: '700 %px Georgia, serif', caps: true, spacing: 0.18 },
  small: { top: '#cfa954', bottom: '#9d7c30', ink: '#2a1d0a', light: '#eed39a', font: '700 %px Georgia, serif', caps: true, spacing: 0.16 },
  enamel: { top: '#183a2c', bottom: '#0c2219', ink: '#e2bd62', light: '#05100b', font: '700 %px Georgia, serif', caps: true, spacing: 0.14 },
  paper: { top: '#efe5cc', bottom: '#e2d5b4', ink: '#3b2a18', light: '#fff8e6', font: 'italic 400 %px Georgia, serif', caps: false, spacing: 0 },
  tile: { top: '#d8b25a', bottom: '#a98634', ink: '#2a1d0a', light: '#f2d998', font: '700 %px Georgia, serif', caps: true, spacing: 0 },
};

/** Paints a plate: its ground, a fine border and screws for the metal ones, then the lettering, engraved or printed. */
function paint(p: Plate): void {
  const { canvas: c, spec } = p;
  const g = c.getContext('2d')!, look = GROUNDS[spec.look], W = c.width, H = c.height;
  if (BARE.has(spec.look)) { paintBare(p); return; }
  const ground = g.createLinearGradient(0, 0, 0, H);
  ground.addColorStop(0, look.top); ground.addColorStop(1, look.bottom);
  g.fillStyle = ground; g.fillRect(0, 0, W, H);
  const metal = !PAPER.has(spec.look);
  if (metal) {
    // Brushed grain, a border line, and a screw at each end.
    g.globalAlpha = 0.06;
    for (let y = 0; y < H; y += 3) { g.fillStyle = y % 6 ? '#fff' : '#000'; g.fillRect(0, y, W, 1); }
    g.globalAlpha = 1;
    g.strokeStyle = spec.look === 'enamel' ? '#d9b25a' : 'rgba(40,26,8,.55)'; g.lineWidth = Math.max(2, H * 0.03);
    const inset = Math.min(W, H) * 0.1;
    g.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
    if (spec.look !== 'tile' && W > H * 2.5) for (const x of [H * 0.32, W - H * 0.32]) {
      g.fillStyle = '#7a5f26'; g.beginPath(); g.arc(x, H / 2, H * 0.085, 0, 7); g.fill();
      g.strokeStyle = '#3a2a0e'; g.lineWidth = H * 0.025; g.beginPath(); g.moveTo(x - H * 0.06, H / 2 - H * 0.06); g.lineTo(x + H * 0.06, H / 2 + H * 0.06); g.stroke();
    }
  } else {
    // A slip of card with a drawing pin.
    g.fillStyle = '#9b2b1e'; g.beginPath(); g.arc(W / 2, H * 0.14, H * 0.07, 0, 7); g.fill();
  }
  const text = look.caps ? spec.text.toUpperCase() : spec.text;
  const lines = text.split('\n');
  let size = spec.look === 'tile' ? H * 0.62 : spec.look === 'paper' ? Math.min(H * 0.3, 44) : PAPER.has(spec.look) ? H * (lines.length > 1 ? 0.28 : 0.36) : H * (lines.length > 1 ? 0.3 : 0.44);
  // Clear of the border, and of the screws where there are any.
  const room = W > H * 2.5 && metal ? W - H * 0.9 : W * 0.78;
  const ctx = g as CanvasRenderingContext2D & { letterSpacing: string };
  const fit = (): void => {
    g.font = look.font.replace('%', String(Math.round(size)));
    ctx.letterSpacing = `${Math.round(size * look.spacing)}px`;
  };
  fit();
  while (size > 10 && Math.max(...lines.map((l) => g.measureText(l).width)) > room) { size *= 0.92; fit(); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const step = size * 1.18, first = H / 2 - ((lines.length - 1) * step) / 2 + (PAPER.has(spec.look) ? H * 0.06 : size * 0.04);
  lines.forEach((line, i) => {
    const y = first + i * step;
    // Engraved: a lit edge below the cut, then the cut itself.
    if (metal) { g.fillStyle = look.light; g.fillText(line, W / 2 + 1, y + 2); }
    g.fillStyle = look.ink; g.fillText(line, W / 2, y);
  });
  p.texture.needsUpdate = true;
}

/**
 * Lettering with no ground: handwriting on the book's page, or type on the telephone's card.
 * A line to choose is underlined, as a line to sign; a letter tile is a ruled box.
 */
function paintBare(p: Plate): void {
  const { canvas: c, spec } = p;
  const g = c.getContext('2d')!, look = GROUNDS[spec.look], W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  const ctx = g as CanvasRenderingContext2D & { letterSpacing: string };
  // The chosen line is written over in red ink, as if just signed.
  const ink = p.marked ? '#9a2412' : look.ink;
  g.strokeStyle = ink; g.fillStyle = ink;
  if (spec.look === 'typeTile') {
    g.globalAlpha = 0.7; g.lineWidth = Math.max(2, W * 0.04);
    g.beginPath(); g.moveTo(W * 0.12, H * 0.86); g.lineTo(W * 0.88, H * 0.86); g.stroke();
    g.globalAlpha = 1;
  }
  const text = look.caps ? spec.text.toUpperCase() : spec.text;
  const lines = text.split('\n');
  const hand = look.font.includes('cursive');
  // Several lines share the height between them, with room between the lines.
  let size = spec.look === 'typeTile' ? H * 0.6 : lines.length > 1 ? H / (lines.length * 1.25) : H * (hand ? 0.56 : 0.5);
  const room = W * 0.94;
  const fit = (): void => { g.font = look.font.replace('%', String(Math.round(size))); ctx.letterSpacing = `${Math.round(size * look.spacing)}px`; };
  fit();
  while (size > 10 && Math.max(...lines.map((l) => g.measureText(l).width)) > room) { size *= 0.92; fit(); }
  // The book's lines are written from the left margin, as in a ledger; the card's are centred.
  const left = spec.look.startsWith('ink') && spec.look !== 'inkTitle' && spec.look !== 'inkValue';
  g.textAlign = left ? 'left' : 'center'; g.textBaseline = 'middle';
  // A line to choose leaves a margin, where the chosen one gets a tick.
  const x = left ? (spec.run ? H * 0.75 : W * 0.03) : W / 2;
  const step = size * 1.2, first = H / 2 - ((lines.length - 1) * step) / 2;
  lines.forEach((line, i) => g.fillText(line, x, first + i * step));
  if (spec.run) {
    // The line to sign, or the typed rule under a choice: from the words to the far margin.
    const width = Math.max(...lines.map((l) => g.measureText(l).width));
    g.globalAlpha = p.marked ? 0.95 : 0.55; g.lineWidth = Math.max(2, H * (p.marked ? 0.055 : 0.03));
    const y = H * 0.84;
    g.beginPath();
    if (left) { g.moveTo(x, y); g.lineTo(W * 0.97, y); } else { g.moveTo(W / 2 - width / 2, y); g.lineTo(W / 2 + width / 2, y); }
    g.stroke();
    g.globalAlpha = 1;
    if (p.marked && left) {
      // A pen tick in the margin.
      g.lineWidth = Math.max(3, H * 0.07); g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(H * 0.12, H * 0.5); g.lineTo(H * 0.3, H * 0.7); g.lineTo(H * 0.6, H * 0.22); g.stroke();
    }
    if (p.marked && !left) {
      // On the card, a typed arrow either side of the chosen line.
      g.textAlign = 'center';
      g.fillText('>', W / 2 - width / 2 - size * 0.9, first);
      g.fillText('<', W / 2 + width / 2 + size * 0.9, first);
    }
  }
  p.texture.needsUpdate = true;
}

/**
 * The lettering on one of the hall's props (the guest book, the telephone's card, the notice
 * board), centred on its face, in that prop's own style. While the player is at the prop, point
 * at a line and click, or pick with the arrow keys and Enter; Escape steps away. A note under
 * them says what went wrong. It only shows the choices and reports them; the game decides.
 */
export class Plates {
  private plates: Plate[] = [];
  private note: Plate | null = null;
  private noteText = '';
  private current: MenuStep = { step: 'rest', title: '', hint: '' };
  private focus = -1;
  /** Which plates can be chosen, in reading order. */
  private choices: Plate[] = [];
  private primary: (() => void) | null = null;
  private code = '';
  private ray = new Raycaster();
  private pointer = new Vector2();
  private hovered: Plate | null = null;
  /** Whether the player is at this prop, and it takes clicks and keys. */
  active = false;

  constructor(private face: Object3D, private style: PlateStyle, private camera: Camera, private canvas: HTMLCanvasElement, private bindings: Bindings, private act: MenuActions) {
    const aim = (e: MouseEvent): void => {
      const r = canvas.getBoundingClientRect();
      this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.pick();
    };
    canvas.addEventListener('pointermove', (e) => { if (this.active) aim(e); });
    // Aimed where the click itself landed: a touch, or a click with no movement before it, has no hover.
    canvas.addEventListener('click', (e) => {
      if (!this.active) return;
      aim(e);
      this.hovered?.spec.run?.();
    });
    addEventListener('keydown', this.onKey);
    addEventListener('paste', (e) => {
      if (!this.active || this.current.step !== 'code') return;
      const text = e.clipboardData?.getData('text') ?? '';
      // A whole invite link pasted in gives its room; otherwise the first six letters and numbers.
      const found = /[?&]room=([A-Za-z0-9]{6})/.exec(text)?.[1] ?? text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      this.code = found.toUpperCase();
      this.show(this.current);
      e.preventDefault();
    });
  }

  /** True while the player is typing a room code: letters are letters then, not commands. */
  get typing(): boolean {
    return this.active && this.current.step === 'code';
  }

  /** The plate under the mouse, if any. */
  private pick(): void {
    this.ray.setFromCamera(this.pointer, this.camera);
    const hit = this.ray.intersectObjects(this.choices.map((p) => p.mesh), false)[0];
    this.hovered = hit ? this.choices.find((p) => p.mesh === hit.object) ?? null : null;
    if (this.hovered) this.focus = this.choices.indexOf(this.hovered);
    this.canvas.style.cursor = this.hovered ? 'pointer' : '';
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.active || e.target instanceof HTMLInputElement) return;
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

  /** A line on the card under the plates: what went wrong, or what just happened. Empty takes the card down. */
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
    this.hovered = null;
    const style = STYLES[this.style];
    // Each row is a list of parts; `left` rows go on the book's left page, the rest on its right.
    const rows: { specs: PlateSpec[]; left?: boolean }[] = [];
    const book = this.style === 'book';
    /** Widest a part may be: a page of the book, or the card. */
    const span = book ? 0.56 : this.style === 'card' ? 0.62 : 0.7;
    const part = (role: Role, text: string, run?: () => void, w = span, h?: number): PlateSpec => {
      const look = style[role];
      const tall = h ?? (role === 'title' ? (text.includes('\n') ? 0.16 : 0.1) : role === 'small' ? 0.08 : role === 'info' ? 0.07 : role === 'value' ? 0.11 : 0.105);
      return { look, text, w: Math.min(w, span), h: tall, run };
    };
    const title = (text: string, waiting = false): { specs: PlateSpec[]; left: boolean } => ({ specs: [{ ...part('title', text), waiting }], left: true });
    /** A note to read: wrapped to the page or card, a line at a time. */
    const info = (text: string): { specs: PlateSpec[]; left: boolean } => {
      const lines = this.style === 'board' ? [text] : wrap(text, book ? 26 : 30);
      return { specs: [part('info', lines.join('\n'), undefined, span, 0.02 + lines.length * 0.05)], left: true };
    };
    const choose = (text: string, run: () => void, role: Role = 'choice'): { specs: PlateSpec[] } => ({ specs: [part(role, text, run)] });
    const back = (text = 'Step away'): { specs: PlateSpec[] } => ({ specs: [part('small', text, () => this.act.back(), book ? span : 0.4)] });
    if (next.step === 'rest') {
      rows.push(title(next.title), info(next.hint));
    } else if (next.step === 'host') {
      rows.push(title(book ? 'Guests tonight' : 'Sign the guest book'), info('Sign to open a room. Rooms open to all go up on the notice board.'));
      rows.push(choose('Open to all', () => this.act.hostAs(true), 'main'), choose('By invitation', () => this.act.hostAs(false)), back());
      this.primary = () => this.act.hostAs(true);
    } else if (next.step === 'rooms') {
      rows.push(title("Tonight's rooms"));
      // The invited room first, then the rest as the board had them; full rooms cannot be chosen.
      const rooms = [...next.rooms].sort((a, b) => Number(b.code === next.invited) - Number(a.code === next.invited)).slice(0, 4);
      if (next.invited && !rooms.some((r) => r.code === next.invited)) rooms.unshift({ code: next.invited, guest: '', people: 0, full: false });
      for (const r of rooms) {
        const text = r.guest ? `${r.code}\n${r.guest}'s room · ${r.people} in${r.full ? ' · full' : ''}` : `${r.code}\nYour invitation`;
        rows.push({ specs: [part('choice', text, r.full ? undefined : () => this.act.join(r.code), 0.5, 0.15)] });
      }
      if (!rooms.length) rows.push({ specs: [part('info', 'The notice board is empty tonight', undefined, 0.5, 0.1)] });
      rows.push(back());
      if (rooms[0] && !rooms[0].full) { const first = rooms[0].code; this.primary = () => this.act.join(first); }
    } else if (next.step === 'code') {
      const go = (): void => this.act.join(this.code);
      rows.push(title('Ring a room'), info('Type the six letters of its code'));
      rows.push({ specs: Array.from({ length: 6 }, (_, i) => part('tile', this.code[i] ?? '', undefined, 0.085, 0.11)) });
      rows.push(choose('Ring', go, 'main'), back('Hang up'));
      this.primary = go;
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
      rows.push(title('Your room is open'), { specs: [part('value', next.code, undefined, 0.5)], left: true }, info(next.link.replace(/^https?:\/\//, '')));
      rows.push(choose('Copy invite link', go, 'main'), back());
      this.primary = go;
    }
    // In the book, the left page holds what is read and the right page what is chosen; elsewhere all
    // of it is one column. Each column is centred across its page and up and down it.
    const columns: { rows: PlateSpec[][]; x: number }[] = book
      ? [{ rows: rows.filter((r) => r.left).map((r) => r.specs), x: -PAGE }, { rows: rows.filter((r) => !r.left).map((r) => r.specs), x: PAGE }]
      : [{ rows: rows.map((r) => r.specs), x: 0 }];
    const gapY = this.style === 'board' ? 0.03 : 0.02;
    let lowest = 0;
    columns.forEach((column, c) => {
      const tall = column.rows.reduce((n, row) => n + Math.max(...row.map((s) => s.h)), 0) + gapY * (column.rows.length - 1);
      let y = tall / 2;
      column.rows.forEach((row, r) => {
        const h = Math.max(...row.map((s) => s.h)), gap = 0.016;
        const width = row.reduce((n, s) => n + s.w, 0) + gap * (row.length - 1);
        let x = column.x - width / 2;
        y -= h / 2;
        for (const spec of row) {
          const p = this.make(spec);
          p.mesh.position.set(x + spec.w / 2, y, 0.004);
          // Notes on the board are pinned up by hand, each a little askew.
          if (this.style === 'board' && PAPER.has(spec.look)) p.mesh.rotation.z = (((r * 7 + c * 3) % 5) - 2) * 0.012;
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
  }

  private noteX = 0;
  private noteAt = 1.2;

  private layNote(): void {
    if (this.note) { this.drop(this.note); this.note = null; }
    if (!this.noteText) return;
    const lines = wrap(this.noteText, 34);
    // In the book it is written in, in the margin; on the card it is typed; on the board it is a note pinned up.
    const look: Look = this.style === 'book' ? 'inkNote' : this.style === 'card' ? 'typeNote' : 'paper';
    this.note = this.make({ look, text: lines.join('\n'), w: 0.56, h: (BARE.has(look) ? 0.02 : 0.05) + lines.length * 0.045 });
    this.note.mesh.position.set(this.noteX + 0.02, this.noteAt - this.note.spec.h / 2, 0.002);
    this.note.mesh.rotation.z = BARE.has(look) ? 0 : -0.025;
  }

  private make(spec: PlateSpec): Plate {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(spec.w * DENSITY);
    canvas.height = Math.round(spec.h * DENSITY);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    const paper = PAPER.has(spec.look), bare = BARE.has(spec.look);
    const face = new MeshStandardMaterial({
      map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: bare ? 0 : 0.06,
      metalness: paper || bare ? 0 : spec.look === 'enamel' ? 0.2 : 0.55, roughness: paper || bare ? 0.95 : 0.38, envMapIntensity: paper ? 0.3 : bare ? 0.2 : 2,
      transparent: bare, depthWrite: !bare,
    });
    const edge = paper ? PAPER_EDGE : EDGE;
    // Ink and type are only lettering on what is under them; plates and notes have a thickness.
    const mesh = bare ? new Mesh(new PlaneGeometry(spec.w, spec.h), face) : new Mesh(new BoxGeometry(spec.w, spec.h, paper ? 0.002 : 0.006), [edge, edge, edge, edge, face, edge]);
    mesh.castShadow = !paper && !bare;
    mesh.receiveShadow = !bare;
    this.face.add(mesh);
    const plate: Plate = { spec, mesh, face, canvas, texture, lit: 0 };
    paint(plate);
    return plate;
  }

  private drop(p: Plate): void {
    p.mesh.removeFromParent();
    p.mesh.geometry.dispose();
    p.face.dispose();
    p.texture.dispose();
  }

  /** Eases each plate toward how it should look: the chosen one proud and glowing, the waiting one breathing. */
  update(dt: number, time: number): void {
    const chosen = this.active ? this.choices[this.focus] : undefined;
    for (const p of this.plates) {
      p.lit += ((p === chosen ? 1 : 0) - p.lit) * damp(14, dt);
      const breathe = p.spec.waiting ? 0.5 + 0.5 * Math.sin(time * 2.6) : 0;
      p.face.emissive.setHex(p.lit > 0.01 ? AMBER : 0xffffff);
      if (BARE.has(p.spec.look)) {
        // Ink and type stay on the page: the chosen line is written over in red, and swells a touch.
        const marked = p === chosen;
        if (marked !== !!p.marked) { p.marked = marked; paint(p); }
        p.face.emissiveIntensity = breathe * 0.3;
        p.mesh.scale.setScalar(1 + p.lit * 0.03);
        continue;
      }
      p.face.emissiveIntensity = 0.06 + p.lit * 0.55 + breathe * 0.25;
      p.mesh.position.z = 0.004 + p.lit * 0.012;
      p.mesh.scale.setScalar(1 + p.lit * 0.03);
    }
  }

  /** Every plate's surface, so their shaders can be built before the first picture. */
  get meshes(): Mesh[] {
    return this.plates.map((p) => p.mesh);
  }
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
