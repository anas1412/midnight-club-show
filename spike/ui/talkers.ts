// src/ui/talkers.ts in Babylon GUI: who is talking, listed bottom left above the chat, and marked
// with a speaker over each talker's head. The mark follows the head through the GUI's own
// linkWithMesh: the fullscreen texture projects each linked node every frame (scene.getTransformMatrix(),
// the active camera) and hides it when the point is behind the camera.
import type { TransformNode } from '@babylonjs/core';
import { Control, Ellipse, Image, Rectangle, StackPanel, TextBlock, type AdvancedDynamicTexture } from '@babylonjs/gui';
import type { Hud } from './hud';
import { AMBER, icon, PAPER, SERIF } from './style';

/** Loudness above which someone counts as talking. */
const LOUD = 0.15;
/** How long someone still counts as talking after they fall quiet: words have gaps, the marks should not blink. */
const HOLD = 450;

/**
 * One person's voice this frame. `head` is a node at the top of their head (hat, ears and horns
 * included), whose world matrix is current; null for the player themself: no mark over their own head.
 */
export interface Voiced { i: number; name: string; level: number; head: TransformNode | null; visible: boolean }

interface Ring { e: Ellipse; alpha: number; size: number }
interface Mark { mark: Rectangle; aura: Ring[]; row: Rectangle; rowRow: StackPanel; rowIcon: Image; rowText: TextBlock; until: number; head: TransformNode | null; sizedAt: number; markAt: number }

export class Talkers {
  private list = new StackPanel('talkers');
  private marks = new Map<number, Mark>();
  private time = 0;

  constructor(private hud: Hud, private adt: AdvancedDynamicTexture) {
    // .talkers: a column at the top of the bottom-left corner, gap .3em, rows to the left.
    this.list.isVertical = true;
    this.list.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.list.adaptWidthToChildren = true;
    hud.corner.addControl(this.list);
  }

  update(voices: Voiced[], now: number, dt: number): void {
    this.time += dt;
    const here = new Set<number>();
    this.list.isVisible = this.hud.talkersShown;
    for (const v of voices) {
      here.add(v.i);
      const m = this.marks.get(v.i) ?? this.make(v);
      if (v.level > LOUD) m.until = now + HOLD;
      const talking = now < m.until;
      const name = v.name.toUpperCase();
      if (m.rowText.text !== name) m.rowText.text = name;
      m.row.isVisible = talking;
      this.place(m, v, talking);
    }
    for (const [i, m] of this.marks) if (!here.has(i)) this.drop(i, m);
    this.layout();
  }

  private make(v: Voiced): Mark {
    // .talker: a pill with a speaker and the name.
    const row = new Rectangle(`talker-${v.i}`);
    row.background = '#120d0acc';
    row.color = '#c9a24b66';
    row.thickness = 1;
    row.adaptWidthToChildren = true;
    row.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    const rowRow = new StackPanel();
    rowRow.isVertical = false;
    const rowIcon = icon('sound', AMBER);
    const rowText = new TextBlock(undefined, '');
    rowText.resizeToFit = true;
    rowText.color = PAPER;
    rowText.fontFamily = SERIF;
    rowText.fontWeight = '700';
    rowRow.addControl(rowIcon);
    rowRow.addControl(rowText);
    row.addControl(rowRow);
    row.isVisible = false;
    // Kept in seat order, so the list does not reshuffle as people take turns.
    const order = [...this.marks.keys(), v.i].sort((a, b) => a - b);
    const rows = order.map((i) => (i === v.i ? row : this.marks.get(i)!.row));
    for (const r of rows) this.list.removeControl(r);
    for (const r of rows) this.list.addControl(r);
    // .talk-mark: a speaker in a pulsing aura, on the top of the head.
    const mark = new Rectangle(`talk-mark-${v.i}`);
    mark.thickness = 0;
    mark.clipChildren = false;
    mark.isHitTestVisible = false;
    mark.isVisible = false;
    // The aura is a radial gradient from #ffc96a99 to nothing (.talk-mark::before). A GUI gradient is
    // placed in the texture's coordinates and the mark moves every frame, so it is drawn as rings of
    // the gradient's colours instead: wide and faint outside, small and strong inside.
    const rings: [string, number, number][] = [['#c9a24b', 0.12, 1], ['#e0a03d', 0.33, 0.7], ['#ffc96a', 0.6, 0.35]];
    const aura = rings.map(([color, alpha, size]): Ring => {
      const e = new Ellipse();
      e.thickness = 0;
      e.background = color;
      e.alpha = alpha;
      e.isHitTestVisible = false;
      mark.addControl(e);
      return { e, alpha, size };
    });
    const speaker = icon('sound', '#ffe3a8');
    speaker.shadowColor = '#ffb84d';
    speaker.isHitTestVisible = false;
    mark.addControl(speaker);
    this.adt.addControl(mark);
    mark.linkWithMesh(v.head);
    const m: Mark = { mark, aura, row, rowRow, rowIcon, rowText, until: 0, head: v.head, sizedAt: 0, markAt: 0 };
    this.marks.set(v.i, m);
    return m;
  }

