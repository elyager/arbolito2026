// Subtle Web Audio API winter chimes + lazy-loaded Public Domain Christmas instrumental playlist

export interface MusicTrack {
  readonly title: string;
  readonly src: string;
}

const MUSIC_TRACKS: readonly MusicTrack[] = [
  { title: 'Silent Nights', src: '/music/silent-nights.m4a' },
  { title: 'O Holy Night', src: '/music/o-holy-night.m4a' },
  { title: 'Christmas Prelude', src: '/music/christmas-prelude.m4a' },
  { title: 'In the Bleak Midwinter', src: '/music/in-the-bleak-midwinter.m4a' },
  { title: 'Pat-a-pan', src: '/music/pat-a-pan.m4a' },
  { title: 'Le Divin Enfant', src: '/music/le-divin-enfant.m4a' },
];

const DEFAULT_VOLUME = 0.35;

function shuffledIndices(length: number): number[] {
  const order = Array.from({ length }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

class AtelierSound {
  private ctx: AudioContext | null = null;
  private audio: HTMLAudioElement | null = null;
  private enabled = false;
  private volume = DEFAULT_VOLUME;
  private lastNonZeroVolume = DEFAULT_VOLUME;
  private order: number[] = [];
  private cursor = 0;
  private consecutiveErrors = 0;
  private listeners = new Set<(track: MusicTrack | null) => void>();

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private ensureAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (!this.audio) {
      const el = new Audio();
      el.preload = 'none';
      el.volume = this.volume;
      el.addEventListener('ended', () => {
        if (!this.enabled) return;
        this.consecutiveErrors = 0;
        this.advanceTrack();
      });
      el.addEventListener('error', () => {
        if (!this.enabled) return;
        this.consecutiveErrors += 1;
        if (this.consecutiveErrors < MUSIC_TRACKS.length) {
          this.advanceTrack();
        }
      });
      this.audio = el;
    }
    return this.audio;
  }

  private notify(): void {
    const track = this.getCurrentTrack();
    for (const listener of this.listeners) {
      listener(track);
    }
  }

  public subscribe(listener: (track: MusicTrack | null) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getVolume(): number {
    return this.enabled ? this.volume : 0;
  }

  public setVolume(nextVolume: number): boolean {
    const clamped = Math.max(0, Math.min(1, nextVolume));
    this.volume = clamped;
    if (clamped > 0) {
      this.lastNonZeroVolume = clamped;
    }
    if (this.audio) {
      this.audio.volume = clamped;
    }

    if (clamped === 0) {
      if (this.enabled) {
        this.enabled = false;
        this.pauseMusic();
        this.notify();
      }
      return false;
    }

    if (!this.enabled) {
      this.enabled = true;
      this.ensureContext();
      this.startMusic();
      this.notify();
    }
    return true;
  }

  public getCurrentTrack(): MusicTrack | null {
    if (!this.enabled || this.order.length === 0) return null;
    return MUSIC_TRACKS[this.order[this.cursor]] ?? null;
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    if (this.enabled) {
      if (this.volume === 0) {
        this.volume = this.lastNonZeroVolume > 0 ? this.lastNonZeroVolume : DEFAULT_VOLUME;
        if (this.audio) {
          this.audio.volume = this.volume;
        }
      }
      this.ensureContext();
      this.playChime(783.99, 0.08);
      this.startMusic();
    } else {
      this.pauseMusic();
    }
    this.notify();
    return this.enabled;
  }

  public nextTrack(): MusicTrack | null {
    if (!this.enabled) return null;
    this.consecutiveErrors = 0;
    this.advanceTrack();
    return this.getCurrentTrack();
  }

  public playChime(freq = 880, gainPeak = 0.06): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, now);

    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.18, now);

    const scaledPeak = Math.max(0.001, gainPeak * Math.max(0.2, this.volume));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(scaledPeak, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 1.85);
    overtone.stop(now + 1.85);
  }

  public playPhotoHang(): void {
    if (!this.enabled) return;
    this.playChime(659.25, 0.06);
    window.setTimeout(() => this.playChime(987.77, 0.05), 110);
  }

  public playGiftPlace(): void {
    if (!this.enabled) return;
    this.playChime(523.25, 0.06);
    window.setTimeout(() => this.playChime(659.25, 0.055), 95);
    window.setTimeout(() => this.playChime(783.99, 0.05), 190);
  }

  private startMusic(): void {
    const audio = this.ensureAudio();
    if (!audio) return;
    this.consecutiveErrors = 0;
    if (this.order.length === 0) {
      this.order = shuffledIndices(MUSIC_TRACKS.length);
      this.cursor = 0;
      this.loadAndPlay(audio);
      return;
    }
    if (!audio.src) {
      this.loadAndPlay(audio);
      return;
    }
    void audio.play().catch(() => {});
  }

  private pauseMusic(): void {
    this.audio?.pause();
  }

  private advanceTrack(): void {
    const audio = this.ensureAudio();
    if (!audio) return;
    if (this.order.length === 0) {
      this.order = shuffledIndices(MUSIC_TRACKS.length);
      this.cursor = 0;
    } else {
      this.cursor = (this.cursor + 1) % this.order.length;
      if (this.cursor === 0) {
        this.order = shuffledIndices(MUSIC_TRACKS.length);
      }
    }
    this.loadAndPlay(audio);
    this.notify();
  }

  private loadAndPlay(audio: HTMLAudioElement): void {
    const track = MUSIC_TRACKS[this.order[this.cursor]];
    if (!track) return;
    audio.src = track.src;
    void audio.play().catch(() => {});
  }
}

export const sound = new AtelierSound();
