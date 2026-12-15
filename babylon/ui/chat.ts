// src/ui/chat.ts in Babylon GUI: a shared room's text chat, bottom left under the talkers. A few
// recent lines that fade after a while, and a line to type in (a GUI InputText). The look is
// src/ui/hud.css's .chat, .chat-line, .chat-notice and .chat-field.
//
// Typing, from the Babylon 9.40.0 GUI sources: while the InputText has the focus, the fullscreen
// texture takes every key on scene.onPreKeyboardObservable and marks it skipOnKeyboardObservable, so
// the scene's keyboard observers (walking, the legend's keys, the props) hear nothing until it lets
// go. Enter makes the field let go of the focus (InputText.processKey) before it tells
// onEnterPressedObservable; a click anywhere else lets go too, without Enter.
import { Control, InputText, Rectangle, StackPanel } from '@babylonjs/gui';
import type { ICanvasRenderingContext } from '@babylonjs/core';
import { tidy } from '../../src/ui/chat';
import type { Hud } from './hud';
import { AMBER, BRASS, PAPER, SERIF, textWidth, type Metrics } from './style';

/** src/ui/chat.ts: at most this many characters, this many lines kept, each lit this many seconds before it fades. */
const LIMIT = 200, KEEP = 7, LINGER = 14;
/** .chat-line: opacity transition 1.5 s; .chat: opacity transition .4 s. */
const LINE_FADE = 1.5, CHAT_FADE = 0.4;
/** Line height of the chat's text, in ems (the browser's `normal` for Georgia). */
const LEADING = 1.15;

interface Run { text: string; x: number; font: string; color: string }

/**
 * One line of chat: the speaker's name in bold brass, then what they said, wrapped to the corner's
 * width (overflow-wrap: anywhere). A GUI TextBlock draws one font and one colour, so the line is a
 * control of its own that lays out both runs and draws them itself.
 */
class ChatLine extends Control {
  private rows: Run[][] = [];
  private size = 0;
  private wide = 0;
  private shadow = { blur: 0, y: 0 };
  /** Seconds since it was said. */
  age = 0;
  /** Its own opacity, before the chat's. */
  own = 1;

  constructor(private who: string, private said: string) {
    super('chat-line');
    this.isHitTestVisible = false;
    this.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  }

  /** Wraps the line to `width` texture pixels at font size `size`; `u` is texture pixels per CSS pixel. */
  layout(width: number, size: number, u: number): void {
    if (width === this.wide && size === this.size) return;
    this.wide = width; this.size = size;
    this.shadow = { blur: 6 * u, y: 1 * u };
    // .chat-line b: 700, brass. A notice (no name) is italic amber (.chat-notice).
    const bold = `700 ${size}px ${SERIF}`, plain = `${this.who ? '' : 'italic '}400 ${size}px ${SERIF}`;
    const color = this.who ? PAPER : AMBER;
    const words: { text: string; font: string; color: string }[] = [];
    if (this.who) words.push({ text: this.who, font: bold, color: BRASS });
    for (const w of this.said.split(' ')) if (w) words.push({ text: w, font: plain, color });
    const space = textWidth(plain, ' ');
    const rows: Run[][] = [[]];
    let x = 0;
    for (const word of words) {
      let rest = word.text;
      while (rest) {
        const row = rows[rows.length - 1];
        const gap = row.length ? space : 0;
        const w = textWidth(word.font, rest);
        if (x + gap + w <= width) { row.push({ text: rest, x: x + gap, font: word.font, color: word.color }); x += gap + w; break; }
        if (row.length) { rows.push([]); x = 0; continue; }
        // Longer than a whole line: broken anywhere (overflow-wrap: anywhere), as much as fits.
        let n = rest.length - 1;
        while (n > 1 && textWidth(word.font, rest.slice(0, n)) > width) n--;
        row.push({ text: rest.slice(0, n), x: 0, font: word.font, color: word.color });
        rest = rest.slice(n);
        rows.push([]); x = 0;
      }
    }
    if (!rows[rows.length - 1].length) rows.pop();
    this.rows = rows;
    // .chat-line: margin-top .25em.
    this.widthInPixels = width;
    this.heightInPixels = size * (0.25 + LEADING * Math.max(1, rows.length));
  }

  protected override _getTypeName(): string { return 'ChatLine'; }

  override _draw(context: ICanvasRenderingContext): void {
    context.save();
    this._applyStates(context);
    // text-shadow: 0 1px 6px #000 (the CSS's second, tighter shadow is left out, as the HUD's are).
    context.shadowColor = '#000';
    context.shadowBlur = this.shadow.blur;
    context.shadowOffsetX = 0;
    context.shadowOffsetY = this.shadow.y;
    const line = this.size * LEADING, top = this._currentMeasure.top + this.size * 0.25, left = this._currentMeasure.left;
    this.rows.forEach((row, i) => {
      for (const run of row) {
        context.font = run.font;
        context.fillStyle = run.color;
        // Each row's text sits in the middle of its line, on its font's own baseline (as TextBlock places it).
        const font = Control._GetFontOffset(run.font, this._host.getScene()?.getEngine());
        context.fillText(run.text, left + run.x, top + line * i + (line - font.height) / 2 + font.ascent);
      }
    });
    context.restore();
  }
}

/**
 * Text chat for a shared room: a few recent lines in the corner that fade after a while, and a line
 * to type in. Text is always drawn as text, never read as markup.
 */
