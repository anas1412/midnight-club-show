// The game's loading screen (#loading in index.html) as Babylon's loading screen: the engine shows
// and hides it (engine.displayLoadingUI / hideLoadingUI), and main moves its bar as loading goes.
import type { ILoadingScreen } from '@babylonjs/core';

export class Curtain implements ILoadingScreen {
  private readonly root = document.getElementById('loading');
  loadingUIBackgroundColor = '#000';

  get loadingUIText(): string { return this.root?.querySelector('.what')?.textContent ?? ''; }
  set loadingUIText(what: string) { const t = this.root?.querySelector('.what'); if (t) t.textContent = what; }

  displayLoadingUI(): void { this.root?.classList.remove('gone'); }

  /** Fades out over the stylesheet's transition, then leaves the page. */
  hideLoadingUI(): void {
    const root = this.root;
    if (!root || root.classList.contains('gone')) return;
    root.classList.add('gone');
    root.addEventListener('transitionend', () => root.remove(), { once: true });
  }

  /** How far loading has come, 0..1, and what it is doing now. */
  progress(done: number, what: string): void {
    const fill = this.root?.querySelector<HTMLElement>('.fill');
    if (fill) fill.style.transform = `scaleX(${Math.max(0.04, done)})`;
    this.loadingUIText = what;
  }
}
