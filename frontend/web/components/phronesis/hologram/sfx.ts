/**
 * The hologram's sound effects, synthesised (no files to download): a shimmer
 * as it forms, a tick when a label appears, a hush of air when the camera
 * moves, and an engine note that follows the speed. All quiet, and quieter
 * still while he speaks.
 */
export class HologramSound {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private engineNote: { a: OscillatorNode; b: OscillatorNode; f: BiquadFilterNode; g: GainNode } | null = null
  enabled = true

  /** Needs a page the person has already tapped: browsers only allow sound after that. */
  private ready(): AudioContext | null {
    if (!this.enabled) return null
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext()
      } catch {
        return null
      }
      this.master = this.ctx.createGain()
      this.master.gain.value = 0.9
      this.master.connect(this.ctx.destination)
    }
    if (this.ctx.state === "suspended") void this.ctx.resume()
    return this.ctx
  }

  private noise(ctx: AudioContext, seconds: number) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    const source = ctx.createBufferSource()
    source.buffer = buffer
    return source
  }

  private envelope(gain: GainNode, peak: number, attack: number, release: number, at: number) {
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(peak, at + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + release)
  }

  /** While he speaks, the effects step back. */
  duck(speaking: boolean) {
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(speaking ? 0.45 : 0.9, this.ctx.currentTime, 0.15)
  }

  shimmer() {
    const ctx = this.ready()
    if (!ctx || !this.master) return
    const n = this.noise(ctx, 2)
    const f = ctx.createBiquadFilter()
    const g = ctx.createGain()
    f.type = "bandpass"
    f.Q.value = 12
    f.frequency.setValueAtTime(400, ctx.currentTime)
    f.frequency.exponentialRampToValueAtTime(5200, ctx.currentTime + 1.8)
    n.connect(f).connect(g).connect(this.master)
    this.envelope(g, 0.05, 0.5, 1.4, ctx.currentTime)
    n.start()
    n.stop(ctx.currentTime + 2)
    for (const [hz, delay] of [
      [523, 0.2],
      [784, 0.5],
      [1046, 0.8],
    ]) {
      const o = ctx.createOscillator()
      const og = ctx.createGain()
      o.frequency.value = hz
      o.connect(og).connect(this.master)
      this.envelope(og, 0.018, 0.05, 1.2, ctx.currentTime + delay)
      o.start(ctx.currentTime + delay)
      o.stop(ctx.currentTime + delay + 1.4)
    }
  }

  tick() {
    const ctx = this.ready()
    if (!ctx || !this.master) return
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = 1320
    o.connect(g).connect(this.master)
    this.envelope(g, 0.035, 0.005, 0.08, ctx.currentTime)
    o.start()
    o.stop(ctx.currentTime + 0.12)
  }

  whoosh() {
    const ctx = this.ready()
    if (!ctx || !this.master) return
    const n = this.noise(ctx, 1)
    const f = ctx.createBiquadFilter()
    const g = ctx.createGain()
    f.type = "lowpass"
    f.frequency.setValueAtTime(300, ctx.currentTime)
    f.frequency.exponentialRampToValueAtTime(1600, ctx.currentTime + 0.35)
    f.frequency.exponentialRampToValueAtTime(250, ctx.currentTime + 0.9)
    n.connect(f).connect(g).connect(this.master)
    this.envelope(g, 0.03, 0.3, 0.6, ctx.currentTime)
    n.start()
    n.stop(ctx.currentTime + 1)
  }

  /** The engine note: revs climb through the gears with the speed, and fall silent at a standstill. */
  engine(kmh: number) {
    if (kmh < 1 || !this.enabled) return this.silence()
    const ctx = this.ready()
    if (!ctx || !this.master) return
    if (!this.engineNote) {
      const a = ctx.createOscillator()
      const b = ctx.createOscillator()
      const f = ctx.createBiquadFilter()
      const g = ctx.createGain()
      a.type = b.type = "sawtooth"
      f.type = "lowpass"
      g.gain.value = 0
      a.connect(f)
      b.connect(f)
      f.connect(g).connect(this.master)
      a.start()
      b.start()
      this.engineNote = { a, b, f, g }
    }
    const gear = Math.min(5, 1 + Math.floor(kmh / 40))
    const hz = 45 + ((kmh % 40) / 40) * 70 + gear * 6
    const e = this.engineNote
    e.a.frequency.setTargetAtTime(hz, ctx.currentTime, 0.08)
    e.b.frequency.setTargetAtTime(hz * 1.503, ctx.currentTime, 0.08)
    e.f.frequency.setTargetAtTime(300 + kmh * 6, ctx.currentTime, 0.1)
    e.g.gain.setTargetAtTime(0.025 + (kmh / 180) * 0.03, ctx.currentTime, 0.2)
  }

  /** Every continuing sound fades out. */
  silence() {
    const e = this.engineNote
    if (!e || !this.ctx) return
    this.engineNote = null
    e.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25)
    setTimeout(() => {
      try {
        e.a.stop()
        e.b.stop()
      } catch {
        // already stopped
      }
    }, 1500)
  }

  dispose() {
    this.silence()
    void this.ctx?.close()
    this.ctx = null
  }
}
