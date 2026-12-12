/**
 * Keyboard layouts. The game binds actions to physical key positions
 * (`KeyboardEvent.code`), so movement sits under the same fingers everywhere.
 * This module only answers "what is printed on that key for this player?".
 */
export type Layout = 'qwerty' | 'azerty' | 'qwertz';

/** Keys whose printed letter differs from the US position name. */
const OVERRIDES: Record<Layout, Record<string, string>> = {
  qwerty: {},
  azerty: { KeyQ: 'A', KeyW: 'Z', KeyA: 'Q', KeyZ: 'W', KeyM: ',', Semicolon: 'M' },
  qwertz: { KeyY: 'Z', KeyZ: 'Y' },
};

const NAMED: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Space: 'Space', Escape: 'Esc', Tab: 'Tab', Enter: 'Enter',
  ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl',
};

/** The label printed on the key at physical position `code`. */
export function labelFor(code: string, layout: Layout): string {
  const override = OVERRIDES[layout][code];
  if (override) return override;
  if (NAMED[code]) return NAMED[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

/** Works out the layout from a lookup of physical key to typed character. */
export function layoutFromMap(get: (code: string) => string | undefined): Layout | null {
  const q = get('KeyQ')?.toLowerCase();
  const w = get('KeyW')?.toLowerCase();
  const y = get('KeyY')?.toLowerCase();
  if (q === 'a' || w === 'z') return 'azerty';
  if (y === 'z') return 'qwertz';
  if (q === 'q' && w === 'w') return 'qwerty';
  return null;
}

/**
 * Guesses the layout from one key press. Returns null when the key does not
 * tell the layouts apart.
 */
export function inferLayout(code: string, key: string): Layout | null {
  const k = key.toLowerCase();
  if (k.length !== 1) return null;
  const azerty: Record<string, string> = { KeyQ: 'a', KeyW: 'z', KeyA: 'q', KeyZ: 'w' };
  if (azerty[code] === k) return 'azerty';
  if ((code === 'KeyY' && k === 'z') || (code === 'KeyZ' && k === 'y')) return 'qwertz';
  if (code in azerty && code.slice(3).toLowerCase() === k) return 'qwerty';
  return null;
}

/** Asks the browser for the layout. Only Chromium browsers can answer. */
export async function detectLayout(): Promise<Layout | null> {
  try {
    const kb = (navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard;
    if (!kb?.getLayoutMap) return null;
    const map = await kb.getLayoutMap();
    return layoutFromMap((code) => map.get(code));
  } catch {
    return null;
  }
}
