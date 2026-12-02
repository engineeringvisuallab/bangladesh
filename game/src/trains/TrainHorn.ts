/**
 * BANGLADESH TRAIN HORN (synthesised, no sound files): a high two-tone diesel horn blown as
 * "teeeeeeee - te - teeeee" (long, short, medium). Louder when the train is near, duller and quieter far away.
 * The AudioContext is created on first use (the game start gives the user gesture).
 */
const PATTERN: [number, number][] = [[0, 1.8], [2.15, 0.3], [2.75, 1.2]]; // [start, length] in seconds
const PATTERN_END = 4.2;

export class TrainHorn {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private lp: BiquadFilterNode | null = null;
  private muted = false;
  private busyUntil = 0;
  private dist = 1e9;

  setMuted(m: boolean): void {
    this.muted = m;
    this.apply();
  }

  /** True while the three blasts are sounding. */
  get busy(): boolean {
    return !!this.ctx && this.ctx.currentTime < this.busyUntil;
  }

  /** Distance (m) from the listener: sets loudness and muffling (call every frame while the train exists). */
  setDistance(d: number): void {
    this.dist = d;
    this.apply();
  }

  private ensure(): boolean {
    if (this.ctx) return true;
    if (typeof AudioContext === 'undefined') return false;
    try {
      const ctx = new AudioContext();
      const master = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.connect(master);
      master.connect(ctx.destination);
      this.ctx = ctx; this.master = master; this.lp = lp;
      this.apply();
      return true;
    } catch {
      return false;
    }
  }

  private apply(): void {
    if (!this.ctx || !this.master || !this.lp) return;
    const near = Math.max(0, Math.min(1, 1 - this.dist / 3000));
    const vol = this.muted ? 0 : 0.55 * Math.pow(near, 1.6);
    this.master.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.08);
    this.lp.frequency.setTargetAtTime(Math.max(700, 5200 - this.dist * 1.6), this.ctx.currentTime, 0.08);
  }

  /** Blow the horn once (nothing happens while it is already sounding, muted, or audio is not possible). */
  play(): void {
    if (this.muted || this.busy || !this.ensure() || !this.ctx || !this.lp) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime + 0.03;
    for (const [s, len] of PATTERN) this.blast(t0 + s, len);
    this.busyUntil = t0 + PATTERN_END;
  }

  /** One blast: two sawtooth voices a major third apart (C5 + E5) and a quiet octave below, with a short pitch scoop at the start. */
  private blast(t: number, len: number): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.05);
    g.gain.setValueAtTime(0.5, t + Math.max(0.06, len - 0.14));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.connect(this.lp!);
    for (const [f, type, level, det] of [[523.25, 'sawtooth', 0.5, -5], [659.25, 'sawtooth', 0.42, 6], [261.6, 'triangle', 0.25, 0]] as [number, OscillatorType, number, number][]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.detune.value = det;
      o.frequency.setValueAtTime(f * 0.94, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.09);
      const v = ctx.createGain();
      v.gain.value = level;
      o.connect(v); v.connect(g);
      o.start(t);
      o.stop(t + len + 0.05);
    }
  }
}
