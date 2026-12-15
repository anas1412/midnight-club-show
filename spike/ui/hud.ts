// src/ui/hud.ts in Babylon GUI: the same corners, the same jobs, the same look (src/ui/hud.css),
// drawn into one fullscreen AdvancedDynamicTexture instead of the DOM.
//
// Left for phase 3 (network features the spike does not have): the chat (src/ui/chat.ts), the list
// of people on the pause screen (src/ui/people.ts) and the invite and leave buttons that only a
// shared room or the street offers. Their place in the layout is kept: `corner` is where the chat
// mounts, and the pause screen's row of cards is where the people card goes.
import type { Vector3 } from '@babylonjs/core';
import { Matrix } from '@babylonjs/core';
import { AdvancedDynamicTexture, Button, Container, Control, Image, RadialGradient, Rectangle, Slider, StackPanel, TextBlock } from '@babylonjs/gui';
import type { Action, Bindings } from '../../src/core/bindings';
import { labelFor, type Layout } from '../../src/core/keyboard-layout';
import type { QualityLevel } from '../../src/core/settings';
import { AMBER, BRASS, GREEN, icon, iconUrl, keycap, LIVE, MONO, PAPER, SERIF, sizeKeycap, text, textWidth, type IconName, type Keycap, type Metrics } from './style';

/** The prompt's point is already in world space: projected with no model transform. Never changed. */
const IDENTITY = Matrix.Identity();

/** A control's shadow, as CSS text-shadow or drop-shadow(0 offsetY blur color). */
function shade(c: Control, blur: number, offsetY: number, color: string): void {
  c.shadowColor = color; c.shadowBlur = blur; c.shadowOffsetX = 0; c.shadowOffsetY = offsetY;
}

/** An opacity that eases toward where it should be, as the CSS transitions do. Hidden at 0: it then takes no room and no clicks. */
class Fade {
  on = false;
  constructor(readonly control: Control, private seconds: number, private max = 1) {
    control.alpha = 0;
    control.isVisible = false;
  }
  setMax(max: number): void { this.max = max; }
  step(dt: number): void {
    const goal = this.on ? this.max : 0, a = this.control.alpha;
    if (a === goal) return;
    const d = (dt / this.seconds) * Math.max(this.max, 0.01);
    this.control.alpha = goal > a ? Math.min(goal, a + d) : Math.max(goal, a - d);
    this.control.isVisible = this.control.alpha > 0;
  }
}

interface Item { row: StackPanel; label: TextBlock; icon: Image; name: IconName; key: Keycap; slot: Container; off: boolean; lit: boolean; live: boolean; available: boolean }

export interface HudCallbacks {
  /** The film's sound: volume 0..1 and muted. */
  onSound: (volume: number, muted: boolean) => void;
  /** Picture quality. `null`: the build cannot change it, and the choices are shown but cannot be pressed. */
  onQuality: ((level: QualityLevel) => void) | null;
  /** A line under the sound row saying what the setting does here (the spike: that nothing plays). '' for none. */
  soundNote: string;
  /** A line under the picture choices when they cannot be pressed. */
  qualityNote: string;
}

/**
 * Everything drawn over the game. Each corner of the room view has one job:
 *   top left      where you are: the frame counter, the room, who is in it
 *   top centre    what just happened: short notices that fade
 *   bottom left   talk: who is talking (and, in phase 3, the chat)
 *   bottom right  what you can press: the key legend, grouped by purpose
 *   bottom centre what to do now: first-steps hints, and the chooser at the mirror or television
 * The middle is kept clear. A prompt for the thing in front of you floats over that thing.
 * Key labels follow the player's keyboard layout.
 */
export class Hud {
  private state: 'title' | 'room' | 'paused' | 'theatre' = 'title';
  private flags = { taught: false, watching: false, dressing: false, using: false, online: false, hosting: false, promptOn: false, toastOn: false, netOn: false };
  private keyEls: { key: Keycap; action: Action }[] = [];
  private items: Item[] = [];
  private groups: { panel: StackPanel; items: Item[] }[] = [];
  private layout: Layout = 'qwerty';
  private time = 0;
  private toastLeft = 0;
  private isMuted = false;
  private setting = false;
  private promptAt: Vector3 | null = null;

  private legend = new StackPanel('legend');
  private hints = new StackPanel('hints');
  private moveKeys: Keycap[] = [];
  private lookItem: StackPanel;
  private paused = new Rectangle('paused');
  private pausedPage = new StackPanel('paused-page');
  private pausedTitle: TextBlock;
  private pausedIcon: Image;
  private pausedHead = new StackPanel('paused-head');
  private pausedTitleRow = new StackPanel('paused-title');
  private pausedSmall: TextBlock;
  private pausedCards = new StackPanel('paused-cards');
  private card = new Rectangle('paused-card');
  private cardStack = new StackPanel('paused-card-stack');
  private cardTitle: TextBlock;
  private soundRow = new StackPanel('sound');
  private soundWhat: TextBlock;
  private muteButton: Button;
  private muteIcon: Image;
  private slider = new Slider('volume');
  private soundLabel: TextBlock;
  private soundNote: TextBlock;
  private pictureRow = new StackPanel('picture');
  private pictureWhat: TextBlock;
  private pictureChoices: { button: Button; level: QualityLevel; on: boolean }[] = [];
  private pictureNote: TextBlock;
  private prompt = new StackPanel('prompt');
  private promptKey: Keycap;
  private promptText: TextBlock;
  private dress = new StackPanel('dress');
  private dressLabel: TextBlock;
  private dressRow = new StackPanel('dress-row');
  private dressLeft: Keycap;
  private dressName: TextBlock;
  private dressRight: Keycap;
  private dressKeys = new StackPanel('dress-keys');
  private dressConfirmKey: Keycap;
  private dressConfirm: TextBlock;
  private dressBack: Keycap;
  private dressLeave: TextBlock;
  private dressNote: TextBlock;
  private readout = new Rectangle('readout');
  private readoutText: TextBlock;
  private fps = new StackPanel('fps');
  private fpsRate: TextBlock;
  private fpsWorst: TextBlock;
  private net = new StackPanel('net');
  private netBar = new Rectangle('net-bar');
  private netText = new StackPanel('net-text');
  private netCode: TextBlock;
  private netDetail: TextBlock;
  private toast = new Rectangle('toast');
  private toastText: TextBlock;
  private sitItem: Item;
  private showItem: Item;
  private shareItem: Item;
  private lockItem: Item;
  private chatItem: Item;
  private micItem: Item;
  private fades: Fade[] = [];
  private legendFade: Fade;
  private hintsFade: Fade;
  private pausedFade: Fade;
  private promptFade: Fade;
  private dressFade: Fade;
  private netFade: Fade;
  private toastFade: Fade;
  /** Font sizes of the parts, in texture pixels, from the last layout. */
  private sizes = { root: 16, prompt: 16, toast: 16, mark: 20, dress: 16, corner: 16 };

