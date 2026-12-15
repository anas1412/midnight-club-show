// The house's sound, as the game sets it (src/main.ts applySound and the pause screen's Sound card):
// one volume and one mute for the film's sound (a shared screen, ScreenShare.setSound) and the
// television (television.ts), and whether the television plays at all (settings.music, the 'music'
// key). All of it is the player's setting, kept with their other settings.
//
// Every sound is a media element's own (the shared <video>, the YouTube player), so each element's
// volume is set directly: there is nothing to mix, and no Web Audio or Babylon audio engine is needed.
import { saveSettings, type Settings } from '../../src/core/settings';
import type { ScreenShare } from '../../src/show/share';

/** What shows the setting: the pause screen's Sound card (babylon/ui/hud.ts Hud.setSound). */
export interface SoundShown {
  setSound(volume: number, muted: boolean): void;
}

export class Sound {
  constructor(private settings: Settings, private share: ScreenShare, private shown: SoundShown | null = null) {
    this.apply();
  }

  /** The film's loudness, 0..1. */
  get volume(): number { return this.settings.volume; }
  get muted(): boolean { return this.settings.muted; }
  /** Whether the television plays (the game's music). */
  get music(): boolean { return this.settings.music; }

  /** From the pause screen's slider and mute button: remembered, and heard at once. */
  set(volume: number, muted: boolean): void {
    this.settings.volume = volume;
    this.settings.muted = muted;
    saveSettings(this.settings);
    this.apply();
  }

  /** The 'music' key: the television on or off, remembered. Returns whether it is on now. */
  toggleMusic(): boolean {
    this.settings.music = !this.settings.music;
    saveSettings(this.settings);
    return this.settings.music;
  }

  /** Shows the setting on `shown` from now on (the HUD is made after the sound can be). */
  showOn(shown: SoundShown): void {
    this.shown = shown;
    this.apply();
  }

  private apply(): void {
    this.share.setSound(this.settings.volume, this.settings.muted);
    this.shown?.setSound(this.settings.volume, this.settings.muted);
  }
}
