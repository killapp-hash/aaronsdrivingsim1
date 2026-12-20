/**
 * Web Audio API Engine
 * Emits turn indicator relay clicks ('tick' / 'tock') strictly while indicating is active.
 * All audio is silenced and suspended whenever indicators are off.
 */

class CarAudioEngine {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private isIndicating: boolean = false;
  private masterGain: GainNode | null = null;
  private activeOscillators: Set<OscillatorNode> = new Set();

  private init() {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(
        !this.isMuted && this.isIndicating ? 0.7 : 0,
        this.ctx.currentTime
      );
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended' && this.isIndicating && !this.isMuted) {
      this.ctx.resume().catch(() => {});
    }
  }

  private stopActiveOscillators() {
    for (const osc of this.activeOscillators) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore already stopped
      }
    }
    this.activeOscillators.clear();
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (this.ctx && this.masterGain) {
      const t = this.ctx.currentTime;
      if (muted || !this.isIndicating) {
        this.masterGain.gain.setValueAtTime(0, t);
        this.stopActiveOscillators();
        if (this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      } else {
        this.masterGain.gain.setValueAtTime(0.7, t);
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      }
    }
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public setIndicating(active: boolean) {
    this.isIndicating = active;
    if (!active) {
      this.stopActiveOscillators();
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
        if (this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      }
      return;
    }

    if (!this.isMuted) {
      this.init();
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setValueAtTime(0.7, this.ctx.currentTime);
      }
    }
  }

  /**
   * Indicator relay click: crisp mechanical 'tick' (higher) or 'tock' (lower)
   * Only plays when indicators are actively on and audio is unmuted.
   */
  public playIndicatorClick(isTick: boolean) {
    if (!this.isIndicating || this.isMuted) return;

    this.init();
    if (!this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const t = this.ctx.currentTime;
    this.masterGain.gain.setValueAtTime(0.7, t);

    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    const freq = isTick ? 620 : 440;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(160, t + 0.018);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isTick ? 900 : 650, t);
    filter.Q.setValueAtTime(1.4, t);

    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.022);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    this.activeOscillators.add(osc);
    osc.onended = () => {
      this.activeOscillators.delete(osc);
      try {
        osc.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };

    osc.start(t);
    osc.stop(t + 0.025);
  }

  public stopAll() {
    this.isIndicating = false;
    this.stopActiveOscillators();
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
      if (this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    }
  }
}

export const carAudio = new CarAudioEngine();
