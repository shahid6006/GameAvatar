import { ElementId, StancePose } from './types';

class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const length = this.ctx.sampleRate * 1.5;
      const buf = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  public unlock() {
    this.ensureContext();
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.025, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playFilteredNoise(
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    duration: number,
    volume: number,
    delay = 0,
  ) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(30, freqStart), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.03, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  public playCast(element: ElementId, stance: StancePose, isBig: boolean) {
    if (this.muted) return;

    if (stance === 'dash_glide' || stance === 'fire_dash') {
      if (element === 'fire') {
        this.playFilteredNoise('bandpass', 500, 1400, 1.5, 0.24, 0.22);
        this.playTone(180, 90, 0.22, 'sawtooth', 0.1);
      } else if (element === 'light') {
        this.playTone(980, 1760, 0.16, 'sine', 0.14);
        this.playTone(1480, 2200, 0.14, 'triangle', 0.08);
      } else {
        this.playFilteredNoise('bandpass', 700, 2100, 2.2, 0.22, 0.18);
      }
      return;
    }

    switch (element) {
      case 'earth':
        // Deep seismic rumble + stone crunch
        this.playTone(isBig ? 95 : 130, 38, isBig ? 0.45 : 0.24, 'triangle', isBig ? 0.34 : 0.22);
        this.playFilteredNoise('lowpass', 520, 140, 1.2, isBig ? 0.42 : 0.2, isBig ? 0.32 : 0.2);
        if (stance === 'wall_launch') {
          this.playTone(160, 65, 0.32, 'sawtooth', 0.16, 0.04);
        }
        break;

      case 'water':
        if (stance === 'water_frost') {
          // Cracking crystalline ice
          this.playTone(1350, 520, 0.16, 'triangle', 0.15);
          this.playTone(2100, 980, 0.12, 'sine', 0.11, 0.03);
          this.playFilteredNoise('highpass', 1800, 4200, 1.8, 0.24, 0.15);
        } else {
          // Crashing tidal / whip rush
          this.playFilteredNoise('bandpass', isBig ? 320 : 600, isBig ? 1400 : 1800, 1.2, isBig ? 0.55 : 0.24, isBig ? 0.3 : 0.2);
          this.playTone(isBig ? 140 : 260, 70, isBig ? 0.45 : 0.18, 'sine', 0.16);
        }
        break;

      case 'air':
        if (stance === 'air_jab') {
          // Crisp Mach Punch snap
          this.playFilteredNoise('bandpass', 1100, 3200, 2.5, 0.12, 0.22);
          this.playTone(340, 110, 0.09, 'triangle', 0.16);
        } else if (stance === 'air_flurry') {
          for (let i = 0; i < 3; i++) {
            this.playFilteredNoise('bandpass', 900, 2800, 2.2, 0.14, 0.2, i * 0.09);
            this.playTone(420, 140, 0.11, 'sine', 0.14, i * 0.09);
          }
        } else {
          // Whooshing wind gale / boomerang
          this.playFilteredNoise('bandpass', 420, 1900, 2.6, isBig ? 0.42 : 0.28, 0.24);
          this.playTone(240, 480, 0.22, 'sine', 0.08);
        }
        break;

      case 'fire':
        // Roaring flame & phoenix surge
        this.playFilteredNoise('lowpass', isBig ? 1800 : 1200, 280, 1.0, isBig ? 0.55 : 0.25, isBig ? 0.3 : 0.22);
        this.playTone(isBig ? 220 : 190, isBig ? 520 : 95, isBig ? 0.42 : 0.18, 'sawtooth', isBig ? 0.16 : 0.11);
        if (stance === 'fire_phoenix') {
          this.playTone(580, 960, 0.36, 'triangle', 0.14, 0.05);
        }
        break;

      case 'light':
        // Crisp harmonic laser / chime
        this.playTone(isBig ? 880 : 1200, isBig ? 320 : 640, isBig ? 0.38 : 0.18, 'sine', 0.18);
        this.playTone(isBig ? 1760 : 1920, isBig ? 880 : 1280, isBig ? 0.32 : 0.14, 'triangle', 0.11, 0.02);
        break;

      case 'mirror':
        // Glass prism chimes
        this.playTone(1580, 1520, 0.22, 'sine', 0.15);
        this.playTone(2370, 2290, 0.2, 'sine', 0.11, 0.03);
        if (isBig || stance === 'mirror_guard') {
          this.playTone(3120, 1800, 0.28, 'triangle', 0.09, 0.05);
        }
        break;

      case 'blood':
        // Deep arterial pulse
        this.playTone(isBig ? 110 : 145, 42, isBig ? 0.48 : 0.25, 'sawtooth', isBig ? 0.22 : 0.14);
        this.playTone(isBig ? 290 : 360, 120, isBig ? 0.42 : 0.2, 'sine', 0.14);
        this.playFilteredNoise('bandpass', 240, 680, 2.4, isBig ? 0.42 : 0.22, 0.16);
        break;
    }
  }

  public playHit(isBig: boolean) {
    if (this.muted) return;
    this.playTone(isBig ? 150 : 210, 42, isBig ? 0.28 : 0.14, 'triangle', isBig ? 0.32 : 0.2);
    this.playFilteredNoise('lowpass', isBig ? 1400 : 900, 180, 1.0, isBig ? 0.22 : 0.1, isBig ? 0.26 : 0.16);
  }

  public playClash() {
    if (this.muted) return;
    this.playTone(520, 180, 0.34, 'sawtooth', 0.18);
    this.playTone(1040, 440, 0.32, 'sine', 0.18);
    this.playFilteredNoise('bandpass', 900, 3400, 1.4, 0.36, 0.26);
  }

  public playReflect() {
    if (this.muted) return;
    this.playTone(1480, 2240, 0.18, 'sine', 0.18);
    this.playTone(2640, 3100, 0.16, 'triangle', 0.12, 0.02);
  }

  public playBrokeFree() {
    if (this.muted) return;
    this.playTone(440, 990, 0.18, 'triangle', 0.18);
    this.playTone(660, 1320, 0.22, 'sine', 0.16, 0.05);
    this.playFilteredNoise('highpass', 1500, 4000, 1.5, 0.16, 0.16);
  }

  public playCountdown(isFight: boolean) {
    if (this.muted) return;
    if (isFight) {
      this.playTone(523.25, 523.25, 0.16, 'triangle', 0.18);
      this.playTone(783.99, 783.99, 0.34, 'triangle', 0.2, 0.08);
    } else {
      this.playTone(440, 440, 0.12, 'sine', 0.16);
    }
  }

  public playMatchEnd(won: boolean) {
    if (this.muted) return;
    if (won) {
      this.playTone(523.25, 523.25, 0.2, 'triangle', 0.18, 0);
      this.playTone(659.25, 659.25, 0.2, 'triangle', 0.18, 0.12);
      this.playTone(783.99, 783.99, 0.35, 'triangle', 0.22, 0.24);
      this.playTone(1046.5, 1046.5, 0.55, 'sine', 0.2, 0.38);
    } else {
      this.playTone(349.23, 329.63, 0.25, 'triangle', 0.16, 0);
      this.playTone(293.66, 261.63, 0.45, 'sawtooth', 0.12, 0.22);
    }
  }
}

export const soundEngine = new ProceduralSoundEngine();