  /** Called when the paused screen is clicked anywhere but its controls: carry on. */
  onCarryOn: (() => void) | null = null;

  /** Bottom left, where the list of who is talking (and in phase 3 the chat) mounts, stacked upward. */
  readonly corner = new StackPanel('corner-talk');

  constructor(readonly adt: AdvancedDynamicTexture, private m: Metrics, private bindings: Bindings, private calls: HudCallbacks) {
    const root = adt.rootContainer;
    root.color = PAPER;
    root.fontFamily = SERIF;
    // .corner-talk
    this.corner.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.corner.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    root.addControl(this.corner);

    // --- The paused screen: a heading, then the card of your own sound and picture.
    this.paused.thickness = 0;
    this.paused.isPointerBlocker = true;
    this.paused.hoverCursor = 'pointer';
    // A click on the paused screen that is not on one of its controls carries on. The card and the
    // buttons are pointer blockers: a click on them does not reach this (GUI events bubble up only
    // through controls that are not blockers).
    this.paused.onPointerClickObservable.add(() => this.onCarryOn?.());
    root.addControl(this.paused);
    this.pausedPage.isVertical = true;
    this.paused.addControl(this.pausedPage);
    this.pausedTitleRow.isVertical = false;
    this.pausedIcon = icon('pause', BRASS);
    this.pausedTitle = text('Paused');
    this.pausedTitle.fontWeight = '700';
    this.pausedTitleRow.addControl(this.pausedIcon);
    this.pausedTitleRow.addControl(this.pausedTitle);
    this.pausedHead.isVertical = true;
    this.pausedHead.adaptWidthToChildren = true;
    this.pausedHead.addControl(this.pausedTitleRow);
    this.pausedSmall = text('CLICK ANYWHERE TO CARRY ON', BRASS);
    this.pausedHead.addControl(this.pausedSmall);
    this.pausedPage.addControl(this.pausedHead);
    this.pausedCards.isVertical = false;
    this.pausedCards.adaptHeightToChildren = true;
    this.pausedPage.addControl(this.pausedCards);
    // .paused-card
    this.card.background = '#120d0ae0';
    this.card.color = '#c9a24b40';
    this.card.thickness = 1;
    this.card.shadowColor = '#00000088';
    this.card.isPointerBlocker = true;
    this.card.hoverCursor = '';
    this.card.adaptWidthToChildren = true;
    this.card.adaptHeightToChildren = true;
    this.pausedCards.addControl(this.card);
    this.cardStack.isVertical = true;
    this.cardStack.adaptWidthToChildren = true;
    this.card.addControl(this.cardStack);
    this.cardTitle = text('Sound and picture', AMBER);
    this.cardTitle.fontStyle = 'italic';
    this.cardTitle.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.cardStack.addControl(this.cardTitle);
    // .sound: what, a round mute button, the slider, the value.
    this.soundRow.isVertical = false;
    this.soundRow.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.soundWhat = this.what('FILM AND MUSIC');
    this.soundRow.addControl(this.soundWhat);
    this.muteButton = new Button('mute');
    this.muteButton.color = '#c9a24b66';
    this.muteButton.thickness = 1;
    this.muteIcon = icon('sound', BRASS);
    this.muteButton.addControl(this.muteIcon);
    this.plainButton(this.muteButton, () => this.paintMute(true), () => this.paintMute(false));
    this.muteButton.onPointerClickObservable.add(() => this.calls.onSound(this.slider.value / 100, !this.isMuted));
    this.soundRow.addControl(this.muteButton);
    // input[type=range] with accent-color: the filled part and the thumb in brass.
    this.slider.minimum = 0; this.slider.maximum = 100; this.slider.step = 5;
    this.slider.color = BRASS;
    this.slider.thumbColor = BRASS;
    this.slider.background = '#efefef';
    this.slider.borderColor = '#767676';
    this.slider.isThumbCircle = true;
    this.slider.isPointerBlocker = true;
    this.slider.onValueChangedObservable.add((v) => { if (!this.setting) this.calls.onSound(v / 100, false); });
    this.soundRow.addControl(this.slider);
    this.soundLabel = text('', PAPER);
    this.soundLabel.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.soundRow.addControl(this.soundLabel);
    this.cardStack.addControl(this.soundRow);
    this.soundNote = this.note(calls.soundNote);
    this.cardStack.addControl(this.soundNote);
    // .picture: Low, Medium, High.
    this.pictureRow.isVertical = false;
    this.pictureRow.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.pictureWhat = this.what('PICTURE');
    this.pictureRow.addControl(this.pictureWhat);
    for (const level of ['low', 'medium', 'high'] as const) {
      const b = Button.CreateSimpleButton(`picture-${level}`, level.toUpperCase());
      b.thickness = 1;
      b.color = '#c9a24b66';
      b.textBlock!.color = BRASS;
      b.textBlock!.fontFamily = SERIF;
      b.textBlock!.textWrapping = false;
      const choice = { button: b, level, on: false };
      if (calls.onQuality) {
        this.plainButton(b, () => this.paintChoice(choice, true), () => this.paintChoice(choice, false));
        b.onPointerClickObservable.add(() => calls.onQuality?.(level));
      } else {
        // Shown as they are, but nothing happens on a press: no hover, no click, no pointer cursor.
        this.plainButton(b, () => {}, () => {});
        b.hoverCursor = '';
      }
      this.pictureChoices.push(choice);
      this.pictureRow.addControl(b);
    }
    this.cardStack.addControl(this.pictureRow);
    this.pictureNote = this.note(calls.onQuality ? '' : calls.qualityNote);
    this.cardStack.addControl(this.pictureNote);
    this.pausedFade = this.fade(this.paused, 0.25);

    // --- First steps: how to move and look. Shown until the player has done both, then never again.
    this.hints.isVertical = false;
    // A StackPanel fills its parent's height unless it adapts to its children: without this the row
    // sits in the middle of the screen instead of on the bottom edge.
    this.hints.adaptHeightToChildren = true;
    this.hints.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.hints.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    root.addControl(this.hints);
    const move = this.row(this.hints);
    move.addControl(icon('walk', BRASS));
    // The four keys in a row, as the game shows them (src/ui/hud.ts), each labelled for the player's
    // keyboard: W A S D on QWERTY, Z Q S D on AZERTY.
    this.moveKeys = [];
    for (const a of ['forward', 'left', 'back', 'right'] as const) {
      const k = this.keycap(a);
      this.moveKeys.push(k);
      move.addControl(k.root);
    }
    move.addControl(this.label('Move'));
    this.lookItem = this.row(this.hints);
    this.lookItem.addControl(icon('mouse', BRASS));
    this.lookItem.addControl(this.label('Look, scroll to zoom'));
    // Offered only while the camera in use follows the mouse (setLookHint()).
    this.lookItem.isVisible = false;
    this.hintsFade = this.fade(this.hints, 0.8, 0.92);

    // --- The key legend, in the order of how often each group is reached for.
    this.legend.isVertical = true;
    this.legend.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.legend.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    this.legend.adaptWidthToChildren = true;
    root.addControl(this.legend);
    this.group('You');
    this.sitItem = this.item('armchair', 'Stand', 'interact');
    this.item('eye', 'Lean in', 'view');
    this.group('Talk');
    this.chatItem = this.item('chat', 'Chat', 'chat');
    this.micItem = this.item('mic', 'Mic off', 'mic');
    this.group('The show');
    this.showItem = this.item('reel', 'Show', 'show');
    this.shareItem = this.item('share', 'Share screen', 'share');
    this.lockItem = this.item('lock', 'Anyone shares', 'lock');
    this.group('Window');
    this.item('fullscreen', 'Fullscreen', 'fullscreen');
    this.item('pause', 'Pause, sound, people', 'pause');
    this.legendFade = this.fade(this.legend, 0.5, 0.9);

    // --- The prompt over the thing in front of you.
    this.prompt.isVertical = false;
    this.prompt.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.prompt.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    root.addControl(this.prompt);
    this.promptKey = this.keycap('interact');
    this.prompt.addControl(this.promptKey.root);
    this.promptText = text('');
    this.promptText.fontWeight = '700';
    this.prompt.addControl(this.promptText);
    this.promptFade = this.fade(this.prompt, 0.18);

    // --- A chooser at the bottom: at the mirror, who you would be; at the television, its channel.
    this.dress.isVertical = true;
    this.dress.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.dress.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    root.addControl(this.dress);
    this.dressLabel = text('', AMBER);
    this.dressLabel.fontStyle = 'italic';
    this.dress.addControl(this.dressLabel);
    this.dressRow.isVertical = false;
    this.dress.addControl(this.dressRow);
    this.dressLeft = this.keycap('left');
    this.dressRow.addControl(this.dressLeft.root);
    this.dressName = new TextBlock('dress-name');
    this.dressName.fontWeight = '700';
    this.dressName.color = PAPER;
    this.dressRow.addControl(this.dressName);
    this.dressRight = this.keycap('right');
    this.dressRow.addControl(this.dressRight.root);
    this.dressKeys.isVertical = false;
    this.dress.addControl(this.dressKeys);
    this.dressConfirmKey = this.keycap('interact');
    this.dressKeys.addControl(this.dressConfirmKey.root);
    this.dressConfirm = this.label('');
    this.dressKeys.addControl(this.dressConfirm);
    this.dressBack = this.keycap('back');
    this.dressKeys.addControl(this.dressBack.root);
    this.dressLeave = this.label('');
    this.dressKeys.addControl(this.dressLeave);
    this.dressNote = text('', AMBER);
    this.dressNote.fontStyle = 'italic';
    this.dress.addControl(this.dressNote);
    this.dressFade = this.fade(this.dress, 0.2);

    // --- .readout, top right; .fps and .net, top left; .toast, top centre.
    this.readout.thickness = 0;
    this.readout.background = '#000000aa';
    this.readout.adaptWidthToChildren = true;
    this.readout.adaptHeightToChildren = true;
    this.readout.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.readout.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.readout.isVisible = false;
    this.readoutText = text('', GREEN);
    this.readoutText.fontFamily = MONO;
    this.readoutText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.readout.addControl(this.readoutText);
    root.addControl(this.readout);
    this.fps.isVertical = false;
    this.fps.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.fps.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.fpsRate = text('', GREEN);
    this.fpsWorst = text('', GREEN);
    for (const t of [this.fpsRate, this.fpsWorst]) { t.fontFamily = MONO; t.shadowColor = '#000'; this.fps.addControl(t); }
    this.fpsRate.fontWeight = '700';
    this.fpsWorst.alpha = 0.75;
    root.addControl(this.fps);
    this.net.isVertical = false;
    this.net.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.net.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.netBar.thickness = 0;
    this.netBar.background = BRASS;
    this.netBar.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.net.addControl(this.netBar);
    this.netText.isVertical = true;
    this.netText.adaptWidthToChildren = true;
    this.netCode = text('', PAPER);
    this.netCode.fontWeight = '700';
    this.netCode.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.netDetail = text('', BRASS);
    this.netDetail.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.netText.addControl(this.netCode);
    this.netText.addControl(this.netDetail);
    this.net.addControl(this.netText);
    root.addControl(this.net);
    this.netFade = this.fade(this.net, 0.4, 0.92);
    this.toast.background = '#120d0acc';
    this.toast.color = '#c9a24b55';
    this.toast.thickness = 1;
    this.toast.adaptWidthToChildren = true;
    this.toast.adaptHeightToChildren = true;
    this.toast.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.toast.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.toastText = text('', AMBER);
    this.toastText.fontStyle = 'italic';
    this.toast.addControl(this.toastText);
    root.addControl(this.toast);
    this.toastFade = this.fade(this.toast, 0.35);

    this.setLayout('qwerty');
    this.setSeated(false);
    this.setOnline(false);
    this.setHost(false, false);
    this.relayout();
  }

