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

/** Lucide icons (ISC), inlined so their strokes take the text colour. */
const ICONS = { armchair, fullscreen, eye, reel, mouse, pause, walk, share, sound, muted, lock, chat, mic };
export type IconName = keyof typeof ICONS;

export function icon(name: IconName): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = 'icon';
  // The licence comment each file opens with stays in the bundle's sources, not in every icon drawn.
  el.innerHTML = ICONS[name].replace(/<!--[\s\S]*?-->/, '');
  el.setAttribute('aria-hidden', 'true');
  return el;
}
