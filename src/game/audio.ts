export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private screechSource: AudioBufferSourceNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private initialized = false;
  private lastCrashTime = 0;

  constructor() {
    try {
      const saved = localStorage.getItem('drift_wreck_muted');
      if (saved === '1') this.muted = true;
    } catch {
      // ignore storage errors
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem('drift_wreck_muted', this.muted ? '1' : '0');
    } catch {
      // ignore
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.72;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Generate reusable noise buffer (2 seconds)
      const len = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;

      // Muscle car V8 dual-oscillator loop
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 180;
      engFilter.Q.value = 3.2;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.001;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 46;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 92;

      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.5;

      osc1.connect(engFilter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(master);

      osc1.start();
      osc2.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // Tire screech / gravel slide loop
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = buffer;
      screechSrc.loop = true;

      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1050;
      screechFilter.Q.value = 2.1;

      const screechGain = ctx.createGain();
      screechGain.gain.value = 0.0001;

      screechSrc.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(master);
      screechSrc.start();

      this.screechSource = screechSrc;
      this.screechFilter = screechFilter;
      this.screechGain = screechGain;

      this.initialized = true;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    } catch {
      // ignore audio init errors
    }
  }

  public updateContinuous(speedNorm: number, driftIntensity: number, boosting: boolean, active: boolean): void {
    if (!this.initialized || !this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineGain || !this.engineFilter || !this.screechGain || !this.screechFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0.0001, now, 0.08);
      this.screechGain.gain.setTargetAtTime(0.0001, now, 0.05);
      return;
    }

    const clampedSpeed = Math.max(0, Math.min(1.4, speedNorm));
    const baseFreq = 44 + clampedSpeed * 68 + (boosting ? 26 : 0) + driftIntensity * 14;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.045);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.045);
    this.engineFilter.frequency.setTargetAtTime(170 + clampedSpeed * 320 + (boosting ? 240 : 0), now, 0.05);
    this.engineGain.gain.setTargetAtTime(0.055 + clampedSpeed * 0.045 + (boosting ? 0.035 : 0), now, 0.05);

    const screechVol = Math.max(0, Math.min(1, driftIntensity)) * 0.085;
    this.screechFilter.frequency.setTargetAtTime(780 + Math.min(1, speedNorm) * 620 + Math.random() * 60, now, 0.04);
    this.screechGain.gain.setTargetAtTime(screechVol > 0.006 ? screechVol : 0.0001, now, 0.04);
  }

  public playCrash(intensity: number, isHeavyRam = false): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCrashTime < 0.055) return;
    this.lastCrashTime = now;

    const power = Math.max(0.18, Math.min(1.2, intensity));

    // Crunchy metallic burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isHeavyRam ? 620 : 900 + Math.random() * 350, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 0.22);
    filter.Q.value = isHeavyRam ? 0.9 : 1.3;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32 * power, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24 + (isHeavyRam ? 0.08 : 0));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 0.8, 0.34);

    // Body crunch thump
    const thump = this.ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(isHeavyRam ? 135 : 115, now);
    thump.frequency.exponentialRampToValueAtTime(34, now + 0.16);

    const thumpGain = this.ctx.createGain();
    thumpGain.gain.setValueAtTime(0.36 * power, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.2);

    // Metallic clank overtone
    if (power > 0.45) {
      const clank = this.ctx.createOscillator();
      clank.type = 'square';
      clank.frequency.setValueAtTime(340 + Math.random() * 190, now);
      clank.frequency.exponentialRampToValueAtTime(140, now + 0.1);
      const cGain = this.ctx.createGain();
      cGain.gain.setValueAtTime(0.065 * power, now);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      clank.connect(cGain);
      cGain.connect(this.masterGain);
      clank.start(now);
      clank.stop(now + 0.12);
    }
  }

  public playTurbo(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(1650, now + 0.16);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.42);
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.26, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 0.6, 0.46);

    const growl = this.ctx.createOscillator();
    growl.type = 'sawtooth';
    growl.frequency.setValueAtTime(70, now);
    growl.frequency.exponentialRampToValueAtTime(185, now + 0.18);
    growl.frequency.exponentialRampToValueAtTime(95, now + 0.4);
    const gFilter = this.ctx.createBiquadFilter();
    gFilter.type = 'lowpass';
    gFilter.frequency.value = 480;
    const gGain = this.ctx.createGain();
    gGain.gain.setValueAtTime(0.14, now);
    gGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    growl.connect(gFilter);
    gFilter.connect(gGain);
    gGain.connect(this.masterGain);
    growl.start(now);
    growl.stop(now + 0.44);
  }

  public playExplosion(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    // Deep sub boom
    const boom = this.ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(110, now);
    boom.frequency.exponentialRampToValueAtTime(24, now + 0.58);
    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.55, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    boom.connect(bGain);
    bGain.connect(this.masterGain);
    boom.start(now);
    boom.stop(now + 0.65);

    // Crackling roar
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1500, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.72);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.76);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(now, Math.random() * 0.3, 0.8);
  }

  public playPowerUp(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [392, 523.25, 659.25];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      const t = now + i * 0.06;
      osc.frequency.setValueAtTime(freq, t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.18, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  public dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.screechSource?.stop();
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.initialized = false;
  }
}