  private fade(c: Control, seconds: number, max = 1): Fade {
    const f = new Fade(c, seconds, max);
    this.fades.push(f);
    return f;
  }

  /** .sound-what: a setting's name, dimmed, a fixed width so the rows line up. */
  private what(value: string): TextBlock {
    const t = text(value, PAPER);
    t.resizeToFit = false;
    t.alpha = 0.7;
    t.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    return t;
  }

  /** .picture-note: an italic line under a setting; takes no room when empty. */
  private note(value: string): TextBlock {
    const t = text(value, PAPER);
    t.fontStyle = 'italic';
    t.alpha = 0.75;
    t.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    t.isVisible = value !== '';
    return t;
  }

  /** A button with the CSS's own hover (colour), not the GUI's default hover and press animations. */
  private plainButton(b: Button, enter: () => void, out: () => void): void {
    b.pointerEnterAnimation = enter;
    b.pointerOutAnimation = out;
    b.pointerDownAnimation = () => {};
    b.pointerUpAnimation = () => {};
    b.hoverCursor = 'pointer';
  }

  private paintMute(hover: boolean): void {
    const c = hover ? AMBER : BRASS;
    this.muteButton.color = hover ? AMBER : '#c9a24b66';
    this.muteIcon.source = iconUrl(this.isMuted ? 'muted' : 'sound', c);
  }

