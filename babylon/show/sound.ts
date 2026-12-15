// The house's sound, on Babylon's audio engine (AudioEngineV2, Web Audio underneath).
//
// - One engine for the page, made once (Sound.create). Browsers keep it silent until the page is
//   used: it is unlocked on the first gesture, the title's click or key (unlock()).
// - The listener rides the camera the frame is drawn with (listenFrom()), so what is heard turns
//   and moves with what is seen.
// - Two main buses: `film`, the film's sound, carries the player's volume and mute (src/main.ts
//   applySound and the pause screen's Sound card); `voices`, the room's voices, is left at full: each
//   person's own loudness (settings.voices) belongs on that person's source.
// - A screen shared by someone else in the room is heard from the big screen: a spatial source made
//   from the share's MediaStream (stream()), attached to the picture. One's own capture stays silent
//   here: the sharer already hears the tab itself (src/show/share.ts).
// - The television is the exception. Its sound is YouTube's player in a cross-origin <iframe>, which
//   Web Audio cannot take in, so it keeps the player's own volume, set from where the guest stands
//   (television.ts, loudnessAt), with this same volume and mute.
//
// Why the share is a sound source from its stream and not a StreamingSound from its <video>: a
// StreamingSound takes its element over (it reloads it, pauses it on stop, and wraps it in a
// MediaElementAudioSourceNode, which an element allows once), and that <video> is also the picture
// on the screen and in the theatre. Babylon's sound source from a MediaStream is the engine's own way
// for a live stream, the one its microphone source uses, and it keeps a remote WebRTC stream audible in
// Chromium (webAudioSoundSource.ts, its media-stream sink).
import {
  CreateAudioEngineAsync, SpatialAudioAttachmentType,
  type AbstractSoundSource, type AudioEngineV2, type ISoundSourceOptions, type MainAudioBus, type Node,
} from '@babylonjs/core';
import { saveSettings, type Settings } from '../../src/core/settings';
import type { ScreenShare } from '../../src/show/share';

/** What shows the setting: the pause screen's Sound card (babylon/ui/hud.ts Hud.setSound). */
export interface SoundShown {
  setSound(volume: number, muted: boolean): void;
}

/** How a stream is heard about the room, past the defaults below. */
export type StreamOptions = Partial<Pick<ISoundSourceOptions, 'spatialMinDistance' | 'spatialMaxDistance' | 'spatialRolloffFactor' | 'spatialDistanceModel' | 'mediaStreamSinkEnabled'>>;

export class Sound {
  private screen: { source: AbstractSoundSource | null; made: number } = { source: null, made: 0 };

  private constructor(
    /** The page's one audio engine. */
    readonly engine: AudioEngineV2,
    private context: AudioContext,
    /** The film's sound: the player's volume and mute. */
    readonly film: MainAudioBus,
    /** The room's voices: each person's loudness on their own source. */
    readonly voices: MainAudioBus,
    private settings: Settings,
    private share: ScreenShare,
    private shown: SoundShown | null,
  ) {
    // A received screen's sound comes through the engine: its element stays silent.
    share.soundElsewhere = true;
    this.apply();
  }

  /** Makes the page's audio engine and its buses. Call once. */
  static async create(settings: Settings, share: ScreenShare): Promise<Sound> {
    // Our own context, so streams can be made into sources for it (MediaStreamAudioSourceNode needs one).
    const context = new AudioContext();
    // Babylon's unmute button is not shown: the title's click or key is the gesture that unlocks it.
    const engine = await CreateAudioEngineAsync({ audioContext: context, disableDefaultUI: true });
    const film = await engine.createMainBusAsync('film');
    const voices = await engine.createMainBusAsync('voices');
    return new Sound(engine, context, film, voices, settings, share, null);
  }

  /** The film's loudness, 0..1. */
  get volume(): number { return this.settings.volume; }
  get muted(): boolean { return this.settings.muted; }
  /** Whether the television plays (the game's music). */
  get music(): boolean { return this.settings.music; }

  /** Call from the first click or key (the title's): the engine is let play. */
  unlock(): void {
    void this.engine.unlockAsync();
  }

  /** Hears from `node` (the camera drawn with): call each frame, it changes only when the camera does. */
  listenFrom(node: Node): void {
    const l = this.engine.listener;
    if (l.attachedNode !== node) l.attach(node, false, SpatialAudioAttachmentType.PositionAndRotation);
  }

  /**
   * A live stream heard from `node`: a spatial sound source on `bus` (the film's or the voices'),
   * attached to the node, following it. Dispose it when the stream ends; its tracks are left to their
   * owner. For the room's voices: `sound.stream(name, track's stream, guest's head, sound.voices)`, and
   * each person's loudness on the source's `volume`.
   */
  async stream(name: string, stream: MediaStream, node: Node, bus: MainAudioBus, options: StreamOptions = {}): Promise<AbstractSoundSource> {
    const source = await this.engine.createSoundSourceAsync(name, new MediaStreamAudioSourceNode(this.context, { mediaStream: stream }), {
      outBus: bus,
      spatialEnabled: true,
      spatialDistanceModel: 'inverse',
      spatialMinDistance: 1,
      ...options,
    });
    source.spatial.attach(node, false, SpatialAudioAttachmentType.PositionAndRotation);
    return source;
  }

  /**
   * The big screen's sound, as the share changes (share.onChange): a screen received from the room is
   * heard from `picture`; one's own capture, or none, is not.
   */
  screenChanged(picture: Node): void {
    const made = ++this.screen.made;
    this.screen.source?.dispose();
    this.screen.source = null;
    const stream = this.share.source;
    if (!stream || this.share.own || stream.getAudioTracks().length === 0) return;
    // Heard at full within the picture's own width (3.8 m), falling off past it: about half at the back of the cinema.
    void this.stream('screen', stream, picture, this.film, { spatialMinDistance: 3.8, mediaStreamSinkEnabled: false }).then((source) => {
      // The share changed again while this was made: it is not this one's any more.
      if (made !== this.screen.made) source.dispose();
      else this.screen.source = source;
    });
  }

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

  /** Shows the setting on `shown` from now on (the HUD is made after the sound). */
  showOn(shown: SoundShown): void {
    this.shown = shown;
    this.apply();
  }

  private apply(): void {
    this.film.volume = this.settings.muted ? 0 : this.settings.volume;
    this.shown?.setSound(this.settings.volume, this.settings.muted);
  }
}