  private drop(i: number, m: Mark): void {
    m.mark.linkWithMesh(null);
    this.adt.removeControl(m.mark);
    m.mark.dispose();
    this.list.removeControl(m.row);
    m.row.dispose();
    this.marks.delete(i);
  }

  /** The mark sits on the top of the head and follows it. */
  private place(m: Mark, v: Voiced, talking: boolean): void {
    if (m.head !== v.head) { m.head = v.head; m.mark.linkWithMesh(v.head); }
    const show = talking && !!v.head && v.visible && this.hud.marksShown;
    m.mark.isVisible = show;
    if (!show || !v.head) return;
    // The linked node's world matrix is read as it stands: brought up to date here, after the
    // caller has posed the head for this frame.
    v.head.computeWorldMatrix(true);
    // @keyframes aura: scale .8 to 1.15 and back, opacity .65 to 1, over 1.1 s.
    const t = 0.5 - 0.5 * Math.cos((this.time * 2 * Math.PI) / 1.1);
    const scale = 0.8 + 0.35 * t, alpha = 0.65 + 0.35 * t;
    for (const r of m.aura) { r.e.scaleX = r.e.scaleY = scale; r.e.alpha = r.alpha * alpha; }
  }

  /** Sizes the list and the marks for the corner's font size. */
  private layout(): void {
    const f = this.hud.cornerSize, s = this.hud.markSize;
    this.list.spacing = f * 0.3;
    for (const m of this.marks.values()) {
      // .talker: padding .2em .8em .2em .55em, gap .5em, font 700 .82em; its icon 1.1em.
      const tf = f * 0.82;
      if (m.sizedAt !== tf) {
        m.sizedAt = tf;
        m.rowText.fontSize = tf;
        m.rowIcon.widthInPixels = m.rowIcon.heightInPixels = tf * 1.1 * 1.25;
        m.rowRow.spacing = tf * 0.5;
        m.rowRow.heightInPixels = tf * 1.6;
        m.rowRow.paddingLeftInPixels = tf * 0.55;
        m.rowRow.paddingRightInPixels = tf * 0.8;
        m.row.heightInPixels = tf * 2;
        m.row.cornerRadius = tf;
        m.rowRow.adaptWidthToChildren = true;
      }
      // .talk-mark: 1em, translate(-50%, -80%): its middle .3em above the point. The aura reaches .6em beyond it.
      const box = s * 2.2;
      if (m.markAt !== box) {
        m.markAt = box;
        m.mark.widthInPixels = m.mark.heightInPixels = box;
        m.mark.linkOffsetYInPixels = -0.3 * s;
        const speaker = m.mark.children[m.mark.children.length - 1];
        speaker.widthInPixels = speaker.heightInPixels = s;
        speaker.shadowBlur = s * 0.15;
        for (const r of m.aura) r.e.widthInPixels = r.e.heightInPixels = box * r.size;
      }
    }
  }
}
