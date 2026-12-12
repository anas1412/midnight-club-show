/** Fullscreen for the whole game. Must be called from a click or key handler. */
export function isFullscreen(): boolean {
  return document.fullscreenElement !== null;
}

export async function toggleFullscreen(el: HTMLElement = document.documentElement): Promise<boolean> {
  try {
    if (isFullscreen()) await document.exitFullscreen();
    else await el.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    /* The browser or the host page refused. */
  }
  return isFullscreen();
}
