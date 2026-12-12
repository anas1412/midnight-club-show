const LIMIT = 200, KEEP = 7, LINGER = 14000;

/** Trims what someone typed to one clean line, or returns '' when there is nothing to say. */
export function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, LIMIT);
}

/**
 * Text chat for a shared room: a few recent lines in the corner that fade
 * after a while, and a line to type in. Text is always set as text, never as markup.
 */
export class Chat {
  private log: HTMLElement;
  private field: HTMLInputElement;
  private root: HTMLElement;

  constructor(parent: HTMLElement, private send: (text: string) => void, private done: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'chat';
    this.log = document.createElement('div');
    this.log.className = 'chat-log';
    this.field = document.createElement('input');
    this.field.className = 'chat-field';
    this.field.maxLength = LIMIT; this.field.autocomplete = 'off'; this.field.placeholder = 'Say something';
    this.field.ariaLabel = 'Chat message';
    this.root.append(this.log, this.field);
    parent.appendChild(this.root);
    this.field.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        const text = tidy(this.field.value);
        if (text) this.send(text);
        this.close();
      } else if (e.code === 'Escape') this.close();
      e.stopPropagation();
    });
    this.field.addEventListener('blur', () => this.close());
  }

  get typing(): boolean {
    return this.root.classList.contains('typing');
  }

  open(): void {
    this.root.classList.add('typing');
    this.field.value = '';
    this.field.focus();
  }

  close(): void {
    if (!this.typing) return;
    this.root.classList.remove('typing');
    this.field.blur();
    this.done();
  }

  /** Adds a line. `who` is the guest's name; an empty name makes it a notice. */
  add(who: string, text: string): void {
    const line = document.createElement('div');
    line.className = who ? 'chat-line' : 'chat-line chat-notice';
    if (who) {
      const name = document.createElement('b');
      name.textContent = who;
      line.append(name, ' ');
    }
    line.append(text);
    this.log.appendChild(line);
    while (this.log.children.length > KEEP) this.log.firstElementChild!.remove();
    setTimeout(() => line.classList.add('old'), LINGER);
  }
}