  private paintChoice(c: { button: Button; on: boolean }, hover: boolean): void {
    // .picture-choice, :hover, .on
    c.button.background = c.on ? BRASS : '';
    c.button.color = c.on ? BRASS : hover ? AMBER : '#c9a24b66';
    c.button.textBlock!.color = c.on ? '#1a1208' : hover ? AMBER : BRASS;
  }

  private row(parent: StackPanel): StackPanel {
    const r = new StackPanel('legend-item');
    r.isVertical = false;
    parent.addControl(r);
    return r;
  }

  private label(value: string): TextBlock {
    const t = text(value.toUpperCase());
    return t;
  }

  private keycap(action: Action): Keycap {
    const k = keycap();
    this.keyEls.push({ key: k, action });
    return k;
  }

  /** Starts a group of the legend. A group with nothing showing in it takes no room. */
  private group(title: string): void {
    const panel = new StackPanel(`legend-group:${title}`);
    panel.isVertical = true;
    panel.adaptWidthToChildren = true;
    panel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.legend.addControl(panel);
    this.groups.push({ panel, items: [] });
  }

  /** One line of the legend: what it does, its icon, its key. */
  private item(name: IconName, value: string, action: Action): Item {
    const g = this.groups[this.groups.length - 1];
    const row = new StackPanel(`legend-item:${action}`);
    row.isVertical = false;
    row.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    g.panel.addControl(row);
    const label = this.label(value);
    const img = icon(name, BRASS);
    const key = this.keycap(action);
    // Every key sits in a slot as wide as the legend's widest key (sized in relayout()), so the
    // icons and keys form straight columns down the legend whatever the label or key.
    const slot = new Container(`key-slot:${action}`);
    key.root.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_CENTER;
    slot.addControl(key.root);
    row.addControl(label);
    row.addControl(img);
    row.addControl(slot);
    const it: Item = { row, label, icon: img, name, key, slot, off: false, lit: false, live: false, available: true };
    g.items.push(it);
    this.items.push(it);
    return it;
  }

