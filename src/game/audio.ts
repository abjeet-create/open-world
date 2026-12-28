/**
 * Zero-asset procedural Web Audio API sound engine synthesizing:
 * - Engine RPM hum / helicopter rotor chop / boat drone
 * - Wind ambience & ocean hush
 * - Horn, stash pickup chime, mission complete fanfare, siren wail, thunder
 */
export class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private muted = false;
  private started = false;

  unlock() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.28;
      this.masterGain.connect(this.ctx.destination);

      // Engine / rotor synth loop
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;
      const engFilter = this.ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 260;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(engFilter);
      engFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc.start();

      // Filtered white noise wind ambience
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 420;
      windFilter.Q.value = 0.7;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.04;
      windSrc.connect(windFilter);
      windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSrc.start();

      // Police siren oscillator
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 660;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.masterGain);
      this.sirenOsc.start();

      this.started = true;
    } catch {
      // Ignore blocked audio contexts in restricted environments
    }
  }

  setMuted(mute: boolean) {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.28, this.ctx.currentTime, 0.06);
    }
  }

  updateContinuous(params: {
    inVehicle: boolean;
    speedRatio: number;
    category: string | null;
    windStrength: number;
    wantedStars: number;
    time: number;
  }) {
    if (!this.started || !this.ctx || !this.engineGain || !this.engineOsc || !this.windGain || !this.sirenGain || !this.sirenOsc) {
      return;
    }
    const now = this.ctx.currentTime;
    if (params.inVehicle) {
      const baseFreq =
        params.category === 'helicopter' ? 28 : params.category === 'jet' ? 110 : params.category === 'boat' ? 48 : 56;
      const pitch = baseFreq + params.speedRatio * (params.category === 'jet' ? 180 : 115);
      this.engineOsc.type = params.category === 'helicopter' ? 'square' : 'sawtooth';
      this.engineOsc.frequency.setTargetAtTime(pitch, now, 0.08);
      this.engineGain.gain.setTargetAtTime(0.06 + params.speedRatio * 0.14, now, 0.08);
    } else {
      this.engineGain.gain.setTargetAtTime(0, now, 0.12);
    }

    this.windGain.gain.setTargetAtTime(
      Math.min(0.24, 0.025 + params.windStrength * 0.055 + params.speedRatio * 0.07),
      now,
      0.15
    );

    if (params.wantedStars > 0) {
      const wail = 640 + Math.sin(params.time * 4.2) * 190;
      this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.04);
      this.sirenGain.gain.setTargetAtTime(0.055, now, 0.1);
    } else {
      this.sirenGain.gain.setTargetAtTime(0, now, 0.12);
    }
  }

  playTone(freq: number, dur = 0.16, type: OscillatorType = 'sine', volume = 0.22) {
    if (!this.started || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playHorn() {
    this.playTone(349, 0.24, 'sawtooth', 0.15);
    this.playTone(440, 0.24, 'sawtooth', 0.12);
  }

  playPickup() {
    this.playTone(587, 0.1, 'triangle', 0.22);
    setTimeout(() => this.playTone(880, 0.18, 'triangle', 0.22), 75);
  }

  playMissionComplete() {
    this.playTone(523, 0.14, 'triangle', 0.25);
    setTimeout(() => this.playTone(659, 0.14, 'triangle', 0.25), 110);
    setTimeout(() => this.playTone(784, 0.28, 'triangle', 0.28), 220);
  }

  dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
