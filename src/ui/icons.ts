import armchair from '@phosphor-icons/core/assets/fill/armchair-fill.svg?raw';
import fullscreen from '@phosphor-icons/core/assets/fill/corners-out-fill.svg?raw';
import eye from '@phosphor-icons/core/assets/fill/eye-fill.svg?raw';
import reel from '@phosphor-icons/core/assets/fill/film-reel-fill.svg?raw';
import mouse from '@phosphor-icons/core/assets/fill/mouse-simple-fill.svg?raw';
import pause from '@phosphor-icons/core/assets/fill/pause-fill.svg?raw';
import share from '@phosphor-icons/core/assets/fill/screencast-fill.svg?raw';
import sound from '@phosphor-icons/core/assets/fill/speaker-high-fill.svg?raw';
import lock from '@phosphor-icons/core/assets/fill/lock-key-fill.svg?raw';
import muted from '@phosphor-icons/core/assets/fill/speaker-x-fill.svg?raw';
import chat from '@phosphor-icons/core/assets/fill/chat-circle-fill.svg?raw';
import mic from '@phosphor-icons/core/assets/fill/microphone-fill.svg?raw';
import walk from '@phosphor-icons/core/assets/fill/person-simple-walk-fill.svg?raw';

/** Phosphor icons (MIT), inlined so they take the text colour. */
const ICONS = { armchair, fullscreen, eye, reel, mouse, pause, walk, share, sound, muted, lock, chat, mic };
export type IconName = keyof typeof ICONS;

export function icon(name: IconName): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = 'icon';
  el.innerHTML = ICONS[name];
  el.setAttribute('aria-hidden', 'true');
  return el;
}
