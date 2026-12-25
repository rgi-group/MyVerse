// Every sound is made on the spot from simple tones, so there are no sound files to download.
// Nothing plays until the player has touched the screen, and the grown-up can switch it off.
let ctx = null, out = null, on = true, hum = null

function ready() {
  if (!on) return false
  try {
    ctx ??= new AudioContext()
    if (!out) { out = ctx.createGain(); out.gain.value = 0.5; out.connect(ctx.destination) }
    if (ctx.state === 'suspended') ctx.resume()
  } catch { return false }
  return true
}
function tone(freq, start, length, { type = 'sine', gain = 0.2, to = freq } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + start
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  o.frequency.exponentialRampToValueAtTime(to, t + length)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(gain, t + 0.02)
  g.gain.exponentialRampToValueAtTime(0.0001, t + length)
  o.connect(g).connect(out)
  o.start(t)
  o.stop(t + length + 0.05)
}
function rush(length, from, to, gain = 0.25) {
  const n = Math.floor(ctx.sampleRate * length), buffer = ctx.createBuffer(1, n, ctx.sampleRate), d = buffer.getChannelData(0)
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime
  s.buffer = buffer
  f.type = 'lowpass'
  f.frequency.setValueAtTime(from, t)
  f.frequency.exponentialRampToValueAtTime(to, t + length)
  g.gain.setValueAtTime(gain, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + length)
  s.connect(f).connect(g).connect(out)
  s.start()
}
const SOUNDS = {
  gem: () => [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, i * 0.08, 0.3, { gain: 0.16 })),
  scan: () => tone(420, 0, 0.7, { to: 1700, gain: 0.1 }),
  jump: () => tone(300, 0, 0.18, { type: 'triangle', to: 640, gain: 0.14 }),
  land: () => rush(2.6, 2400, 120),
  fly: () => rush(1.4, 300, 2600, 0.12),
  build: () => tone(520, 0, 0.09, { type: 'triangle', gain: 0.14 }),
  remove: () => tone(300, 0, 0.12, { type: 'triangle', to: 180, gain: 0.14 }),
  life: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.1, 0.35, { type: 'triangle', gain: 0.13 })),
  win: () => [523, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.12, 0.5, { gain: 0.15 })),
  tap: () => tone(880, 0, 0.06, { gain: 0.08 }),
}
export function play(name) {
  if (ready()) SOUNDS[name]?.()
}

// A soft, steady hum that gives each place its own mood. seed picks the notes.
export function mood(seed) {
  if (hum) {
    const old = hum
    hum = null
    old.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.4)
    setTimeout(() => old.parts.forEach((o) => o.stop()), 2500)
  }
  if (seed == null || !ready()) return
  const root = [98, 110, 123.5, 130.8, 146.8][Math.abs(seed) % 5], g = ctx.createGain()
  g.gain.value = 0.0001
  g.gain.setTargetAtTime(0.06, ctx.currentTime, 1.5)
  g.connect(out)
  const parts = [1, 1.5, 2.005].map((k, i) => {
    const o = ctx.createOscillator(), wobble = ctx.createOscillator(), depth = ctx.createGain()
    o.frequency.value = root * k
    wobble.frequency.value = 0.07 + i * 0.05
    depth.gain.value = root * k * 0.004
    wobble.connect(depth).connect(o.frequency)
    o.connect(g)
    o.start(); wobble.start()
    return [o, wobble]
  }).flat()
  hum = { g, parts }
}
export function setSound(yes) {
  on = yes
  if (!on) mood(null)
  // Sounds already playing stop too, not only the ones still to come.
  if (out) out.gain.value = on ? 0.5 : 0
}
