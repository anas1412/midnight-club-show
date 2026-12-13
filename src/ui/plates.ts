import { BoxGeometry, CanvasTexture, Mesh, MeshStandardMaterial, Raycaster, SRGBColorSpace, Vector2, type Camera, type Object3D } from 'three';
import { damp } from '../core/math';
import type { Bindings } from '../core/bindings';
import type { MenuActions, MenuStep } from './menu';

/** How each plate on the door is made: brass engraved in black, black enamel lettered in gold, a paper slip, a brass letter tile. */
type Look = 'brass' | 'main' | 'enamel' | 'paper' | 'tile' | 'small';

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
}

/** Pixels painted per metre of plate: sharp from a couple of metres away. */
const DENSITY = 1100;
const AMBER = 0xffa64d;
const EDGE = new MeshStandardMaterial({ color: 0xb8923f, metalness: 0.9, roughness: 0.35, envMapIntensity: 3 });
const PAPER_EDGE = new MeshStandardMaterial({ color: 0xd8ccb0, roughness: 0.95 });

const GROUNDS: Record<Look, { top: string; bottom: string; ink: string; light: string; font: string; caps: boolean; spacing: number }> = {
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
  const ground = g.createLinearGradient(0, 0, 0, H);
  ground.addColorStop(0, look.top); ground.addColorStop(1, look.bottom);
  g.fillStyle = ground; g.fillRect(0, 0, W, H);
  const metal = spec.look !== 'paper';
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
  let size = spec.look === 'tile' ? H * 0.62 : spec.look === 'paper' ? Math.min(H * 0.3, 44) : H * (lines.length > 1 ? 0.3 : 0.44);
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
  const step = size * 1.18, first = H / 2 - ((lines.length - 1) * step) / 2 + (spec.look === 'paper' ? H * 0.06 : size * 0.04);
  lines.forEach((line, i) => {
    const y = first + i * step;
    // Engraved: a lit edge below the cut, then the cut itself.
    if (metal) { g.fillStyle = look.light; g.fillText(line, W / 2 + 1, y + 2); }
    g.fillStyle = look.ink; g.fillText(line, W / 2, y);
  });
  p.texture.needsUpdate = true;
}

