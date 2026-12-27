// Procedural Web Audio API synthesizer for engine, tires, aquaplaning & crashes
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.initialized = false;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.screechGain = null;
    this.screechFilter = null;
    this.waterGain = null;
    this.waterFilter = null;
    this.noiseBuffer = null;
  }

  init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.initialized = true;

    // Create reusable white noise buffer
    const sr = this.ctx.sampleRate;
    this.noiseBuffer = this.ctx.createBuffer(1, sr * 2, sr);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Engine synth (dual detuned sawtooth/triangle through lowpass)
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';
    const engineFilter = this.ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 320;
    this.engineFilter = engineFilter;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.engineOsc1.connect(engineFilter);
    this.engineOsc2.connect(engineFilter);
    engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);
    this.engineOsc1.start();
    this.engineOsc2.start();

    // Tire screech loop (bandpass noise)
    const screechSrc = this.ctx.createBufferSource();
    screechSrc.buffer = this.noiseBuffer;
    screechSrc.loop = true;
    this.screechFilter = this.ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.frequency.value = 1350;
    this.screechFilter.Q.value = 7.5;
    this.screechGain = this.ctx.createGain();
    this.screechGain.gain.value = 0;
    screechSrc.connect(this.screechFilter);
    this.screechFilter.connect(this.screechGain);
    this.screechGain.connect(this.ctx.destination);
    screechSrc.start();

    // Water / aquaplaning hiss
    const waterSrc = this.ctx.createBufferSource();
    waterSrc.buffer = this.noiseBuffer;
    waterSrc.loop = true;
    this.waterFilter = this.ctx.createBiquadFilter();
    this.waterFilter.type = 'bandpass';
    this.waterFilter.frequency.value = 950;
    this.waterFilter.Q.value = 0.9;
    this.waterGain = this.ctx.createGain();
    this.waterGain.gain.value = 0;
    waterSrc.connect(this.waterFilter);
    this.waterFilter.connect(this.waterGain);
    this.waterGain.connect(this.ctx.destination);
    waterSrc.start();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted && this.initialized) {
      const t = this.ctx.currentTime;
      this.engineGain.gain.setTargetAtTime(0, t, 0.04);
      this.screechGain.gain.setTargetAtTime(0, t, 0.04);
      this.waterGain.gain.setTargetAtTime(0, t, 0.04);
    }
    return this.muted;
  }

  update(rpmNorm, throttle, slipDry, waterIntensity, engineAlive, timeScale) {
    if (!this.initialized || this.muted) return;
    if (this.ctx.state === 'suspended') return;
    const t = this.ctx.currentTime;

    const pitchScale = Math.max(0.35, Math.min(1.0, timeScale));
    const baseFreq = (42 + rpmNorm * 135) * pitchScale;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, t, 0.04);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, t, 0.04);
    this.engineFilter.frequency.setTargetAtTime((220 + rpmNorm * 720 + throttle * 260) * pitchScale, t, 0.05);

    const engVol = engineAlive ? (0.025 + throttle * 0.035 + rpmNorm * 0.025) : 0;
    this.engineGain.gain.setTargetAtTime(engVol, t, 0.05);

    const screechVol = Math.min(0.11, Math.max(0, slipDry - 0.18) * 0.14);
    this.screechFilter.frequency.setTargetAtTime((1150 + slipDry * 450) * pitchScale, t, 0.05);
    this.screechGain.gain.setTargetAtTime(screechVol, t, 0.04);

    const waterVol = Math.min(0.12, waterIntensity * 0.11);
    this.waterFilter.frequency.setTargetAtTime((750 + waterIntensity * 900) * pitchScale, t, 0.06);
    this.waterGain.gain.setTargetAtTime(waterVol, t, 0.05);
  }

  playImpact(intensity01, includeGlass = false) {
    if (!this.initialized || this.muted || intensity01 < 0.04) return;
    if (this.ctx.state === 'suspended') return;

    const t = this.ctx.currentTime;
    const amp = Math.min(1, intensity01);

    // 1. Low structural thud
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110 + amp * 55, t);
    osc.frequency.exponentialRampToValueAtTime(26, t + 0.22 + amp * 0.18);
    g.gain.setValueAtTime(0.28 * amp, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28 + amp * 0.22);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.55);

    // 2. Metallic crunch noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(650 + amp * 900, t);
    filter.Q.value = 1.4;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.26 * amp, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.18 + amp * 0.25);
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + 0.48);

    // 3. Optional glass shatter
    if (includeGlass) {
      const gsrc = this.ctx.createBufferSource();
      gsrc.buffer = this.noiseBuffer;
      const gfilt = this.ctx.createBiquadFilter();
      gfilt.type = 'highpass';
      gfilt.frequency.value = 3200;
      const gg = this.ctx.createGain();
      gg.gain.setValueAtTime(0.16 * amp, t + 0.02);
      gg.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      gsrc.connect(gfilt);
      gfilt.connect(gg);
      gg.connect(this.ctx.destination);
      gsrc.start(t + 0.02);
      gsrc.stop(t + 0.4);
    }
  }
}