  /** .legend-item.off, .lit, .live, and the spike's own: an action the build does not have is dimmed. */
  private paintItem(it: Item): void {
    const c = it.live ? LIVE : it.lit ? AMBER : PAPER;
    it.label.color = c;
    const url = iconUrl(it.name, it.live ? LIVE : it.lit ? AMBER : BRASS);
    if (it.icon.source !== url) it.icon.source = url;
    it.row.alpha = it.available ? 1 : 0.4;
    it.row.isVisible = !it.off;
    for (const g of this.groups) g.panel.isVisible = g.items.some((i) => !i.off);
  }

  /** Changes a legend line; called every frame by the game's loop (setShow, setSeated), so only a real change repaints. */
  private setItem(it: Item, change: Partial<Pick<Item, 'off' | 'lit' | 'live' | 'available'>>): void {
    if ((Object.keys(change) as (keyof typeof change)[]).every((k) => it[k] === change[k]) && it.row.metadata === 'painted') return;
    Object.assign(it, change);
    it.row.metadata = 'painted';
    this.paintItem(it);
  }

  /**
   * Marks an action the build does not have: its legend line stays, dimmed, so the legend reads as
   * the game's, but it does not pretend to work.
   */
  setAvailable(action: Action, available: boolean): void {
    for (const it of this.items) if (this.keyEls.some((k) => k.key === it.key && k.action === action)) this.setItem(it, { available });
  }

  /**
   * Sizes and places everything for the window's size: the CSS's vw, vh and clamp() lengths, worked
   * out again whenever the engine is resized.
   */
  relayout(): void {
    const m = this.m;
    m.measure();
    const base = m.px(16);
    this.sizes.root = base;
    // .legend: right 2vw, bottom 3vh, gap 1.1em; groups gap .5em; items gap .55em.
    const lf = m.clamp(11, m.vw(0.9), 14);
    const narrow = m.narrower(900) || m.shorter(520);
    this.legend.left = -m.vw(2); this.legend.top = -m.vh(3);
    this.legend.spacing = lf * 1.1;
    for (const g of this.groups) g.panel.spacing = lf * 0.5;
    for (const it of this.items) {
      it.row.spacing = lf * 0.55;
      it.row.heightInPixels = lf * 1.9;
      it.label.fontSize = lf * 0.86;
      it.label.isVisible = !narrow;
      it.icon.widthInPixels = it.icon.heightInPixels = lf * 1.25;
      sizeKeycap(it.key, lf, m.u);
      it.row.heightInPixels = Math.max(it.key.root.heightInPixels, lf * 1.25);
    }
    const slotWidth = Math.max(...this.items.map((it) => it.key.root.widthInPixels));
    for (const it of this.items) { it.slot.widthInPixels = slotWidth; it.slot.heightInPixels = it.key.root.heightInPixels; }
    // .hints: bottom 3vh, centred, gap 2.2vw between the two, .35em inside each.
    const hf = m.clamp(12, m.vw(1), 16);
    this.hints.top = -m.vh(3);
    this.hints.spacing = m.vw(2.2);
    for (const r of this.hints.children as StackPanel[]) {
      r.spacing = hf * 0.35;
      r.heightInPixels = hf * 1.9;
      for (const c of r.children) {
        if (c instanceof Image) c.widthInPixels = c.heightInPixels = hf * 1.25;
        else if (c instanceof TextBlock) { c.fontSize = hf * 0.86; c.paddingLeftInPixels = hf * 0.3; }
      }
    }
    for (const k of this.moveKeys) sizeKeycap(k, hf, m.u);
    // .prompt
    const pf = m.clamp(14, m.vw(1.3), 20);
    this.sizes.prompt = pf;
    this.prompt.spacing = pf * 0.55;
    sizeKeycap(this.promptKey, pf, m.u);
    this.prompt.heightInPixels = this.promptKey.root.heightInPixels * 1.2;
    this.promptText.fontSize = pf;
    // .dress: bottom 4%, gap .5em; the name 2.1em, min-width 5.2em of its own size.
    const df = m.clamp(14, m.vw(1.3), 20);
    this.sizes.dress = df;
    this.dress.top = -m.vh(4);
    this.dress.spacing = df * 0.5;
    this.dressLabel.fontSize = df;
    this.dressRow.spacing = df * 0.9;
    this.dressRow.heightInPixels = df * 2.1 * 1.3;
    this.dressName.fontSize = df * 2.1;
    this.dressName.widthInPixels = Math.max(df * 2.1 * 5.2, textWidth(`700 ${df * 2.1}px ${SERIF}`, this.dressName.text) + df);
    this.dressKeys.spacing = df * 0.55;
    this.dressKeys.heightInPixels = df * 1.9;
    this.dressConfirm.fontSize = this.dressLeave.fontSize = df * 0.86;
    this.dressConfirm.paddingRightInPixels = df * 1.1;
    for (const k of [this.dressLeft, this.dressRight, this.dressConfirmKey, this.dressBack]) sizeKeycap(k, df, m.u);
    this.dressNote.fontSize = df;
    this.dressNote.heightInPixels = df * 1.3;
    this.dressNote.resizeToFit = false;
    this.dressNote.widthInPixels = m.w;
    // .readout: right 12px, top 10px, 12px/1.45 Consolas, padding 6px 9px.
    this.readout.left = -m.px(12); this.readout.top = m.px(10);
    this.readoutText.fontSize = m.px(12);
    this.readoutText.lineSpacing = m.px(12 * 0.45);
    this.readoutText.paddingLeftInPixels = this.readoutText.paddingRightInPixels = m.px(9);
    this.readoutText.paddingTopInPixels = this.readoutText.paddingBottomInPixels = m.px(6);
    // .fps: left 2vw, top 1.6vh, gap .9em.
    const ff = m.clamp(10, m.vw(0.8), 13);
    this.fps.left = m.vw(2); this.fps.top = m.vh(1.6);
    this.fps.spacing = ff * 0.9;
    this.fps.heightInPixels = ff * 1.4;
    this.fpsRate.fontSize = this.fpsWorst.fontSize = ff;
    this.fpsRate.shadowBlur = this.fpsWorst.shadowBlur = m.px(4); this.fpsRate.shadowOffsetY = this.fpsWorst.shadowOffsetY = m.px(1);
    // .net: left 2vw, top calc(1.6vh + 2.2em), a 2px brass rule and .8em before the text.
    const nc = m.clamp(15, m.vw(1.35), 22), nd = m.clamp(10, m.vw(0.85), 13);
    this.net.left = m.vw(2); this.net.top = m.vh(1.6) + base * 2.2;
    this.net.spacing = base * 0.8;
    this.netCode.fontSize = nc;
    this.netDetail.fontSize = nd;
    this.netDetail.paddingTopInPixels = nd * 0.3;
    this.netBar.widthInPixels = m.px(2);
    this.netBar.heightInPixels = nc * 1.1 + nd * 1.6;
    this.net.heightInPixels = this.netBar.heightInPixels;
    // .toast: top 2.6vh, padding .5em 1.1em, a pill; at most 60vw wide.
    const tf = m.clamp(12, m.vw(1.05), 17);
    this.sizes.toast = tf;
    this.toast.top = m.vh(2.6);
    this.toastText.fontSize = tf;
    this.toastText.paddingLeftInPixels = this.toastText.paddingRightInPixels = tf * 1.1;
    this.toastText.paddingTopInPixels = this.toastText.paddingBottomInPixels = tf * 0.5;
    this.fitToast();
    // .corner-talk: left 2vw, bottom 3vh, width min(30em, 36vw), gap .8em.
    const cf = m.clamp(13, m.vw(1.05), 17);
    this.corner.left = m.vw(2); this.corner.top = -m.vh(3);
    this.corner.widthInPixels = Math.min(cf * 30, m.vw(36));
    this.corner.spacing = cf * 0.8;
    this.sizes.corner = cf;
    this.sizes.mark = m.clamp(18, m.vw(1.5), 26);
    // The CSS's drop-shadow filters and text-shadows, on each thing drawn (a GUI shadow is the
    // control's own, not its container's).
    for (const it of this.items) { shade(it.label, m.px(6), m.px(2), '#000000cc'); shade(it.icon, m.px(6), m.px(2), '#000000cc'); }
    for (const r of this.hints.children as StackPanel[]) for (const c of r.children) if (!(c instanceof Rectangle)) shade(c, m.px(6), m.px(2), '#000000cc');
    shade(this.promptText, m.px(10), 0, '#000');
    for (const t of [this.dressLabel, this.dressName, this.dressConfirm, this.dressLeave, this.dressNote]) shade(t, m.px(10), m.px(2), '#000');
    for (const t of [this.netCode, this.netDetail]) shade(t, m.px(6), m.px(2), '#000000cc');
    this.layoutPaused();
  }

