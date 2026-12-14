import { icon } from './icons';

export interface Person {
  /** Which guest of the cast they play. */
  i: number;
  name: string;
  host: boolean;
  you: boolean;
  volume: number;
  muted: boolean;
}

/**
 * Who is in the room, on the pause screen. Every other person has their own
 * mute button and volume slider; they change what you hear and nobody else.
 */
export class People {
  private root: HTMLElement;
  private rows = new Map<number, HTMLElement>();

  constructor(parent: HTMLElement, private change: (i: number, volume: number, muted: boolean) => void, private give: (i: number) => void) {
    this.root = document.createElement('div');
    this.root.className = 'people paused-card';
    parent.appendChild(this.root);
  }

  /** `hosting`: this browser hosts the room, so each other person gets a button that hands it to them. */
  show(list: Person[], hosting = false): void {
    this.root.replaceChildren();
    this.rows.clear();
    if (list.length < 2) return;
    const title = document.createElement('div');
    title.className = 'people-title';
    title.textContent = 'In the room';
    this.root.appendChild(title);
    for (const p of list) {
      const row = document.createElement('div');
      row.className = 'people-row';
      const name = document.createElement('span');
      name.className = 'people-name';
      name.textContent = p.name + (p.you ? ' (you)' : '') + (p.host ? ' · host' : '');
      row.appendChild(name);
      if (!p.you) {
        let muted = p.muted;
        const mute = document.createElement('button');
        mute.type = 'button'; mute.className = 'sound-mute';
        const slider = document.createElement('input');
        slider.type = 'range'; slider.className = 'sound-slider'; slider.min = '0'; slider.max = '100'; slider.step = '5';
        slider.value = String(Math.round(p.volume * 100));
        slider.ariaLabel = `Volume of ${p.name}`;
        const value = document.createElement('span');
        value.className = 'sound-value';
        const paint = (): void => {
          mute.replaceChildren(icon(muted ? 'muted' : 'sound'));
          mute.ariaLabel = `${muted ? 'Unmute' : 'Mute'} ${p.name}`;
          value.textContent = muted ? 'Muted' : `${slider.value}%`;
          row.classList.toggle('is-muted', muted);
        };
        mute.addEventListener('click', () => { muted = !muted; paint(); this.change(p.i, Number(slider.value) / 100, muted); });
        slider.addEventListener('input', () => { muted = false; paint(); this.change(p.i, Number(slider.value) / 100, false); });
        paint();
        row.append(mute, slider, value);
        if (hosting) {
          const make = document.createElement('button');
          make.type = 'button'; make.className = 'menu-button people-give';
          make.textContent = 'Make host';
          make.ariaLabel = `Make ${p.name} the host`;
          // Stops the click from also counting as "click to carry on".
          make.addEventListener('click', (e) => { e.stopPropagation(); this.give(p.i); });
          row.appendChild(make);
        }
      }
      this.rows.set(p.i, row);
      this.root.appendChild(row);
    }
  }

  /** Lights up whoever is speaking. */
  speaking(i: number, on: boolean): void {
    this.rows.get(i)?.classList.toggle('speaking', on);
  }
}
