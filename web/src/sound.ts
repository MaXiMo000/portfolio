// An optional soundscape, generated in the browser with no audio files. Each world holds a soft
// chord, a dive crossfades it into the next world's, and wind rises with the dive's speed. Passing
// through a portal rings the arriving world's chord with a rush of air, a theme switch chimes, and
// links and buttons answer a hover with a quiet tick. Silent until the visitor turns it on.
import { smooth } from './camera.ts'
import type { Route } from './route.ts'
import type { Theme, World } from './worlds.ts'

// Each world's chord, as MIDI notes: a slow walk through D major that comes home at the end.
export const CHORDS: Record<string, number[]> = {
  desk: [50, 57, 61, 66], // D maj7
  snazzlebop: [43, 50, 57, 64], // G 6/9
  'sonar-sleep': [47, 54, 61, 62], // B minor, added ninth
  petri: [40, 47, 54, 62], // E minor 9
  labledger: [45, 52, 57, 62], // A sus4
  arcanum: [42, 49, 52, 57], // F# minor 7
  firedrill: [43, 50, 54, 61], // G maj7
  aninest: [45, 52, 54, 61], // A 6
  workshop: [47, 54, 57, 62], // B minor 7
  home: [38, 50, 57, 64], // D, added ninth
  // the pocket worlds, in the same key: each a step aside from its host's chord
  'tiny-heist': [40, 47, 55, 59], // E minor, on tiptoe
  quiznest: [45, 52, 59, 64], // A, added ninth
  toss: [43, 50, 59, 66], // G maj7, open
  strata: [42, 49, 54, 61], // F# minor
  tidewatch: [38, 45, 54, 61], // D maj7, low as the sea
  satchel: [45, 52, 57, 64], // A, open fifths
  slidelore: [40, 52, 59, 66], // E minor 9
  afterglow: [47, 54, 59, 66], // B, open fifths
}
const VOLUME = 0.7
const VOICE = 0.022 // gain of each oscillator; eight voices of two oscillators stay well under clipping
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

interface Bank { gain: GainNode; oscs: OscillatorNode[][]; world: number; level: number }

