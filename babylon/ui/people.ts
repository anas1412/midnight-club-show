// src/ui/people.ts in Babylon GUI: who is in the room, a card on the pause screen beside the Sound
// and picture card. Every other person has their own mute button and volume slider; they change
// what you hear and nobody else. The host sees a button on each other row that hands the room over.
// The look is src/ui/hud.css's .people, .people-row, .people-name, .sound-mute, .sound-slider,
// .sound-value and .people-give.
import type { AbstractEngine, Observer } from '@babylonjs/core';
import { Button, Control, Rectangle, Slider, StackPanel, TextBlock, type Container, type Image } from '@babylonjs/gui';
import { AMBER, BRASS, icon, iconUrl, PAPER, SERIF, text, textWidth, type Metrics } from './style';

export interface Person {
  /** Which guest of the cast they play. */
  i: number;
  name: string;
  host: boolean;
  you: boolean;
  volume: number;
  muted: boolean;
}

interface Row {
  i: number;
  panel: StackPanel;
  name: TextBlock;
  mute?: Button;
  muteIcon?: Image;
  slider?: Slider;
  value?: TextBlock;
  give?: Button;
  giveLine?: Rectangle;
  giveText?: TextBlock;
  muted: boolean;
}

export class People {
  /** .people.paused-card */
  private card = new Rectangle('people');
  private stack = new StackPanel('people-stack');
  private title: TextBlock;
  private rows: Row[] = [];
  private resized: Observer<AbstractEngine>;

  /**
   * `parent`: the pause screen's row of cards. `change`: one person's voice, for this listener only.
   * `give`: hand the room to that person (the host only).
   */
  constructor(private parent: Container, private m: Metrics, private engine: AbstractEngine, private change: (i: number, volume: number, muted: boolean) => void, private give: (i: number) => void) {
    // .paused-card: background #120d0ae0, border 1px #c9a24b40, shadow 0 10px 30px #0008.
    this.card.background = '#120d0ae0';
    this.card.color = '#c9a24b40';
    this.card.thickness = 1;
    this.card.shadowColor = '#00000088';
    // A click on the card is not a click to carry on: it stops here (see Hud's paused screen).
    this.card.isPointerBlocker = true;
    this.card.hoverCursor = '';
    this.card.adaptWidthToChildren = true;
    this.card.adaptHeightToChildren = true;
    this.card.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.card.isVisible = false;
    this.stack.isVertical = true;
    this.stack.adaptWidthToChildren = true;
    this.card.addControl(this.stack);
    // .people-title: italic, amber, 1.15em.
    this.title = text('In the room', AMBER);
    this.title.fontStyle = 'italic';
    this.title.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.stack.addControl(this.title);
    parent.addControl(this.card);
    this.resized = engine.onResizeObservable.add(() => this.layout());
  }

  /** `hosting`: this browser hosts the room, so each other person gets a button that hands it to them. */
  show(list: Person[], hosting = false): void {
    for (const r of this.rows) { this.stack.removeControl(r.panel); r.panel.dispose(); }
    this.rows = [];
    // .people:empty: alone, there is nobody to list.
    this.card.isVisible = list.length >= 2;
    if (list.length < 2) return;
    for (const p of list) this.rows.push(this.row(p, hosting));
    this.layout();
  }

  /** Lights up whoever is speaking (.people-row.speaking .people-name). */
  speaking(i: number, on: boolean): void {
    const r = this.rows.find((x) => x.i === i);
    if (!r) return;
    const c = on ? AMBER : PAPER;
    if (r.name.color !== c) r.name.color = c;
  }

  dispose(): void {
    this.engine.onResizeObservable.remove(this.resized);
    this.parent.removeControl(this.card);
    this.card.dispose();
  }

  private row(p: Person, hosting: boolean): Row {
    const panel = new StackPanel(`people-row:${p.i}`);
    panel.isVertical = false;
    panel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    // .people-name: uppercase paper, no wrapping.
    const name = text((p.name + (p.you ? ' (you)' : '') + (p.host ? ' · host' : '')).toUpperCase(), PAPER);
    name.resizeToFit = false;
    name.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    panel.addControl(name);
    this.stack.addControl(panel);
    const r: Row = { i: p.i, panel, name, muted: p.muted };
    if (p.you) return r;

    // .sound-mute: a round button, its speaker in brass, amber on hover.
    const mute = new Button(`people-mute:${p.i}`);
    mute.thickness = 1;
    mute.color = '#c9a24b66';
    const muteIcon = icon(p.muted ? 'muted' : 'sound', BRASS);
    mute.addControl(muteIcon);
    plain(mute, () => this.paintMute(r, true), () => this.paintMute(r, false));
    // .sound-slider, accent brass; 0 to 100 in steps of 5.
    const slider = new Slider(`people-volume:${p.i}`);
    slider.minimum = 0; slider.maximum = 100; slider.step = 5;
    slider.value = Math.round(p.volume * 100);
    slider.color = BRASS;
    slider.thumbColor = BRASS;
    slider.background = '#efefef';
    slider.borderColor = '#767676';
    slider.isThumbCircle = true;
    slider.isPointerBlocker = true;
    // .sound-value: uppercase paper, left aligned.
    const value = text('', PAPER);
    value.resizeToFit = false;
    value.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    Object.assign(r, { mute, muteIcon, slider, value });
    mute.onPointerClickObservable.add(() => { r.muted = !r.muted; this.paint(r); this.change(p.i, slider.value / 100, r.muted); });
    slider.onValueChangedObservable.add((v) => {
      // Moving the slider unmutes, as the game's does.
      r.muted = false;
      this.paint(r);
      this.change(p.i, v / 100, false);
    });
    panel.addControl(mute);
    panel.addControl(slider);
    panel.addControl(value);
    this.paint(r);
    if (hosting) {
      // .menu-button.people-give: brass capitals, a line under them in amber on hover.
      const give = new Button(`people-give:${p.i}`);
      give.thickness = 0;
      const giveText = text('MAKE HOST', BRASS);
      giveText.fontFamily = SERIF;
      give.addControl(giveText);
      const giveLine = new Rectangle(`people-give-line:${p.i}`);
      giveLine.thickness = 0;
      giveLine.background = '#00000000';
      giveLine.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
      give.addControl(giveLine);
      plain(give, () => { giveText.color = AMBER; giveLine.background = AMBER; }, () => { giveText.color = BRASS; giveLine.background = '#00000000'; });
      give.onPointerClickObservable.add(() => this.give(p.i));
      panel.addControl(give);
      Object.assign(r, { give, giveText, giveLine });
    }
    return r;
  }

