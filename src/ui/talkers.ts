import { Vector3, type Camera } from 'three';
import type { Character } from '../characters/character';
import { icon } from './icons';

/** Loudness above which someone counts as talking. */
const LOUD = 0.15;
/** How long someone still counts as talking after they fall quiet: words have gaps, the marks should not blink. */
const HOLD = 450;

/** One person's voice this frame. `character` is null for the player themself: no mark over their own head. */
export interface Voiced { i: number; name: string; level: number; character: Character | null; visible: boolean }

interface Mark { el: HTMLElement; row: HTMLElement; until: number }

const at = new Vector3();

/**
 * Who is talking: listed bottom left, above the chat, and marked with a microphone over each
 * talker's head, wherever they are in view.
 */
export class Talkers {
  private list: HTMLElement;
  private marks = new Map<number, Mark>();

  constructor(corner: HTMLElement, private overlay: HTMLElement) {
    this.list = document.createElement('div');
    this.list.className = 'talkers';
    corner.prepend(this.list);
  }

  update(voices: Voiced[], camera: Camera, now: number): void {
    const here = new Set<number>();
    for (const v of voices) {
      here.add(v.i);
      let m = this.marks.get(v.i);
      if (!m) m = this.make(v);
      if (v.level > LOUD) m.until = now + HOLD;
      const talking = now < m.until;
      m.row.lastChild!.textContent = v.name;
      m.row.classList.toggle('on', talking);
      this.place(m, v, talking, camera);
    }
    for (const [i, m] of this.marks) if (!here.has(i)) { m.el.remove(); m.row.remove(); this.marks.delete(i); }
  }

  private make(v: Voiced): Mark {
    const row = document.createElement('div');
    row.className = 'talker';
    row.append(icon('mic'), document.createElement('span'));
    // Kept in seat order, so the list does not reshuffle as people take turns.
    const after = [...this.marks.entries()].filter(([j]) => j > v.i).sort(([a], [b]) => a - b)[0];
    this.list.insertBefore(row, after ? after[1].row : null);
    const el = document.createElement('div');
    el.className = 'talk-mark';
    el.append(icon('mic'));
    this.overlay.appendChild(el);
    const m: Mark = { el, row, until: 0 };
    this.marks.set(v.i, m);
    return m;
  }

  /** The mark sits a hand above the top of the head, hat and horns included, and follows it. */
  private place(m: Mark, v: Voiced, talking: boolean, camera: Camera): void {
    const c = v.character;
    if (!talking || !c || !v.visible) { m.el.classList.remove('on'); return; }
    c.rig.bone('head').getWorldPosition(at);
    at.y += c.crown + 0.12;
    at.project(camera);
    if (at.z > 1 || Math.abs(at.x) > 1.2 || Math.abs(at.y) > 1.2) { m.el.classList.remove('on'); return; }
    m.el.style.transform = `translate(${((at.x + 1) / 2) * innerWidth}px, ${((1 - at.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
    m.el.classList.add('on');
  }
}