  private layoutPaused(): void {
    const m = this.m;
    // .paused: font clamp(12px, min(1.05vw, 1.9vh), 17px); gap 1.6em; a radial shade over the room.
    const f = m.clamp(12, Math.min(m.vw(1.05), m.vh(1.9)), 17);
    const shade = new RadialGradient(m.w / 2, m.h / 2, 0, m.w / 2, m.h / 2, Math.hypot(m.w, m.h) / 2);
    shade.addColorStop(0, '#000000aa');
    shade.addColorStop(1, '#000000dd');
    this.paused.backgroundGradient = shade;
    this.pausedPage.spacing = f * 1.6;
    this.pausedPage.paddingTopInPixels = this.pausedPage.paddingBottomInPixels = f * 2.5;
    // .paused-title: 3.4em, the icon .8em of that, gap .35em.
    const tf = f * 3.4;
    this.pausedTitleRow.heightInPixels = tf * 1.1;
    this.pausedTitleRow.spacing = tf * 0.35;
    this.pausedTitle.fontSize = tf;
    this.pausedIcon.widthInPixels = this.pausedIcon.heightInPixels = tf * 0.8;
    this.pausedSmall.fontSize = f * 0.9;
    this.pausedHead.spacing = f * 0.5;
    this.pausedCards.spacing = f * 1.4;
    // .paused-card: padding 1.3em 1.6em, gap 1.1em, radius .7em, shadow 0 10px 30px #0008.
    this.card.cornerRadius = f * 0.7;
    this.card.shadowBlur = m.px(30); this.card.shadowOffsetY = m.px(10);
    this.cardStack.spacing = f * 1.1;
    this.cardStack.paddingLeftInPixels = this.cardStack.paddingRightInPixels = f * 1.6;
    this.cardStack.paddingTopInPixels = this.cardStack.paddingBottomInPixels = f * 1.3;
    this.cardTitle.fontSize = f * 1.15;
    // .sound: gap .9em; what min-width 9em; mute 2.4em of 1.2em; slider 11em; value min-width 4em.
    this.soundRow.spacing = f * 0.9;
    const mute = f * 1.2 * 2.4;
    this.soundRow.heightInPixels = mute;
    this.soundWhat.fontSize = f; this.soundWhat.widthInPixels = f * 9;
    this.muteButton.widthInPixels = this.muteButton.heightInPixels = mute;
    this.muteButton.cornerRadius = mute / 2;
    this.muteIcon.widthInPixels = this.muteIcon.heightInPixels = f * 1.2 * 1.25;
    this.slider.widthInPixels = f * 11;
    this.slider.heightInPixels = m.px(16);
    this.slider.thumbWidth = m.px(16);
    this.slider.barOffset = m.px(5);
    this.soundLabel.fontSize = f;
    this.soundLabel.resizeToFit = false;
    this.soundLabel.widthInPixels = f * 4;
    this.soundNote.fontSize = this.pictureNote.fontSize = f * 0.85;
    // .picture: gap .5em; what 9em plus .4em; pills padding .4em 1em, radius 2em.
    this.pictureRow.spacing = f * 0.5;
    this.pictureWhat.fontSize = f; this.pictureWhat.widthInPixels = f * 9.4;
    const pill = f * 1.2 + f * 0.8;
    this.pictureRow.heightInPixels = pill;
    for (const c of this.pictureChoices) {
      const t = c.button.textBlock!;
      t.fontSize = f;
      c.button.widthInPixels = f * 2 + textWidth(`400 ${f}px ${SERIF}`, t.text);
      c.button.heightInPixels = pill;
      c.button.cornerRadius = pill / 2;
    }
  }