  /** The mute button's icon, the slider's dimming and the value, for the row's state. */
  private paint(r: Row): void {
    if (!r.slider || !r.value) return;
    r.value.text = r.muted ? 'MUTED' : `${r.slider.value}%`;
    // .is-muted .sound-slider { opacity: .45 }
    r.slider.alpha = r.muted ? 0.45 : 1;
    this.paintMute(r, false);
  }

  private paintMute(r: Row, hover: boolean): void {
    if (!r.mute || !r.muteIcon) return;
    r.mute.color = hover ? AMBER : '#c9a24b66';
    r.muteIcon.source = iconUrl(r.muted ? 'muted' : 'sound', hover ? AMBER : BRASS);
  }

  /** Sizes the card for the window, as the Hud sizes the pause screen (its .paused font). */
  private layout(): void {
    if (!this.rows.length) return;
    const m = this.m;
    m.measure();
    // .paused: font clamp(12px, min(1.05vw, 1.9vh), 17px).
    const f = m.clamp(12, Math.min(m.vw(1.05), m.vh(1.9)), 17);
    // .paused-card: padding 1.3em 1.6em, radius .7em, shadow 0 10px 30px.
    this.card.cornerRadius = f * 0.7;
    this.card.shadowBlur = m.px(30); this.card.shadowOffsetY = m.px(10);
    this.stack.paddingLeftInPixels = this.stack.paddingRightInPixels = f * 1.6;
    this.stack.paddingTopInPixels = this.stack.paddingBottomInPixels = f * 1.3;
    // .people: row-gap .6em; the title's margin-bottom .2em on top of that.
    this.stack.spacing = f * 0.6;
    this.title.fontSize = f * 1.15;
    this.title.paddingBottomInPixels = f * 0.2;
    // The grid's columns: the widest name and 1em after it, then mute, slider 8em, value 4em, give;
    // .9em between columns.
    const nameFont = `400 ${f}px ${SERIF}`;
    const nameWidth = Math.max(...this.rows.map((r) => textWidth(nameFont, r.name.text))) + f;
    const mute = f * 2.4, give = f * 0.9;
    const height = mute;
    for (const r of this.rows) {
      r.panel.spacing = f * 0.9;
      r.panel.heightInPixels = height;
      r.name.fontSize = f;
      r.name.widthInPixels = nameWidth;
      r.name.heightInPixels = height;
      if (r.mute && r.muteIcon) {
        r.mute.widthInPixels = r.mute.heightInPixels = mute;
        r.mute.cornerRadius = mute / 2;
        r.muteIcon.widthInPixels = r.muteIcon.heightInPixels = f * 1.25;
      }
      if (r.slider) {
        r.slider.widthInPixels = f * 8;
        r.slider.heightInPixels = m.px(16);
        r.slider.thumbWidth = m.px(16);
        r.slider.barOffset = m.px(5);
      }
      if (r.value) { r.value.fontSize = f; r.value.widthInPixels = f * 4; r.value.heightInPixels = height; }
      if (r.give && r.giveText && r.giveLine) {
        r.giveText.fontSize = give;
        // .menu-button: padding .25em 0, a 1px line under it.
        r.give.widthInPixels = textWidth(`400 ${give}px ${SERIF}`, r.giveText.text);
        r.give.heightInPixels = give * 1.6;
        r.giveLine.heightInPixels = m.px(1);
      }
    }
  }
}

/** A button with the CSS's own hover (colour), not the GUI's default hover and press animations. */
function plain(b: Button, enter: () => void, out: () => void): void {
  b.pointerEnterAnimation = enter;
  b.pointerOutAnimation = out;
  b.pointerDownAnimation = () => {};
  b.pointerUpAnimation = () => {};
  b.hoverCursor = 'pointer';
}
