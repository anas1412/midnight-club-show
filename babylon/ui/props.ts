// The hall's two props as the UI and the network both know them: their names, and what their plates
// show while nobody has them in hand (src/main.ts RESTING).
import type { MenuStep } from '../../src/ui/menu';

export type PropName = 'book' | 'phone';

export const RESTING: Record<PropName, MenuStep> = {
  book: { step: 'rest', title: 'Guest book', hint: 'Sign it to open a room' },
  phone: { step: 'rest', title: 'Telephone', hint: 'Ring a room by its code' },
};