  /** Redraws every key label for a keyboard layout. */
  setLayout(layout: Layout): void {
    this.layout = layout;
    for (const k of this.keyEls) k.key.label.text = labelFor(this.bindings.primary(k.action), layout);
    // Each keycap's width follows its label.
    this.relayout();
  }

  get currentLayout(): Layout {
    return this.layout;
  }

  /** Sitting down is offered by the prompt over the seat; once seated, the legend says how to get up. */
  setSeated(seated: boolean): void { this.setItem(this.sitItem, { off: !seated }); }

  /** Hides the first-steps hints once the player has moved and looked around. */
  setTaught(taught: boolean): void { this.flags.taught = taught; }

  /** Whether the first-steps hints offer "Look, scroll to zoom": only while the mouse looks about. */
  setLookHint(shown: boolean): void {
    if (this.lookItem.isVisible !== shown) this.lookItem.isVisible = shown;
  }

  /** Lights the show's key while the show is running, and the share key while this player is sharing. */
  /** As the game's (src/ui/hud.ts): the show's key is only offered while a screen is shared (`shared`). */
  setShow(running: boolean, sharing: boolean, shared: boolean): void {
    this.setItem(this.showItem, { lit: running, off: !shared });
    this.setItem(this.shareItem, { lit: sharing });
  }

  setState(state: 'title' | 'room' | 'paused' | 'theatre'): void { this.state = state; }
  get current(): 'title' | 'room' | 'paused' | 'theatre' { return this.state; }

  /** While the player is leaning in to watch, the controls get out of the way. */
  setWatching(watching: boolean): void { this.flags.watching = watching; }

  /** While a prop in the hall is in use, the walking and looking hints get out of the way. */
  setUsing(on: boolean): void { this.flags.using = on; }

  /**
   * Shows a key prompt at a point in the world, or hides it. The point is projected by the GUI itself
   * (AdvancedDynamicTexture.getProjectedPositionWithZ, through the scene's active camera), then kept
   * inside the clear middle of the view, away from the corners' furniture, as src's is.
   */
  setPrompt(value: string | null, at: Vector3 | null): void {
    this.flags.promptOn = !!value && !!at;
    this.promptAt = at;
    if (value && this.promptText.text !== value.toUpperCase()) this.promptText.text = value.toUpperCase();
  }

  private placePrompt(): void {
    if (!this.promptAt || !this.flags.promptOn) return;
    const p = this.adt.getProjectedPositionWithZ(this.promptAt, IDENTITY);
    if (p.z < 0 || p.z > 1) { this.flags.promptOn = false; return; }
    const size = this.adt.getSize();
    const x = Math.min(0.8, Math.max(0.2, p.x / size.width)) * size.width;
    const y = Math.min(0.8, Math.max(0.18, p.y / size.height)) * size.height;
    // translate(-50%, -100%), and the nudge: translateY(-.14em) at the middle of each 1.4 s.
    const nudge = -0.14 * this.sizes.prompt * (0.5 - 0.5 * Math.cos((this.time * 2 * Math.PI) / 1.4));
    const left = x - this.prompt.widthInPixels / 2, top = y - this.prompt.heightInPixels + nudge;
    if (Math.abs((this.prompt.leftInPixels) - left) > 0.25) this.prompt.leftInPixels = left;
    if (Math.abs(this.prompt.topInPixels - top) > 0.25) this.prompt.topInPixels = top;
  }

  /** Shows the mirror's choice of guest, or hides it with `null`. */
  setDressing(name: string | null, note = ''): void {
    this.setChooser(name === null ? null : { label: 'At the mirror', name, note, confirm: 'Wear', leave: 'Step away' });
  }

  /**
   * Shows a chooser at the bottom of the screen, or hides it with `null`.
   * `confirm` labels the interact key; `leave`, if given, labels the back key.
   */
  setChooser(c: { label: string; name: string; note?: string; confirm: string; leave?: string } | null): void {
    this.flags.dressing = c !== null;
    if (!c) return;
    this.dressLabel.text = c.label;
    this.dressName.text = c.name;
    this.dressName.widthInPixels = Math.max(this.sizes.dress * 2.1 * 5.2, textWidth(`700 ${this.sizes.dress * 2.1}px ${SERIF}`, c.name) + this.sizes.dress);
    this.dressNote.text = c.note ?? '';
    this.dressConfirm.text = c.confirm.toUpperCase();
    this.dressLeave.text = (c.leave ?? '').toUpperCase();
    this.dressBack.root.isVisible = !!c.leave;
    this.dressLeave.isVisible = !!c.leave;
  }