/**
 * Brass plates on one of the hall's props (the guest book, the telephone's card, the notice
 * board), centred on its face. While the player is at the prop, point at a plate and click, or
 * pick with the arrow keys and Enter; Escape steps away. A slip of card pinned under them says
 * what went wrong. It only shows the choices and reports them; the game decides.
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

  constructor(private face: Object3D, private camera: Camera, private canvas: HTMLCanvasElement, private bindings: Bindings, private act: MenuActions) {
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
    const rows: PlateSpec[][] = [];
    const button = (text: string, run: () => void, look: Look = 'brass', w = 0.66): PlateSpec => ({ look, text, w, h: look === 'small' ? 0.09 : 0.115, run });
    const label = (text: string, waiting = false): PlateSpec => ({ look: 'enamel', text, w: 0.68, h: text.includes('\n') ? 0.16 : 0.09, waiting });
    const back = (text = 'Step away'): PlateSpec => button(text, () => this.act.back(), 'small', 0.4);
    if (next.step === 'rest') {
      rows.push([label(next.title)], [{ look: 'paper', text: next.hint, w: 0.6, h: 0.08 }]);
    } else if (next.step === 'host') {
      rows.push([label('Sign the guest book')]);
      rows.push([button('Open to all', () => this.act.hostAs(true), 'main')], [button('By invitation', () => this.act.hostAs(false))]);
      rows.push([{ look: 'paper', text: 'Open rooms go up on the notice board', w: 0.6, h: 0.07 }], [back()]);
      this.primary = () => this.act.hostAs(true);
    } else if (next.step === 'rooms') {
      rows.push([label("Tonight's rooms")]);
      // The invited room first, then the rest as the board had them; full rooms cannot be chosen.
      const rooms = [...next.rooms].sort((a, b) => Number(b.code === next.invited) - Number(a.code === next.invited)).slice(0, 5);
      if (next.invited && !rooms.some((r) => r.code === next.invited)) rooms.unshift({ code: next.invited, guest: '', people: 0, full: false });
      for (const r of rooms) {
        const text = r.guest ? `${r.code} · ${r.guest}'s room · ${r.people} in` : `${r.code} · your invitation`;
        rows.push([r.full ? { look: 'paper', text: `${text} · full`, w: 0.66, h: 0.09 } : button(text, () => this.act.join(r.code), r.code === next.invited ? 'main' : 'brass')]);
      }
      if (!rooms.length) rows.push([{ look: 'paper', text: 'The notice board is empty tonight', w: 0.6, h: 0.08 }]);
      rows.push([back()]);
      if (rooms[0] && !rooms[0].full) { const first = rooms[0].code; this.primary = () => this.act.join(first); }
    } else if (next.step === 'code') {
      const go = (): void => this.act.join(this.code);
      rows.push([label('Ring a room')]);
      rows.push(Array.from({ length: 6 }, (_, i) => ({ look: 'tile' as const, text: this.code[i] ?? '', w: 0.088, h: 0.11 })));
      rows.push([button('Ring', go, 'main')], [back('Hang up')]);
      this.primary = go;
    } else if (next.step === 'busy') {
      rows.push([label(next.text, true)], [back('Hang up')]);
    } else if (next.step === 'pick') {
      const go = (): void => this.act.confirm();
      rows.push([label('Choose your guest')]);
      rows.push([button('‹', () => this.act.turn(-1), 'brass', 0.1), { look: 'enamel', text: next.name, w: 0.38, h: 0.12 }, button('›', () => this.act.turn(1), 'brass', 0.1)]);
      rows.push([button(next.go, go, 'main')], [back()]);
      this.primary = go;
    } else {
      const go = (): void => this.act.copyLink();
      rows.push([label('Your room is open')], [{ look: 'enamel', text: next.code, w: 0.5, h: 0.12 }]);
      rows.push([button('Copy invite link', go, 'main')], [{ look: 'paper', text: next.link.replace(/^https?:\/\//, ''), w: 0.6, h: 0.07 }], [back()]);
      this.primary = go;
    }
    // The rows, each centred across the face, and the whole of them centred up and down it.
    const tall = rows.reduce((n, row) => n + Math.max(...row.map((s) => s.h)), 0) + 0.024 * (rows.length - 1);
    let y = tall / 2;
    for (const row of rows) {
      const h = Math.max(...row.map((s) => s.h)), gap = 0.016;
      const width = row.reduce((n, s) => n + s.w, 0) + gap * (row.length - 1);
      let x = -width / 2;
      y -= h / 2;
      for (const spec of row) {
        const p = this.make(spec);
        p.mesh.position.set(x + spec.w / 2, y, 0.004);
        x += spec.w + gap;
        this.plates.push(p);
        if (spec.run) this.choices.push(p);
      }
      y -= h / 2 + 0.024;
    }
    this.noteAt = y - 0.02;
    if (this.focus >= this.choices.length) this.focus = -1;
    this.layNote();
  }

  private noteAt = 1.2;

  private layNote(): void {
    if (this.note) { this.drop(this.note); this.note = null; }
    if (!this.noteText) return;
    const lines = wrap(this.noteText, 34);
    this.note = this.make({ look: 'paper', text: lines.join('\n'), w: 0.56, h: 0.05 + lines.length * 0.045 });
    this.note.mesh.position.set(0.02, this.noteAt - this.note.spec.h / 2, 0.002);
    this.note.mesh.rotation.z = -0.025;
  }

  private make(spec: PlateSpec): Plate {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(spec.w * DENSITY);
    canvas.height = Math.round(spec.h * DENSITY);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    const paper = spec.look === 'paper';
    const face = new MeshStandardMaterial({
      map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 0.06,
      metalness: paper ? 0 : spec.look === 'enamel' ? 0.2 : 0.55, roughness: paper ? 0.95 : 0.38, envMapIntensity: paper ? 0.3 : 2,
    });
    const edge = paper ? PAPER_EDGE : EDGE;
    const mesh = new Mesh(new BoxGeometry(spec.w, spec.h, paper ? 0.002 : 0.006), [edge, edge, edge, edge, face, edge]);
    mesh.castShadow = !paper;
    mesh.receiveShadow = true;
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