export class Chat {
  private root = new StackPanel('chat');
  private log = new StackPanel('chat-log');
  private field = new Rectangle('chat-field');
  private bar = new Rectangle('chat-field-bar');
  private input = new InputText('chat-input');
  private lines: ChatLine[] = [];
  private open_ = false;
  private online = false;
  private alpha = 0;
  private laid = { width: 0, size: 0 };

  /**
   * `send`: what was typed, tidied, when Enter is pressed. `typing`: told when the field opens, and
   * when it lets go, however (Enter, Escape, a click elsewhere): the keys are the game's again then.
   * The canvas keeps the page's focus throughout (the field is drawn in the GUI), so nothing needs it back.
   */
  constructor(private hud: Hud, private m: Metrics, private send: (text: string) => void, private typing?: (on: boolean) => void) {
    // .chat: in the bottom-left corner, under the talkers.
    this.root.isVertical = true;
    this.root.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.root.isVisible = false;
    this.log.isVertical = true;
    this.log.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.root.addControl(this.log);
    // .chat-field: background #000a, no border but a 2px brass one along the bottom, padding .35em .5em.
    this.field.thickness = 0;
    this.field.background = '#000000aa';
    this.field.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.field.isVisible = false;
    this.bar.thickness = 0;
    this.bar.background = BRASS;
    this.bar.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    this.input.thickness = 0;
    this.input.background = '#00000000';
    this.input.focusedBackground = '#00000000';
    this.input.color = PAPER;
    this.input.fontFamily = SERIF;
    this.input.placeholderText = 'Say something';
    // The browser's own placeholder grey, on the paper colour.
    this.input.placeholderColor = '#ede0c480';
    this.input.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.input.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.field.addControl(this.input);
    this.field.addControl(this.bar);
    this.root.addControl(this.field);
    hud.corner.addControl(this.root);

    // maxlength: a key that would go past the limit is not added.
    this.input.onBeforeKeyAddObservable.add(() => { this.input.addKey = this.input.text.length < LIMIT; });
    // Any way the field lets go closes it; Enter lets go first and says so after, with the text still in it.
    this.input.onBlurObservable.add(() => this.close());
    this.input.onEnterPressedObservable.add(() => {
      const text = tidy(this.input.text);
      this.input.text = '';
      if (text) this.send(text);
    });
    this.input.onKeyboardEventProcessedObservable.add((e) => {
      if (e.code !== 'Escape') return;
      this.input.text = '';
      this.input.blur();
    });
  }

  get isTyping(): boolean {
    return this.open_;
  }

  /** Opens the line to type in, empty, with the keys going to it. */
  open(): void {
    if (this.open_) return;
    this.open_ = true;
    this.input.text = '';
    this.field.isVisible = true;
    this.input.focus();
    this.typing?.(true);
  }

  close(): void {
    if (!this.open_) return;
    this.open_ = false;
    this.field.isVisible = false;
    if (this.hud.adt.focusedControl === this.input) this.input.blur();
    this.typing?.(false);
  }

  /** In a shared room the chat shows; out of one it fades and the line to type in closes. */
  setOnline(online: boolean): void {
    this.online = online;
    if (!online) this.close();
  }

  /** Adds a line. `who` is the guest's name; an empty name makes it a notice. */
  add(who: string, text: string): void {
    const line = new ChatLine(who, text);
    this.lines.push(line);
    this.log.addControl(line);
    while (this.lines.length > KEEP) { const old = this.lines.shift()!; this.log.removeControl(old); old.dispose(); }
    if (this.laid.width) line.layout(this.laid.width, this.laid.size, this.m.u);
  }

  /** Once a frame: follows the corner's size, and fades the lines and the chat. */
  update(dt: number): void {
    const width = this.hud.corner.widthInPixels, size = this.hud.cornerSize;
    if (width !== this.laid.width || size !== this.laid.size) this.layout(width, size);
    // .hud.online[data-state='room'|'paused'] .chat { opacity: 1 }
    const state = this.hud.current;
    const shown = this.online && (state === 'room' || state === 'paused');
    this.alpha = ease(this.alpha, shown ? 1 : 0, dt / CHAT_FADE);
    this.root.isVisible = this.alpha > 0;
    for (const line of this.lines) {
      line.age += dt;
      // .chat-line.old fades out; while typing (.chat.typing) the old lines come back at .75.
      line.own = ease(line.own, line.age < LINGER ? 1 : this.open_ ? 0.75 : 0, dt / LINE_FADE);
      line.alpha = line.own * this.alpha;
    }
    this.field.alpha = this.alpha;
  }

  private layout(width: number, size: number): void {
    this.laid = { width, size };
    this.m.measure();
    for (const line of this.lines) line.layout(width, size, this.m.u);
    // .chat-field: margin-top .5em, padding .35em .5em, 2px brass along the bottom, font inherited.
    const border = this.m.px(2), height = size * (LEADING + 0.7);
    this.field.widthInPixels = width;
    this.field.heightInPixels = height + border;
    this.root.spacing = size * 0.5;
    this.bar.heightInPixels = border;
    this.input.fontSize = size;
    this.input.widthInPixels = width;
    this.input.heightInPixels = height;
    this.input.maxWidth = `${width}px`;
    this.input.margin = `${size * 0.5}px`;
  }
}

/** Moves `value` toward `goal` by at most `step` (a CSS opacity transition, linear). */
function ease(value: number, goal: number, step: number): number {
  return goal > value ? Math.min(goal, value + step) : Math.max(goal, value - step);
}