export function createSound(worlds: World[], route: Route) {
  let ctx: AudioContext | null = null, on = false
  let master: GainNode, pad: BiquadFilterNode, wind: GainNode, windTone: BiquadFilterNode
  let verb: ConvolverNode, noise: AudioBuffer
  const banks: Bank[] = []
  let windLevel = -1, tone = -1, passed = NaN // passed: the world the last portal led into

  /** Builds the graph on the first switch-on (browsers only allow audio after a gesture). */
  function build(c: AudioContext) {
    master = c.createGain()
    master.gain.value = 0
    master.connect(c.createDynamicsCompressor()).connect(c.destination)

    // a generated room: decaying noise as the reverb's impulse
    verb = c.createConvolver()
    const length = Math.round(c.sampleRate * 3)
    const impulse = c.createBuffer(2, length, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = impulse.getChannelData(ch)
      for (let i = 0; i < length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3
    }
    verb.buffer = impulse
    const wet = c.createGain()
    wet.gain.value = 0.35
    verb.connect(wet).connect(master)

    // the pad: two banks of four voices through a low-pass that slowly breathes
    pad = c.createBiquadFilter()
    pad.type = 'lowpass'
    pad.Q.value = 0.6
    pad.connect(master)
    pad.connect(verb)
    const lfo = c.createOscillator(), depth = c.createGain()
    lfo.frequency.value = 0.07
    depth.gain.value = 250
    lfo.connect(depth).connect(pad.frequency)
    lfo.start()
    for (let b = 0; b < 2; b++) {
      const gain = c.createGain()
      gain.gain.value = 0
      gain.connect(pad)
      const oscs = [0, 1, 2, 3].map(() => (['triangle', 'sine'] as const).map((type, k) => {
        const o = c.createOscillator(), g = c.createGain()
        o.type = type
        o.detune.value = k ? 7 : -3 // a slight beat between the two keeps it alive
        g.gain.value = VOICE
        o.connect(g).connect(gain)
        o.start()
        return o
      }))
      banks.push({ gain, oscs, world: -1, level: -1 })
    }

    // wind: looped noise through a band-pass, louder and brighter the faster the dive
    noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const source = c.createBufferSource()
    source.buffer = noise
    source.loop = true
    windTone = c.createBiquadFilter()
    windTone.type = 'bandpass'
    windTone.Q.value = 0.8
    wind = c.createGain()
    wind.gain.value = 0
    source.connect(windTone).connect(wind)
    wind.connect(master)
    wind.connect(verb)
    source.start()
  }

  /** Sets a bank to world j's chord at a level; it is only retuned as it begins to sound, and one fading out keeps its chord. */
  function set(b: Bank, j: number, level: number, now: number) {
    if (b.world !== j && level > 0.01) {
      const notes = CHORDS[worlds[j].id] ?? CHORDS.desk
      b.oscs.forEach((pair, v) => { for (const o of pair) o.frequency.setTargetAtTime(hz(notes[v]), now, 0.02) })
      b.world = j
    }
    if (Math.abs(level - b.level) > 0.01) {
      b.gain.gain.setTargetAtTime(level, now, 0.15)
      b.level = level
    }
  }

  /** A soft note at a MIDI pitch, starting at t, into the room. */
  function bell(c: AudioContext, midi: number, t: number, level: number, decay: number) {
    const o = c.createOscillator(), g = c.createGain()
    o.frequency.value = hz(midi)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay)
    o.connect(g)
    g.connect(master)
    g.connect(verb)
    o.start(t)
    o.stop(t + decay + 0.05)
  }

  /** Through a portal into world j: a rush of air falling away and the top of its chord; a warp rushes longer. */
  function pass(c: AudioContext, j: number, warp: boolean) {
    const t = c.currentTime, length = warp ? 1.1 : 0.6
    const air = c.createBufferSource(), band = c.createBiquadFilter(), g = c.createGain()
    air.buffer = noise
    band.type = 'bandpass'
    band.Q.value = 1.2
    band.frequency.setValueAtTime(2600, t)
    band.frequency.exponentialRampToValueAtTime(350, t + length)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(warp ? 0.16 : 0.09, t + 0.06)
    g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    air.connect(band).connect(g)
    g.connect(master)
    g.connect(verb)
    air.start(t)
    air.stop(t + length + 0.05)
    const notes = CHORDS[worlds[j].id] ?? CHORDS.desk
    bell(c, notes[3] + 12, t + 0.05, 0.035, 1.6)
    bell(c, notes[2] + 12, t + 0.12, 0.025, 1.4)
  }

  return {
    /** Turns the sound on or off; returns whether it is now on. */
    toggle() {
      on = !on
      if (!ctx) {
        ctx = new AudioContext()
        build(ctx)
      }
      const c = ctx
      if (on) void c.resume()
      master.gain.setTargetAtTime(on ? VOLUME : 0, c.currentTime, on ? 0.6 : 0.15)
      if (!on) setTimeout(() => { if (!on) void c.suspend() }, 800) // let it fade, then stop working
      return on
    },
    /** Pauses while the page is hidden. */
    pause(hidden: boolean) {
      if (!ctx || !on) return
      void (hidden ? ctx.suspend() : ctx.resume())
    },
    /** Follows scroll position u (in worlds), the dive's zoom speed (log-scale per second) and the theme. */
    update(u: number, speed: number, theme: Theme) {
      if (!ctx || !on) return
      const now = ctx.currentTime, k = Math.floor(u), x = smooth(0.5, 0.97, u - k)
      if (k !== passed) {
        if (k > passed) pass(ctx, route.world(k), k - passed > 1) // only going in: scrolling back out is quiet
        passed = k
      }
      // banks alternate by world, so the one fading in is always the one already tuned
      set(banks[((k % 2) + 2) % 2], route.world(k), 1 - x, now)
      set(banks[(((k + 1) % 2) + 2) % 2], route.world(k + 1), x, now)
      const w = Math.min(1, speed / 5) ** 1.5 * 0.5
      if (Math.abs(w - windLevel) > 0.01) {
        wind.gain.setTargetAtTime(w, now, 0.1)
        windTone.frequency.setTargetAtTime(300 + 2200 * Math.min(1, speed / 6), now, 0.1)
        windLevel = w
      }
      const t = theme === 'night' ? 0 : 1 // darker at night
      if (t !== tone) {
        pad.frequency.setTargetAtTime(t ? 1400 : 800, now, 0.5)
        tone = t
      }
    },
    /** Two soft notes of the world on screen: rising into day, falling into night. */
    chime(theme: Theme, u: number) {
      if (!ctx || !on) return
      const t = ctx.currentTime, notes = CHORDS[worlds[route.world(Math.floor(u))].id] ?? CHORDS.desk
      const [a, b] = theme === 'day' ? [notes[1] + 12, notes[3] + 12] : [notes[3] + 12, notes[1] + 12]
      bell(ctx, a, t, 0.04, 1.2)
      bell(ctx, b, t + 0.13, 0.04, 1.6)
    },
    /** A quiet tick, for hovering something clickable. */
    tick() {
      if (!ctx || !on) return
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime
      o.frequency.value = 1320
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.03, t + 0.005)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
      o.connect(g).connect(master)
      o.start(t)
      o.stop(t + 0.1)
    },
  }
}
