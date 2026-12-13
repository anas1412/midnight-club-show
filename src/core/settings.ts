import type { Layout } from './keyboard-layout';

export type QualityLevel = 'low' | 'medium' | 'high';

export interface Settings {
  quality: QualityLevel;
  /** 'auto' follows the detected keyboard. */
  layout: 'auto' | Layout;
  music: boolean;
  /** Loudness of the film's sound, 0..1. */
  volume: number;
  muted: boolean;
  /** How loud each other person's voice is played here, by guest name. */
  voices: Record<string, { volume: number; muted: boolean }>;
  /** Animate characters at 12 poses a second, like stop motion. */
  stepped: boolean;
  /** The player has walked and looked around before, so the first-steps hints stay away. */
  taught: boolean;
}

const KEY = 'midnight-club-show.settings.v1';
const DEFAULTS: Settings = { quality: 'medium', layout: 'auto', music: true, volume: 0.7, muted: false, voices: {}, stepped: false, taught: false };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* Storage is unavailable; settings last for this visit only. */
  }
}