  /** Marks the chosen picture quality; `later` says part of it comes with the next load. */
  setQuality(level: QualityLevel, later: boolean): void {
    for (const c of this.pictureChoices) { c.on = c.level === level; this.paintChoice(c, false); }
    if (this.calls.onQuality) {
      this.pictureNote.text = later ? 'Fur and body detail change the next time the page loads' : '';
      this.pictureNote.isVisible = later;
    }
  }

  setMic(on: boolean): void {
    this.micItem.label.text = on ? 'MIC ON' : 'MIC OFF';
    this.setItem(this.micItem, { live: on });
  }

  /** The host alone sees the key that decides who may share a screen; the show's key is the host's in a shared room. */
  setHost(host: boolean, locked: boolean): void {
    this.flags.hosting = host;
    this.lockItem.label.text = locked ? 'HOST SHARES ONLY' : 'ANYONE SHARES';
    this.setItem(this.lockItem, { off: !host });
    this.setItem(this.showItem, { off: this.flags.online && !host });
  }

  /** Shows how loud the film's sound is set. */
  setSound(volume: number, muted: boolean): void {
    this.isMuted = muted;
    this.setting = true;
    this.slider.value = Math.round(volume * 100);
    this.setting = false;
    this.soundLabel.text = muted ? 'MUTED' : `${Math.round(volume * 100)}%`;
    this.slider.alpha = muted ? 0.45 : 1;
    this.paintMute(false);
  }

  /** Where you are: the room's code and who is in it. `null` hides it. */
  setRoom(room: { code: string; detail: string } | null): void {
    this.flags.netOn = room !== null;
    if (!room) return;
    if (this.netCode.text !== room.code) this.netCode.text = room.code;
    const detail = room.detail.toUpperCase();
    if (this.netDetail.text !== detail) this.netDetail.text = detail;
  }

  /** What just happened, in a line that fades by itself. `stay` keeps it until the next one; '' clears it. */
  say(value: string, stay = false): void {
    if (value) { this.toastText.text = value; this.fitToast(); }
    this.flags.toastOn = value !== '';
    this.toastLeft = value && !stay ? 5 : Infinity;
  }

  /** max-width: 60vw: a long line wraps inside the pill. */
  private fitToast(): void {
    const f = this.sizes.toast, max = this.m.vw(60);
    const natural = f * 2.2 + textWidth(`italic 400 ${f}px ${SERIF}`, this.toastText.text);
    if (natural <= max) { this.toastText.resizeToFit = true; this.toastText.textWrapping = false; return; }
    this.toastText.resizeToFit = false;
    this.toastText.textWrapping = true;
    this.toastText.widthInPixels = max;
    this.toastText.heightInPixels = this.toastText.computeExpectedHeight() || f * 3.6;
  }

  /** A shared room offers chat and the microphone; offline they take no room in the legend. */
  setOnline(online: boolean): void {
    this.flags.online = online;
    this.setItem(this.chatItem, { off: !online });
    this.setItem(this.micItem, { off: !online });
    this.setItem(this.showItem, { off: online && !this.flags.hosting });
  }

  /** The frame counter: frames a second, and the slowest frame lately in milliseconds. */
  setFps(rate: number, worstMs: number): void {
    this.fpsRate.text = `${Math.round(rate)} FPS`;
    this.fpsWorst.text = `slowest ${Math.round(worstMs)} ms`;
    // Amber when frames are being missed, red when one is long enough to feel.
    this.fpsRate.color = rate < 55 ? AMBER : GREEN;
    this.fpsWorst.color = worstMs > 34 ? LIVE : GREEN;
    this.fpsWorst.alpha = worstMs > 34 ? 1 : 0.75;
  }

  setReadout(value: string | null): void {
    this.readout.isVisible = value !== null;
    if (value !== null && this.readoutText.text !== value) this.readoutText.text = value;
  }

  /** Whether the marks over talkers' heads may show: not on the street, in the theatre, paused, or leaning in. */
  get marksShown(): boolean {
    return this.state === 'room' && !this.flags.watching;
  }

  /** Whether the list of who is talking shows: not on the street or in the theatre. */
  get talkersShown(): boolean {
    return this.state === 'room' || this.state === 'paused';
  }

  /** Font size of the bottom-left corner (.corner-talk), in texture pixels. */
  get cornerSize(): number {
    return this.sizes.corner;
  }

  /** Font size of the marks over heads, in texture pixels. */
  get markSize(): number {
    return this.sizes.mark;
  }

  /** Eases what is showing toward what should show, and follows the prompt's point. */
  update(dt: number): void {
    this.time += dt;
    const room = this.state === 'room', f = this.flags;
    if (f.toastOn && (this.toastLeft -= dt) <= 0) f.toastOn = false;
    this.legendFade.on = room && !f.watching && !f.dressing && !f.using;
    this.hintsFade.on = room && !f.taught && !f.watching && !f.dressing && !f.using;
    this.pausedFade.on = this.state === 'paused';
    this.promptFade.on = f.promptOn && this.state !== 'paused' && !f.dressing && !f.using;
    this.dressFade.on = f.dressing && room;
    this.netFade.on = f.netOn && this.state !== 'title' && !f.watching;
    this.toastFade.on = f.toastOn && this.state !== 'title';
    for (const fade of this.fades) fade.step(dt);
    // The toast slides down .6em as it shows: translate(-50%, -.6em) to translate(-50%, 0).
    const toastTop = this.m.vh(2.6) - (1 - this.toast.alpha) * 0.6 * this.sizes.toast;
    if (Math.abs(this.toast.topInPixels - toastTop) > 0.25) this.toast.topInPixels = toastTop;
    if (this.prompt.isVisible) this.placePrompt();
  }
}
